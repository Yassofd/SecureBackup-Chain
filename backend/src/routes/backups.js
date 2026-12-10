'use strict';
const { Router } = require('express');
const { PassThrough } = require('stream');
const multer = require('multer');
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const fabric = require('../services/fabric');
const pqSignature = require('../services/pq-signature');
const ipfs = require('../services/ipfs');
const busboy = require('busboy');
const { sha256File, createEncryptStream, createDecryptStream } = require('../services/crypto');
const { pipeline: pipelineAsync } = require('stream/promises');
const { Readable } = require('stream');
const { encrypt: encryptCred, decrypt: decryptCred } = require('../services/credentials');
const sshService = require('../services/ssh');
const sftpService = require('../services/sftp');
const db = require('../services/db');
const { notify } = require('../services/notifications');
const logger = require('../utils/logger');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/role');
const env = require('../../config/env');

const router = Router();

// ── Sessions de chunked upload ────────────────────────────────────────────────
// Permet d'uploader de gros fichiers via le tunnel Codespaces en découpant en
// morceaux de 50 Mo. Chaque chunk arrive dans une requête séparée → aucun
// timeout tunnel. Le pipeline AES+IPFS reste en streaming continu.
const chunkSessions = new Map();
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000; // 2h sans activité
  for (const [id, s] of chunkSessions) {
    if (s.createdAt < cutoff) { s.passthrough.destroy(); chunkSessions.delete(id); }
  }
}, 10 * 60 * 1000).unref(); // ne bloque pas l'arrêt du processus (tests, SIGTERM)

