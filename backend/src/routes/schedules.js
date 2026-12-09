'use strict';
const { Router } = require('express');
const cron = require('node-cron');
const db = require('../services/db');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/role');
const { registerTask, unregisterTask, executeSchedule, isScheduleRunning } = require('../services/scheduler');

const router = Router();
router.use(authMiddleware);

function sanitize(s) {
  return {
    id: s.id,
    name: s.name,
    serverType: s.sftpServerId ? 'sftp' : 'ssh',
    sshServerId: s.sshServerId,
    sshServer: s.sshServer
      ? { id: s.sshServer.id, name: s.sshServer.name, host: s.sshServer.host, username: s.sshServer.username }
      : null,
    sftpServerId: s.sftpServerId,
    sftpServer: s.sftpServer
      ? { id: s.sftpServer.id, name: s.sftpServer.name, host: s.sftpServer.host, username: s.sftpServer.username }
      : null,
    remotePath: s.remotePath,
    cronExpression: s.cronExpression,
    retentionDays: s.retentionDays,
    retentionCount: s.retentionCount,
    status: s.status,
    lastRun: s.lastRun,
    lastStatus: s.lastStatus,
    ownerId: s.ownerId,
    createdAt: s.createdAt,
  };
}

// Vérifie que le serveur existe et que l'utilisateur a le droit de l'utiliser
// (même règle que POST /api/backups/remote : admin ou propriétaire).
async function checkServerAccess(req, sshServerId, sftpServerId) {
  if (sshServerId) {
    const server = await db.sshServer.findUnique({ where: { id: sshServerId } });
    if (!server) return { status: 404, error: 'Serveur SSH non trouvé' };
    if (req.user.role !== 'admin' && server.ownerId !== req.user.sub) return { status: 403, error: 'Accès refusé au serveur SSH' };
  }
  if (sftpServerId) {
    const server = await db.sftpServer.findUnique({ where: { id: sftpServerId } });
    if (!server) return { status: 404, error: 'Serveur SFTP non trouvé' };
    if (req.user.role !== 'admin' && server.ownerId !== req.user.sub) return { status: 403, error: 'Accès refusé au serveur SFTP' };
  }
  return null;
}

// GET /api/schedules
router.get('/', async (req, res, next) => {
  try {
    const where = req.user.role === 'responsable' ? { ownerId: req.user.sub } : {};
    const schedules = await db.scheduledBackup.findMany({
      where,
      include: { sshServer: true, sftpServer: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json(schedules.map(sanitize));
  } catch (err) { next(err); }
});

// POST /api/schedules
router.post('/', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const { name, sshServerId, sftpServerId, remotePath, cronExpression, retentionDays, retentionCount } = req.body;
    if (!name || (!sshServerId && !sftpServerId) || !remotePath || !cronExpression) {
      return res.status(400).json({ error: 'name, remotePath, cronExpression et sshServerId (ou sftpServerId) sont obligatoires' });
    }
    if (sshServerId && sftpServerId) {
      return res.status(400).json({ error: 'Choisir soit sshServerId soit sftpServerId, pas les deux' });
    }
    if (!cron.validate(cronExpression)) {
      return res.status(400).json({ error: 'Expression cron invalide' });
    }
    const denied = await checkServerAccess(req, sshServerId, sftpServerId);
    if (denied) return res.status(denied.status).json({ error: denied.error });

    const schedule = await db.scheduledBackup.create({
      data: {
        name,
        ...(sshServerId  && { sshServerId }),
        ...(sftpServerId && { sftpServerId }),
        remotePath,
        cronExpression,
        retentionDays: retentionDays ?? 30,
        retentionCount: retentionCount ?? null,
        status: 'active',
        ownerId: req.user.sub,
      },
      include: { sshServer: true, sftpServer: true },
    });
    registerTask(schedule);
    // La première exécution suit l'expression cron (exécution immédiate : POST /:id/run-now)
    res.status(201).json(sanitize(schedule));
  } catch (err) { next(err); }
});

// PUT /api/schedules/:id
router.put('/:id', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const existing = await db.scheduledBackup.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Planification non trouvée' });
    if (req.user.role !== 'admin' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    const { name, sshServerId, sftpServerId, remotePath, cronExpression, retentionDays, retentionCount } = req.body;
    if (sshServerId && sftpServerId) {
      return res.status(400).json({ error: 'Choisir soit sshServerId soit sftpServerId, pas les deux' });
    }
    if (cronExpression && !cron.validate(cronExpression)) {
      return res.status(400).json({ error: 'Expression cron invalide' });
    }
    const denied = await checkServerAccess(req, sshServerId, sftpServerId);
    if (denied) return res.status(denied.status).json({ error: denied.error });
    const updated = await db.scheduledBackup.update({
      where: { id: req.params.id },
      data: {
        ...(name && { name }),
        // Le formulaire envoie { sshServerId: <id>, sftpServerId: null } : seul l'id
        // non nul compte (sinon le second spread effaçait le serveur choisi).
        ...(sshServerId ? { sshServerId, sftpServerId: null }
          : sftpServerId ? { sftpServerId, sshServerId: null } : {}),
        ...(remotePath && { remotePath }),
        ...(cronExpression && { cronExpression }),
        ...(retentionDays !== undefined && { retentionDays }),
        ...(retentionCount !== undefined && { retentionCount }),
      },
      include: { sshServer: true, sftpServer: true },
    });
    registerTask(updated);
    res.json(sanitize(updated));
  } catch (err) { next(err); }
});

