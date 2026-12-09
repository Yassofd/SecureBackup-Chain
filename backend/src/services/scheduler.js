'use strict';
const cron = require('node-cron');
const { randomUUID } = require('crypto');
const path = require('path');
const db = require('./db');
const fabric = require('./fabric');
const pqSignature = require('./pq-signature');
const ipfs = require('./ipfs');
const sshService  = require('./ssh');
const sftpService = require('./sftp');
const { createEncryptStream } = require('./crypto');
const { decrypt: decryptCred } = require('./credentials');
const env = require('../../config/env');
const { notify, notifyAdmins } = require('./notifications');

// Map scheduleId → cron.ScheduledTask
const activeTasks = new Map();

function computeNextRun(cronExpression) {
  try {
    const interval = cron.schedule(cronExpression, () => {});
    interval.stop();
    // node-cron doesn't expose next-run natively; approximate with Date + 1 min buffer
    // For a proper implementation, use cron-parser (optional dependency)
    return null;
  } catch {
    return null;
  }
}

const CONTROL_INTERVAL_MS = 2000; // fréquence de mise à jour progression / lecture pause-annulation
const PAUSE_POLL_MS = 2000;

class RunCancelledError extends Error {
  constructor() { super('Exécution annulée par l\'utilisateur'); this.cancelled = true; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Enveloppe le flux source : compte les octets, met à jour la progression en base,
// suspend la lecture tant que le run est en pause (le flux distant est alors
// stoppé par contre-pression) et interrompt tout si le run a été supprimé.
function controlledSource(runId, iterable, totalBytes) {
  let copied = 0;
  let pausedMs = 0;
  let lastCheck = 0;
  const startedAt = Date.now();

  async function checkpoint(force = false) {
    if (!force && Date.now() - lastCheck < CONTROL_INTERVAL_MS) return;
    lastCheck = Date.now();
    let run = await db.scheduledBackupRun.findUnique({ where: { id: runId }, select: { status: true } });
    if (!run) throw new RunCancelledError();
    if (run.status === 'paused') {
      const pausedAt = Date.now();
      while (run && run.status === 'paused') {
        await sleep(PAUSE_POLL_MS);
        run = await db.scheduledBackupRun.findUnique({ where: { id: runId }, select: { status: true } });
      }
      pausedMs += Date.now() - pausedAt;
      if (!run) throw new RunCancelledError();
    }
    const activeSec = Math.max(0.001, (Date.now() - startedAt - pausedMs) / 1000);
    const ratio = totalBytes > 0 ? Math.min(1, copied / totalBytes) : 0;
    const etaSeconds = copied > 0 && totalBytes > copied
      ? Math.round(activeSec * (totalBytes - copied) / copied)
      : null;
    await db.scheduledBackupRun.update({
      where: { id: runId },
      data: { progress: Math.min(95, Math.floor(ratio * 95)), copiedBytes: BigInt(copied), etaSeconds },
    }).catch((err) => { if (err.code === 'P2025') throw new RunCancelledError(); throw err; });
  }

  async function* gen() {
    for await (const chunk of iterable) {
      await checkpoint();
      copied += chunk.length;
      yield chunk;
    }
    await checkpoint(true);
  }
  return { iterable: gen(), getCopied: () => copied };
}

// fetch() remplace l'erreur levée dans le flux par « fetch failed » / « aborted » :
// on remonte la chaîne .cause jusqu'au message d'origine (ex. tar distant en échec).
function rootMessage(err) {
  let e = err;
  while (e?.cause && e.cause !== e) e = e.cause;
  return e?.message || err?.message || String(err);
}

// Planifications en cours d'exécution dans ce processus : empêche deux transferts
// simultanés de la même planification (cron + run-now, ou cron plus long que sa période).
// Les runs « running/paused » orphelins d'un redémarrage sont nettoyés par loadAll().
const runningSchedules = new Set();

function isScheduleRunning(scheduleId) {
  return runningSchedules.has(scheduleId);
}

async function executeSchedule(scheduleId) {
  if (runningSchedules.has(scheduleId)) {
    console.warn(`[scheduler] ${scheduleId} déjà en cours d'exécution — déclenchement ignoré`);
    return;
  }
  runningSchedules.add(scheduleId);
  try {
    await runSchedule(scheduleId);
  } finally {
    runningSchedules.delete(scheduleId);
  }
}

async function runSchedule(scheduleId) {
  const schedule = await db.scheduledBackup.findUnique({
    where: { id: scheduleId },
    include: { sshServer: true, sftpServer: true },
  });
  if (!schedule) return;
  // Exécution manuelle autorisée même en pause : le cron d'une planification
  // en pause est désenregistré (registerTask/unregisterTask).

  const run = await db.scheduledBackupRun.create({
    data: {
      scheduleId,
      startedAt: new Date(),
      status: 'running',
    },
  });

  let conn = null;
  let source = null;
  const useSftp = !!schedule.sftpServerId;
  const closeConn = async () => {
    if (!conn) return;
    const c = conn; conn = null;
    try { useSftp ? await sftpService.closeConnection(c) : await sshService.closeConnection(c); } catch (_) {}
  };

  try {
    const server = useSftp ? schedule.sftpServer : schedule.sshServer;
    if (!server) {
      // Serveur supprimé : on met la planification en pause plutôt que d'échouer à chaque déclenchement
      unregisterTask(scheduleId);
      await db.scheduledBackup.update({ where: { id: scheduleId }, data: { status: 'paused' } });
      throw new Error(`${useSftp ? 'Serveur SFTP' : 'Serveur SSH'} introuvable — planification mise en pause`);
    }

    const credentials = JSON.parse(decryptCred(server.encryptedCredentials));
    const connParams = {
      host: server.host,
      port: server.port,
      username: server.username,
      auth_type: server.authType,
      credentials,
    };

    // Lecture distante en flux continu : ni fichier temporaire ni chargement en mémoire,
    // ce qui permet des sauvegardes planifiées de plusieurs To.
    if (useSftp) {
      conn = await sftpService.connect(connParams);
      source = await sftpService.openRemoteReadStream(conn, schedule.remotePath);
    } else {
      conn = await sshService.connect(connParams);
      source = await sshService.openRemoteReadStream(conn, schedule.remotePath);
    }
    const { isDirectory, size: totalBytes } = source;

    await db.scheduledBackupRun.update({
      where: { id: run.id },
      data: { progress: 0, totalBytes: BigInt(totalBytes), copiedBytes: 0n, etaSeconds: null },
    });

    const baseName = path.posix.basename(schedule.remotePath.replace(/\/+$/, ''));
    const fileName = isDirectory ? `${baseName}.tar.gz` : baseName;
    const mimeType = isDirectory ? 'application/gzip' : 'application/octet-stream';

    // distant → (contrôle pause/annulation + progression) → SHA-256 + SBC2 → IPFS
    const controlled = controlledSource(run.id, source.iterable, totalBytes);
    const { stream: encStream, getHash, getSize } = createEncryptStream(controlled.iterable, env.MASTER_KEY);
    const cid = await ipfs.addFromAsyncIterable(encStream, fileName);
    await closeConn();
    const localHash = getHash();
    const size = getSize();

    await db.scheduledBackupRun.update({ where: { id: run.id }, data: { progress: 97, totalBytes: BigInt(size), copiedBytes: BigInt(size), etaSeconds: 0 } });

    const backupId = randomUUID();
    const entry = await fabric.submitTransaction(
      'registerBackup',
      backupId, cid, fileName, localHash, String(size), mimeType,
    );
    await pqSignature.signBackup(entry); // ML-DSA-87 (post-quantique)

    if (schedule.ownerId) {
      await db.backupOwnership.create({ data: { backupId: entry.backupId, userId: schedule.ownerId } });
    }

    await db.scheduledBackupRun.update({
      where: { id: run.id },
      data: { completedAt: new Date(), status: 'success', backupId: entry.backupId, progress: 100, copiedBytes: BigInt(size), etaSeconds: 0 },
    }).catch((err) => { if (err.code !== 'P2025') throw err; });
    await db.scheduledBackup.update({
      where: { id: scheduleId },
      data: { lastRun: new Date(), lastStatus: 'success' },
    });

    if (schedule.ownerId) {
      const proto = useSftp ? 'SFTP' : 'SSH';
      notify(schedule.ownerId, 'schedule_success', 'Planification exécutée',
        `La planification "${schedule.name}" (${proto}) s'est exécutée avec succès (backup ${entry.backupId}).`);
    }

    // Rétention : supprimer les runs les plus anciens au-delà de retentionCount
    if (schedule.retentionCount) {
      const allRuns = await db.scheduledBackupRun.findMany({
        where: { scheduleId, status: 'success' },
        orderBy: { startedAt: 'desc' },
        select: { id: true },
      });
      if (allRuns.length > schedule.retentionCount) {
        const toDelete = allRuns.slice(schedule.retentionCount).map((r) => r.id);
        await db.scheduledBackupRun.deleteMany({ where: { id: { in: toDelete } } });
      }
    }
  } catch (err) {
    // fetch() enveloppe l'erreur levée dans le flux : on se fie à l'existence du run
    const cancelled = !!(err.cancelled || err.cause?.cancelled)
      || !(await db.scheduledBackupRun.findUnique({ where: { id: run.id }, select: { id: true } }).catch(() => null));
    // Le run peut avoir été supprimé (annulation) : ne pas échouer sur sa mise à jour
    await db.scheduledBackupRun.update({
      where: { id: run.id },
      data: { completedAt: new Date(), status: cancelled ? 'cancelled' : 'error', errorMessage: rootMessage(err) },
    }).catch(() => {});
    await db.scheduledBackup.update({
      where: { id: scheduleId },
      data: { lastRun: new Date(), lastStatus: cancelled ? 'cancelled' : 'error' },
    }).catch(() => {});
    if (cancelled) {
      if (schedule.ownerId) {
        notify(schedule.ownerId, 'schedule_cancelled', 'Exécution annulée',
          `L'exécution de la planification "${schedule.name}" a été annulée.`);
      }
    } else {
      if (schedule.ownerId) {
        notify(schedule.ownerId, 'schedule_error', 'Planification échouée',
          `La planification "${schedule.name}" a échoué : ${rootMessage(err)}`);
      }
      notifyAdmins('schedule_error', 'Planification échouée',
        `La planification "${schedule.name}" a échoué : ${rootMessage(err)}`, schedule.ownerId);
    }
  } finally {
    if (source?.iterable?.destroy) { try { source.iterable.destroy(); } catch (_) {} }
    await closeConn();
  }
}

function registerTask(schedule) {
  if (activeTasks.has(schedule.id)) {
    activeTasks.get(schedule.id).stop();
    activeTasks.delete(schedule.id);
  }
  if (schedule.status !== 'active') return;

  const task = cron.schedule(schedule.cronExpression, () => {
    executeSchedule(schedule.id).catch((err) => {
      console.error(`[scheduler] Erreur tâche ${schedule.id}:`, err.message);
    });
  });
  activeTasks.set(schedule.id, task);
}

function unregisterTask(scheduleId) {
  if (activeTasks.has(scheduleId)) {
    activeTasks.get(scheduleId).stop();
    activeTasks.delete(scheduleId);
  }
}

async function loadAll() {
  try {
    // Runs restés « en cours » lors d'un arrêt du backend : ils ne reprendront pas
    const stale = await db.scheduledBackupRun.updateMany({
      where: { status: { in: ['running', 'paused'] } },
      data: { status: 'error', completedAt: new Date(), errorMessage: 'Exécution interrompue par un redémarrage du serveur' },
    });
    if (stale.count) console.log(`[scheduler] ${stale.count} exécution(s) interrompue(s) marquée(s) en erreur`);
    const schedules = await db.scheduledBackup.findMany({ where: { status: 'active' } });
    for (const s of schedules) {
      if (cron.validate(s.cronExpression)) {
        registerTask(s);
      }
    }
    console.log(`[scheduler] ${schedules.length} tâche(s) chargée(s)`);
  } catch (err) {
    console.error('[scheduler] Erreur au chargement:', err.message);
  }
}

module.exports = { loadAll, registerTask, unregisterTask, executeSchedule, isScheduleRunning };