// multer diskStorage conservé uniquement pour la route /verify (fichiers modérés)
const upload = multer({
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (req, file, cb) => cb(null, `sbc-verify-${randomUUID()}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 * 1024 }, // 10 Go max pour verify
});

router.use(authMiddleware);

// POST /api/backups — admin et responsable uniquement
// Streaming pur via busboy : zéro fichier temporaire, zéro Buffer complet en RAM.
// Pipeline : HTTP body → busboy → hash+cipher (single pass) → IPFS
// Supporte des fichiers de taille quelconque (3 To et plus).
router.post('/', requireRole('admin', 'responsable'), async (req, res, next) => {
  const ct = req.headers['content-type'] || '';
  if (!ct.includes('multipart/form-data')) {
    return res.status(400).json({ error: 'multipart/form-data requis' });
  }

  try {
    await new Promise((resolve, reject) => {
      const bb = busboy({ headers: req.headers, limits: { files: 1 } });
      let handled = false;

      bb.on('file', async (fieldName, fileStream, info) => {
        if (handled) { fileStream.resume(); return; }
        handled = true;

        const filename = info.filename || 'file';
        const mimeType = info.mimeType || 'application/octet-stream';

        try {
          // Single pass : hash SHA-256 du clair + chiffrement SBC2 (AES-256-GCM segmenté) simultanés
          const { stream: encStream, getHash, getSize } = createEncryptStream(fileStream, env.MASTER_KEY);

          // Envoi streamé vers IPFS — le chiffré n'est jamais écrit sur disque
          const cid = await ipfs.addFromAsyncIterable(encStream, filename);

          const fileHash = getHash(); // disponible après consommation complète du stream
          const size     = getSize();

          const backupId = randomUUID();
          const entry = await fabric.submitTransaction(
            'registerBackup',
            backupId, cid, filename, fileHash, String(size), mimeType,
          );
          await pqSignature.signBackup(entry); // ML-DSA-87 (post-quantique)

          await db.backupOwnership.create({ data: { backupId: entry.backupId, userId: req.user.sub } });

          const sizeFmt = size >= 1073741824
            ? `${(size / 1073741824).toFixed(2)} Go`
            : `${(size / 1048576).toFixed(1)} Mo`;
          notify(req.user.sub, 'backup_success', 'Sauvegarde créée',
            `Fichier "${filename}" (${sizeFmt}) sauvegardé avec succès.`);

          res.status(201).json({ backupId: entry.backupId, cid: entry.cid, txId: entry.txId });
          resolve();
        } catch (err) {
          fileStream.destroy(); // libère busboy — évite le blocage par backpressure
          reject(err);
        }
      });

      bb.on('finish', () => { if (!handled) reject(new Error('No file uploaded')); });
      bb.on('error', reject);
      req.pipe(bb);
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/backups/chunks/:uploadId — chunked upload pour gros fichiers
// Chaque chunk est envoyé en application/octet-stream avec les headers x-chunk-*.
// Le pipeline AES+IPFS démarre dès le premier chunk et reste ouvert jusqu'au dernier.
router.post(
  '/chunks/:uploadId',
  requireRole('admin', 'responsable'),
  (req, res, next) => {
    // Collecter le body brut (chunk binaire) sans parser JSON/multipart
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => { req.rawBody = Buffer.concat(chunks); next(); });
    req.on('error', next);
  },
  async (req, res, next) => {
    const { uploadId } = req.params;
    const chunkIndex  = parseInt(req.headers['x-chunk-index']  ?? '0', 10);
    const totalChunks = parseInt(req.headers['x-total-chunks'] ?? '1', 10);
    const filename    = decodeURIComponent(req.headers['x-filename']  || 'file');
    const mimeType    = req.headers['x-mime-type'] || 'application/octet-stream';

    try {
      let session = chunkSessions.get(uploadId);

      if (chunkIndex === 0) {
        if (session) return res.status(409).json({ error: 'Session d\'upload déjà existante' });
        const passthrough = new PassThrough();
        const { stream: encStream, getHash, getSize } = createEncryptStream(passthrough, env.MASTER_KEY);
        const ipfsPromise = ipfs.addFromAsyncIterable(encStream, filename);
        session = { passthrough, ipfsPromise, getHash, getSize, filename, mimeType, createdAt: Date.now(), userId: req.user.sub, nextIndex: 0 };
        chunkSessions.set(uploadId, session);
      }

      // Une session n'appartient qu'à son créateur (uploadId choisi par le client)
      if (!session || session.userId !== req.user.sub) {
        return res.status(400).json({ error: 'Session introuvable — relancer depuis le chunk 0' });
      }
      if (chunkIndex !== session.nextIndex) {
        return res.status(409).json({ error: `Chunk ${session.nextIndex} attendu, ${chunkIndex} reçu` });
      }
      session.nextIndex += 1;

      // Écriture du chunk dans le stream avec gestion de la backpressure
      await new Promise((resolve, reject) => {
        const ok = session.passthrough.write(req.rawBody, (err) => (err ? reject(err) : resolve()));
        if (!ok) session.passthrough.once('drain', resolve);
      });

      const isLast = chunkIndex === totalChunks - 1;
      if (!isLast) return res.json({ ok: true, received: chunkIndex + 1, total: totalChunks });

      // Dernier chunk : finaliser le stream et attendre IPFS
      session.passthrough.end();
      const cid      = await session.ipfsPromise;
      const fileHash = session.getHash();
      const size     = session.getSize();
      chunkSessions.delete(uploadId);

      const backupId = randomUUID();
      const entry = await fabric.submitTransaction(
        'registerBackup',
        backupId, cid, session.filename, fileHash, String(size), session.mimeType,
      );
      await pqSignature.signBackup(entry); // ML-DSA-87 (post-quantique)
      await db.backupOwnership.create({ data: { backupId: entry.backupId, userId: session.userId } });

      const sizeFmt = size >= 1073741824
        ? `${(size / 1073741824).toFixed(2)} Go`
        : `${(size / 1048576).toFixed(1)} Mo`;
      notify(session.userId, 'backup_success', 'Sauvegarde créée',
        `Fichier "${session.filename}" (${sizeFmt}) sauvegardé avec succès.`);

      return res.status(201).json({ backupId: entry.backupId, cid: entry.cid, txId: entry.txId });
    } catch (err) {
      chunkSessions.delete(uploadId);
      next(err);
    }
  },
);

// Erreur de déchiffrement / authentification (données altérées, tronquées ou mauvaise clé)
function isIntegrityError(err) {
  return /authenticate|tronqu|SBC2|bad decrypt|wrong final block/i.test(err?.message || '');
}

// Restaure une sauvegarde en flux vers un serveur distant : IPFS → déchiffrement
// SBC2 authentifié → fichier temporaire distant → vérification du SHA-256 →
// renommage. Jamais de fichier complet en mémoire ni sur le disque local.
// remote = { pushStream(stream, path), moveRemote(from, to), removeRemote(path) }
async function restoreStreamTo(entry, remote, destFilePath) {
  await pqSignature.assertNotTampered(entry); // métadonnées du ledger signées ML-DSA-87
  const partPath = `${destFilePath}.sbc-part`;
  const source = await ipfs.catStream(entry.cid);
  const dec = createDecryptStream(source, env.MASTER_KEY);
  try {
    await remote.pushStream(dec.stream, partPath);
  } catch (err) {
    source.destroy();
    await remote.removeRemote(partPath);
    if (isIntegrityError(err)) {
      const e = new Error('Intégrité compromise : le déchiffrement authentifié a échoué'); e.status = 422; throw e;
    }
    throw err;
  }
  if (dec.getHash() !== entry.fileHash) {
    await remote.removeRemote(partPath);
    const e = new Error('Intégrité compromise : le hash ne correspond pas'); e.status = 422; throw e;
  }
  await remote.moveRemote(partPath, destFilePath);
  return dec.getSize();
}

// GET /api/backups — tous les rôles (responsable : filtré sur ses fichiers)
router.get('/', async (req, res, next) => {
  try {
    let backups = await fabric.evaluateTransaction('getAllBackups');

    if (req.user.role === 'responsable') {
      const owned = await db.backupOwnership.findMany({
        where: { userId: req.user.sub },
        select: { backupId: true },
      });
      const ownedSet = new Set(owned.map((o) => o.backupId));
      backups = backups.filter((b) => ownedSet.has(b.backupId));
    }

    // Le ledger renvoie l'ordre des clés (UUID aléatoires) : ordre chronologique croissant
    backups.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
    res.json(backups);
  } catch (err) { next(err); }
});

// GET /api/backups/pq-public-keys — clés publiques ML-DSA-87 (vérification externe par un auditeur)
router.get('/pq-public-keys', async (req, res, next) => {
  try {
    res.json({ algorithm: pqSignature.ALGORITHM, standard: 'NIST FIPS 204', keys: await pqSignature.getPublicKeys() });
  } catch (err) { next(err); }
});

// GET /api/backups/:id/pq-signature — signature brute + message canonique (vérification externe)
router.get('/:id/pq-signature', async (req, res, next) => {
  try {
    if (req.user.role === 'responsable') {
      const own = await db.backupOwnership.findFirst({ where: { backupId: req.params.id, userId: req.user.sub } });
      if (!own) return res.status(403).json({ error: 'Accès refusé' });
    }
    const entry = await fabric.evaluateTransaction('getBackup', req.params.id);
    const row = await db.backupPqSignature.findUnique({ where: { backupId: req.params.id } });
    if (!row) return res.status(404).json({ error: 'Sauvegarde non signée' });
    res.json({
      backupId: row.backupId,
      algorithm: row.algorithm,
      keyId: row.keyId,
      signedAt: row.signedAt,
      signature: row.signature,
      message: pqSignature.canonicalMessage(entry).toString('base64'),
      verification: await pqSignature.verifyBackup(entry),
    });
  } catch (err) {
    if (err.message?.includes('introuvable')) return res.status(404).json({ error: err.message });
    next(err);
  }
});

// GET /api/backups/:id — tous les rôles (responsable : vérifie ownership)
router.get('/:id', async (req, res, next) => {
  try {
    if (req.user.role === 'responsable') {
      const own = await db.backupOwnership.findFirst({
        where: { backupId: req.params.id, userId: req.user.sub },
      });
      if (!own) return res.status(403).json({ error: 'Accès refusé' });
    }

    const entry = await fabric.evaluateTransaction('getBackup', req.params.id);
    const pqSig = await pqSignature.verifyBackup(entry);
    res.json({ ...entry, pqSignature: pqSig });
  } catch (err) {
    if (err.message?.includes('introuvable')) return res.status(404).json({ error: err.message });
    next(err);
  }
});

// POST /api/backups/:id/verify — tous les rôles
router.post('/:id/verify', upload.single('file'), async (req, res, next) => {
  const tempPath = req.file?.path;
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const fileHash = await sha256File(tempPath);
    const result = await fabric.submitTransaction('verifyIntegrity', req.params.id, fileHash);
    if (!result.valid) {
      notify(req.user.sub, 'integrity_failure', 'Intégrité compromise',
        `La vérification de la sauvegarde ${req.params.id} a échoué — le fichier semble altéré.`);
    }
    // verifyIntegrity écrit déjà l'entrée INTEGRITY_VERIFIED sur le ledger
    logger.info('[audit] Vérification d\'intégrité', { backupId: req.params.id, valid: result.valid, user: req.user.email });
    res.json(result);
  } catch (err) {
    if (err.message?.includes('introuvable')) return res.status(404).json({ error: err.message });
    next(err);
  } finally {
    if (tempPath) fs.unlink(tempPath, () => {});
  }
});

// GET /api/backups/:id/download — admin et responsable uniquement
router.get('/:id/download', requireRole('admin', 'responsable'), async (req, res, next) => {
  try {
    if (req.user.role === 'responsable') {
      const own = await db.backupOwnership.findFirst({
        where: { backupId: req.params.id, userId: req.user.sub },
      });
      if (!own) return res.status(403).json({ error: 'Accès refusé' });
    }

    const entry = await fabric.evaluateTransaction('getBackup', req.params.id);
    await pqSignature.assertNotTampered(entry); // 422 si la signature ML-DSA-87 ne correspond pas
    // Fail-closed : pas de trace d'audit, pas de fichier.
    try {
      await fabric.submitTransaction('recordAuditEntry', 'BACKUP_READ', req.params.id, JSON.stringify({
        fileName: entry.fileName, userId: req.user.sub, userEmail: req.user.email,
      }));
    } catch (err) {
      logger.error(`[download] ${req.params.id} refusé, audit impossible : ${err.message}`);
      return res.status(503).json({ error: 'Registre d\'audit indisponible : téléchargement refusé. Réessayez plus tard.' });
    }
    // Lecture et déchiffrement en flux : taille illimitée, mémoire bornée.
    const source = await ipfs.catStream(entry.cid);
    const dec = createDecryptStream(source, env.MASTER_KEY);
    const it = dec.stream[Symbol.asyncIterator]();
    let first;
    try {
      // Premier segment lu AVANT les en-têtes : mauvaise clé / en-tête altéré → erreur HTTP propre
      first = await it.next();
    } catch (err) {
      source.destroy();
      if (isIntegrityError(err)) return res.status(422).json({ error: 'Intégrité compromise : déchiffrement authentifié impossible' });
      throw err;
    }
    async function* plain() {
      if (!first.done) yield first.value;
      for (;;) { const n = await it.next(); if (n.done) return; yield n.value; }
    }

    res.setHeader('Content-Type', entry.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${entry.fileName}"`);
    if (/^\d+$/.test(String(entry.fileSize ?? ''))) res.setHeader('Content-Length', String(entry.fileSize));
    try {
      await pipelineAsync(Readable.from(plain()), res);
    } catch (err) {
      // En-têtes déjà envoyés : on coupe la connexion pour que le client voie un transfert incomplet
      source.destroy();
      logger.error(`[download] ${req.params.id} interrompu : ${err.message}`);
      res.destroy(err);
      return;
    }
    if (dec.getHash() !== entry.fileHash) {
      logger.error(`[download] ${req.params.id} : hash du clair différent du ledger`);
    }
  } catch (err) {
    if (err.message?.includes('introuvable')) return res.status(404).json({ error: err.message });
    if (err.status === 422 && !res.headersSent) return res.status(422).json({ error: err.message });
    next(err);
  }
});

