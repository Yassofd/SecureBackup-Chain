'use strict';
const { Router } = require('express');
const db = require('../services/db');
const { encrypt, decrypt } = require('../services/credentials');
const sshService = require('../services/ssh');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/role');

const router = Router();
router.use(authMiddleware);

function sanitizeServer(s) {
  const { encryptedCredentials, ...rest } = s;
  return rest;
}

// GET /api/ssh-servers
router.get('/', async (req, res, next) => {
  try {
    const where = req.user.role === 'admin' ? {} : { ownerId: req.user.sub };
    const servers = await db.sshServer.findMany({ where, orderBy: { createdAt: 'desc' } });
    res.json(servers.map(sanitizeServer));
  } catch (err) { next(err); }
});

// POST /api/ssh-servers — admin et responsable
router.post('/', requireRole('admin', 'responsable'), async (req, res, next) => {
  const { name, host, port = 22, username, auth_type, credentials, description } = req.body;
  console.log('[ssh-servers POST]', { name, host, port, username, auth_type, hasCredentials: !!credentials, user: req.user?.sub, role: req.user?.role });
  try {
    if (!name || !host || !username || !auth_type || !credentials) {
      return res.status(400).json({ error: 'Champs obligatoires manquants' });
    }
    if (!['password', 'key'].includes(auth_type)) {
      return res.status(400).json({ error: 'auth_type invalide' });
    }
    if (auth_type === 'password' && (!credentials || !credentials.password)) {
      return res.status(400).json({ error: 'Le mot de passe est requis' });
    }

    const encryptedCredentials = encrypt(JSON.stringify(credentials));
    const server = await db.sshServer.create({
      data: {
        name,
        host,
        port: Number(port),
        username,
        authType: auth_type,
        encryptedCredentials,
        description: description || null,
        ownerId: req.user.sub,
      },
    });
    res.status(201).json(sanitizeServer(server));
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'Un serveur avec ce nom existe déjà' });
    next(err);
  }
});

// PUT /api/ssh-servers/:id
router.put('/:id', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const existing = await db.sshServer.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Serveur non trouvé' });
    if (req.user.role !== 'admin' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const { name, host, port, username, auth_type, credentials, description } = req.body;
    const data = {};
    if (name !== undefined) data.name = name;
    if (host !== undefined) data.host = host;
    if (port !== undefined) data.port = Number(port);
    if (username !== undefined) data.username = username;
    if (auth_type !== undefined) {
      if (!['password', 'key'].includes(auth_type)) return res.status(400).json({ error: 'auth_type invalide' });
      data.authType = auth_type;
    }
    // Le formulaire d'édition envoie credentials: {} quand on ne retape pas le secret :
    // ne remplacer les identifiants que si un mot de passe ou une clé est fourni.
    if (credentials && (credentials.password || credentials.privateKey)) {
      data.encryptedCredentials = encrypt(JSON.stringify(credentials));
    }
    if (description !== undefined) data.description = description;

    const updated = await db.sshServer.update({ where: { id: req.params.id }, data });
    res.json(sanitizeServer(updated));
  } catch (err) { next(err); }
});

// DELETE /api/ssh-servers/:id
router.delete('/:id', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const existing = await db.sshServer.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Serveur non trouvé' });
    if (req.user.role !== 'admin' && existing.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    // Ne pas laisser de planification sans serveur (sauvegardes silencieusement interrompues)
    const linked = await db.scheduledBackup.findMany({ where: { sshServerId: req.params.id }, select: { name: true } });
    if (linked.length > 0) {
      return res.status(409).json({
        error: `Serveur utilisé par ${linked.length} planification(s) : ${linked.map((l) => l.name).join(', ')}. Supprimez-les ou changez leur serveur d'abord.`,
        schedules: linked.map((l) => l.name),
      });
    }
    await db.sshServer.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

// POST /api/ssh-servers/:id/test
router.post('/:id/test', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    const server = await db.sshServer.findUnique({ where: { id: req.params.id } });
    if (!server) return res.status(404).json({ error: 'Serveur non trouvé' });
    if (req.user.role !== 'admin' && server.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const credentials = JSON.parse(decrypt(server.encryptedCredentials));
    await sshService.testConnection({
      host: server.host,
      port: server.port,
      username: server.username,
      auth_type: server.authType,
      credentials,
    });
    res.json({ ok: true, message: 'Connexion SSH réussie' });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    // Erreur SSH : retourner un 200 avec ok:false pour l'UI
    res.json({ ok: false, message: err.message });
  }
});

module.exports = router;