// DELETE /api/schedules/:id
router.delete('/:id', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const existing = await db.scheduledBackup.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Planification non trouvée' });
    if (req.user.role !== 'admin' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    unregisterTask(req.params.id);
    await db.scheduledBackup.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// POST /api/schedules/:id/pause
router.post('/:id/pause', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const existing = await db.scheduledBackup.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Planification non trouvée' });
    if (req.user.role !== 'admin' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    unregisterTask(req.params.id);
    // Suspend aussi l'exécution en cours (le scheduler stoppe la lecture tant que le run est en pause)
    await db.scheduledBackupRun.updateMany({ where: { scheduleId: req.params.id, status: 'running' }, data: { status: 'paused' } });
    const updated = await db.scheduledBackup.update({
      where: { id: req.params.id },
      data: { status: 'paused' },
      include: { sshServer: true, sftpServer: true },
    });
    res.json(sanitize(updated));
  } catch (err) { next(err); }
});

// POST /api/schedules/:id/resume
router.post('/:id/resume', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const existing = await db.scheduledBackup.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Planification non trouvée' });
    if (req.user.role !== 'admin' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    if (!cron.validate(existing.cronExpression)) {
      return res.status(400).json({ error: 'Expression cron invalide' });
    }
    await db.scheduledBackupRun.updateMany({ where: { scheduleId: req.params.id, status: 'paused' }, data: { status: 'running' } });
    const updated = await db.scheduledBackup.update({
      where: { id: req.params.id },
      data: { status: 'active' },
      include: { sshServer: true, sftpServer: true },
    });
    registerTask(updated);
    res.json(sanitize(updated));
  } catch (err) { next(err); }
});

// POST /api/schedules/:id/run-now
router.post('/:id/run-now', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const existing = await db.scheduledBackup.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Planification non trouvée' });
    if (req.user.role !== 'admin' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    if (isScheduleRunning(req.params.id)) {
      return res.status(409).json({ error: 'Une exécution de cette planification est déjà en cours' });
    }
    // Lance en arrière-plan, répond immédiatement
    executeSchedule(req.params.id).catch((err) => {
      console.error(`[run-now] ${req.params.id}:`, err.message);
    });
    res.json({ ok: true, message: 'Exécution lancée en arrière-plan' });
  } catch (err) { next(err); }
});

// GET /api/schedules/:id/history
router.get('/:id/history', async (req, res, next) => {
  try {
    const existing = await db.scheduledBackup.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Planification non trouvée' });
    if (req.user.role === 'responsable' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    const runs = await db.scheduledBackupRun.findMany({
      where: { scheduleId: req.params.id },
      orderBy: { startedAt: 'desc' },
      take: 50,
    });
    res.json(runs);
  } catch (err) { next(err); }
});


// POST /api/schedules/runs/:runId/pause
router.post('/runs/:runId/pause', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const run = await db.scheduledBackupRun.findUnique({ where: { id: req.params.runId }, include: { schedule: true } });
    if (!run) return res.status(404).json({ error: 'Exécution introuvable' });
    if (req.user.role === 'responsable' && run.schedule?.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    if (run.status !== 'running') return res.status(400).json({ error: 'Seule une exécution en cours peut être mise en pause' });
    const updated = await db.scheduledBackupRun.update({ where: { id: req.params.runId }, data: { status: 'paused' } });
    res.json(updated);
  } catch (err) { next(err); }
});

// POST /api/schedules/runs/:runId/resume
router.post('/runs/:runId/resume', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const run = await db.scheduledBackupRun.findUnique({ where: { id: req.params.runId }, include: { schedule: true } });
    if (!run) return res.status(404).json({ error: 'Exécution introuvable' });
    if (req.user.role === 'responsable' && run.schedule?.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    if (run.status !== 'paused') return res.status(400).json({ error: 'Seule une exécution en pause peut être reprise' });
    const updated = await db.scheduledBackupRun.update({ where: { id: req.params.runId }, data: { status: 'running' } });
    res.json(updated);
  } catch (err) { next(err); }
});

// DELETE /api/schedules/runs/:runId
router.delete('/runs/:runId', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const run = await db.scheduledBackupRun.findUnique({ where: { id: req.params.runId }, include: { schedule: true } });
    if (!run) return res.status(404).json({ error: 'Exécution introuvable' });
    if (req.user.role === 'responsable' && run.schedule?.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    await db.scheduledBackupRun.delete({ where: { id: req.params.runId } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});


// GET /api/schedules/active-runs — runs en cours
router.get('/active-runs', async (req, res, next) => {
  try {
    const where = req.user.role === 'responsable' ? { schedule: { ownerId: req.user.sub } } : {};
    const include = { schedule: { include: { sshServer: true, sftpServer: true } } };
    const [active, recent] = await Promise.all([
      db.scheduledBackupRun.findMany({
        where: { ...where, status: { in: ['running', 'paused'] } },
        include, orderBy: { startedAt: 'desc' },
      }),
      // Succès des 2 dernières minutes seulement (affichage « terminé » côté UI)
      db.scheduledBackupRun.findMany({
        where: { ...where, status: 'success', completedAt: { gte: new Date(Date.now() - 2 * 60 * 1000) } },
        include, orderBy: { completedAt: 'desc' },
      }),
    ]);
    // Un seul run par planification : l'exécution en cours prime sur un succès récent
    const bySchedule = new Map();
    for (const r of [...active, ...recent]) if (!bySchedule.has(r.scheduleId)) bySchedule.set(r.scheduleId, r);
    // Ne jamais renvoyer les serveurs bruts (encryptedCredentials)
    res.json([...bySchedule.values()].map((r) => ({ ...r, schedule: r.schedule ? sanitize(r.schedule) : null })));
  } catch (err) { next(err); }
});
module.exports = router;