// POST /api/backups/remote — sauvegarde depuis un serveur distant via SSH
router.post('/remote', requireRole('admin', 'responsable'), async (req, res, next) => {
  let tmpPath = null;
  let ssh = null;
  try {
    const { serverId, remotePath } = req.body;
    if (!serverId || !remotePath) {
      return res.status(400).json({ error: 'serverId et remotePath sont obligatoires' });
    }

    // Récupérer + déchiffrer les credentials
    const server = await db.sshServer.findUnique({ where: { id: serverId } });
    if (!server) return res.status(404).json({ error: 'Serveur SSH non trouvé' });
    if (req.user.role !== 'admin' && server.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const credentials = JSON.parse(decryptCred(server.encryptedCredentials));

    // Connexion SSH
    ssh = await sshService.connect({
      host: server.host,
      port: server.port,
      username: server.username,
      auth_type: server.authType,
      credentials,
    });

    // Hash distant
    const remoteFileHash = await sshService.remoteHash(ssh, remotePath);

    // Téléchargement
    const { localPath, isDirectory } = await sshService.fetchRemotePath(ssh, remotePath);
    tmpPath = localPath;

    await sshService.closeConnection(ssh);
    ssh = null;

    // Single pass streaming : hash SHA-256 + chiffrement AES → IPFS sans fichier chiffré temporaire
    const baseName = path.posix.basename(remotePath);
    const fileName = isDirectory ? `${baseName}.tar.gz` : baseName;
    const mimeType = isDirectory ? 'application/gzip' : 'application/octet-stream';
    const size = fs.statSync(tmpPath).size;

    const { stream: encStream, getHash: getLocalHash } = createEncryptStream(
      fs.createReadStream(tmpPath), env.MASTER_KEY,
    );
    const cid = await ipfs.addFromAsyncIterable(encStream, fileName);
    const localHash = getLocalHash();

    // Enregistrement Fabric
    const backupId = randomUUID();
    const entry = await fabric.submitTransaction(
      'registerBackup',
      backupId, cid, fileName, localHash, String(size), mimeType,
    );
    await pqSignature.signBackup(entry); // ML-DSA-87 (post-quantique)

    await db.backupOwnership.create({ data: { backupId: entry.backupId, userId: req.user.sub } });
    notify(req.user.sub, 'backup_success', 'Sauvegarde distante créée',
      `Fichier "${fileName}" depuis ${server.username}@${server.host}:${remotePath} sauvegardé avec succès.`);

    res.status(201).json({
      backupId: entry.backupId,
      cid: entry.cid,
      txId: entry.txId,
      remoteHash: remoteFileHash,
      localHash,
      source: `${server.username}@${server.host}:${remotePath}`,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  } finally {
    if (ssh) { try { await sshService.closeConnection(ssh); } catch (_) {} }
    if (tmpPath) fs.unlink(tmpPath, () => {}); // seul fichier temp : le clair téléchargé via SSH
  }
});

// POST /api/backups/sftp-remote — sauvegarde depuis un serveur SFTP
router.post('/sftp-remote', requireRole('admin', 'responsable'), async (req, res, next) => {
  let tmpPath = null;
  let sftp = null;
  try {
    const { serverId, remotePath } = req.body;
    if (!serverId || !remotePath) {
      return res.status(400).json({ error: 'serverId et remotePath sont obligatoires' });
    }

    const server = await db.sftpServer.findUnique({ where: { id: serverId } });
    if (!server) return res.status(404).json({ error: 'Serveur SFTP non trouvé' });
    if (req.user.role !== 'admin' && server.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const credentials = JSON.parse(decryptCred(server.encryptedCredentials));

    sftp = await sftpService.connect({
      host: server.host,
      port: server.port,
      username: server.username,
      auth_type: server.authType,
      credentials,
    });

    const { localPath, isDirectory } = await sftpService.fetchRemotePath(sftp, remotePath);
    tmpPath = localPath;

    await sftpService.closeConnection(sftp);
    sftp = null;

    const baseName = path.posix.basename(remotePath);
    const fileName = isDirectory ? `${baseName}.tar.gz` : baseName;
    const mimeType = isDirectory ? 'application/gzip' : 'application/octet-stream';
    const size = fs.statSync(tmpPath).size;

    const { stream: encStream, getHash } = createEncryptStream(
      fs.createReadStream(tmpPath), env.MASTER_KEY,
    );
    const cid = await ipfs.addFromAsyncIterable(encStream, fileName);
    const fileHash = getHash();

    const backupId = randomUUID();
    const entry = await fabric.submitTransaction(
      'registerBackup',
      backupId, cid, fileName, fileHash, String(size), mimeType,
    );
    await pqSignature.signBackup(entry); // ML-DSA-87 (post-quantique)

    await db.backupOwnership.create({ data: { backupId: entry.backupId, userId: req.user.sub } });

    const sizeFmt = size >= 1073741824
      ? `${(size / 1073741824).toFixed(2)} Go`
      : `${(size / 1048576).toFixed(1)} Mo`;
    notify(req.user.sub, 'backup_success', 'Sauvegarde SFTP créée',
      `Fichier "${fileName}" depuis ${server.username}@${server.host}:${remotePath} (${sizeFmt}) sauvegardé.`);

    res.status(201).json({
      backupId: entry.backupId,
      cid: entry.cid,
      txId: entry.txId,
      source: `${server.username}@${server.host}:${remotePath}`,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  } finally {
    if (sftp) { try { await sftpService.closeConnection(sftp); } catch (_) {} }
    if (tmpPath) fs.unlink(tmpPath, () => {});
  }
});

// POST /api/backups/:id/restore-sftp — restaure vers un serveur SFTP
router.post('/:id/restore-sftp', requireRole('admin', 'responsable'), async (req, res, next) => {
  let sftp = null;
  try {
    const { sftp_server_id, destination_path, overwrite = false } = req.body;
    if (!sftp_server_id || !destination_path) {
      return res.status(400).json({ error: 'sftp_server_id et destination_path sont obligatoires' });
    }

    const entry = await fabric.evaluateTransaction('getBackup', req.params.id);

    if (req.user.role === 'responsable') {
      const own = await db.backupOwnership.findFirst({
        where: { backupId: req.params.id, userId: req.user.sub },
      });
      if (!own) return res.status(403).json({ error: 'Accès refusé' });
    }

    const server = await db.sftpServer.findUnique({ where: { id: sftp_server_id } });
    if (!server) return res.status(404).json({ error: 'Serveur SFTP non trouvé' });
    if (req.user.role !== 'admin' && server.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé au serveur SFTP' });
    }
    const credentials = JSON.parse(decryptCred(server.encryptedCredentials));

    sftp = await sftpService.connect({
      host: server.host,
      port: server.port,
      username: server.username,
      auth_type: server.authType,
      credentials,
    });

    const destDir = destination_path.replace(/\/$/, '');
    const destFilePath = `${destDir}/${entry.fileName}`;

    const fileExists = await sftpService.remoteFileExists(sftp, destFilePath);
    if (fileExists && !overwrite) {
      return res.status(409).json({ error: 'Le fichier existe déjà à destination', fileExists: true, path: destFilePath });
    }

    await sftpService.mkdirRemote(sftp, destDir);

    const client = sftp;
    const restoredSize = await restoreStreamTo(entry, {
      pushStream:   (stream, p) => sftpService.pushStream(client, stream, p),
      moveRemote:   (a, b) => sftpService.moveRemote(client, a, b),
      removeRemote: (p) => sftpService.removeRemote(client, p),
    }, destFilePath);

    await sftpService.closeConnection(sftp);
    sftp = null;

    await fabric.submitTransaction(
      'recordAuditEntry',
      'restore_sftp',
      req.params.id,
      JSON.stringify({ destination: `${server.username}@${server.host}:${destFilePath}`, userId: req.user.sub, userEmail: req.user.email }),
    );

    notify(req.user.sub, 'restore_success', 'Restauration SFTP terminée',
      `Fichier "${entry.fileName}" restauré vers ${server.username}@${server.host}:${destFilePath}`);

    res.json({
      ok: true,
      destination: `${server.username}@${server.host}:${destFilePath}`,
      fileName: entry.fileName,
      size: restoredSize,
    });
  } catch (err) {
    if (err.message?.includes('introuvable')) return res.status(404).json({ error: err.message });
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  } finally {
    if (sftp) { try { await sftpService.closeConnection(sftp); } catch (_) {} }
  }
});

// POST /api/backups/:id/restore-remote — restaure vers un serveur SSH
router.post('/:id/restore-remote', requireRole('admin', 'responsable'), async (req, res, next) => {
  let ssh = null;
  try {
    const { ssh_server_id, destination_path, preserve_permissions = false, overwrite = false } = req.body;
    if (!ssh_server_id || !destination_path) {
      return res.status(400).json({ error: 'ssh_server_id et destination_path sont obligatoires' });
    }

    // 1. Métadonnées depuis Fabric
    const entry = await fabric.evaluateTransaction('getBackup', req.params.id);

    // 2. Vérification des droits
    if (req.user.role === 'responsable') {
      const own = await db.backupOwnership.findFirst({
        where: { backupId: req.params.id, userId: req.user.sub },
      });
      if (!own) return res.status(403).json({ error: 'Accès refusé' });
    }

    // 3. Credentials SSH
    const server = await db.sshServer.findUnique({ where: { id: ssh_server_id } });
    if (!server) return res.status(404).json({ error: 'Serveur SSH non trouvé' });
    if (req.user.role !== 'admin' && server.ownerId !== req.user.sub) {
      return res.status(403).json({ error: 'Accès refusé au serveur SSH' });
    }
    const credentials = JSON.parse(decryptCred(server.encryptedCredentials));

    // 4. Connexion SSH (le contenu est lu, déchiffré et vérifié en flux à l'étape 11)
    ssh = await sshService.connect({
      host: server.host,
      port: server.port,
      username: server.username,
      auth_type: server.authType,
      credentials,
    });

    // 7. Espace disque
    const expectedSize = Number(entry.fileSize) || 0;
    const availableBytes = await sshService.checkDiskSpace(ssh, '/');
    if (availableBytes < expectedSize * 1.2) {
      return res.status(507).json({
        error: `Espace insuffisant : ${(availableBytes / 1024 / 1024).toFixed(1)} Mo disponibles, ${(expectedSize / 1024 / 1024).toFixed(1)} Mo requis`,
      });
    }

    // 8. Chemin de destination du fichier
    const destDir = destination_path.replace(/\/$/, '');
    const destFilePath = `${destDir}/${entry.fileName}`;

    // 9. Vérification fichier existant
    const fileExists = await sshService.remoteFileExists(ssh, destFilePath);
    if (fileExists && !overwrite) {
      return res.status(409).json({ error: 'Le fichier existe déjà à destination', fileExists: true, path: destFilePath });
    }

    // 10. Création du répertoire destination
    await sshService.mkdirRemote(ssh, destDir);

    // 11. IPFS → déchiffrement → fichier distant temporaire → hash vérifié → renommage
    const client = ssh;
    const restoredSize = await restoreStreamTo(entry, {
      pushStream:   (stream, p) => sshService.pushStream(client, stream, p),
      moveRemote:   (a, b) => sshService.moveRemote(client, a, b),
      removeRemote: (p) => sshService.removeRemote(client, p),
    }, destFilePath);

    // 12. Si tar.gz : décompression distante
    const isTar = entry.fileName.endsWith('.tar.gz') || entry.mimeType === 'application/gzip';
    if (isTar) {
      const tarFlags = preserve_permissions ? '-xzpf' : '-xzf';
      const q = sshService.shellQuote;
      await sshService.executeCommand(ssh, `tar ${tarFlags} ${q(destFilePath)} -C ${q(destDir)} && rm -f ${q(destFilePath)}`);
    }

    await sshService.closeConnection(ssh);
    ssh = null;

    // 13. Audit Fabric
    await fabric.submitTransaction(
      'recordAuditEntry',
      'restore_remote',
      req.params.id,
      JSON.stringify({ destination: `${server.username}@${server.host}:${destFilePath}`, userId: req.user.sub, userEmail: req.user.email }),
    );

    // 14. Notification
    notify(req.user.sub, 'restore_success', 'Restauration terminée',
      `Fichier "${entry.fileName}" restauré vers ${server.username}@${server.host}:${destFilePath}`);

    res.json({
      ok: true,
      destination: `${server.username}@${server.host}:${destFilePath}`,
      fileName: entry.fileName,
      size: restoredSize,
      decompressed: isTar,
    });
  } catch (err) {
    if (err.message?.includes('introuvable')) return res.status(404).json({ error: err.message });
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  } finally {
    if (ssh) { try { await sshService.closeConnection(ssh); } catch (_) {} }
  }
});

module.exports = router;
