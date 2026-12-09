'use strict';
const { Router }   = require('express');
const { execSync } = require('child_process');
const fs           = require('fs');
const path         = require('path');
const os           = require('os');
const crypto       = require('crypto');
const tar          = require('tar');
const authMiddleware = require('../middleware/auth');
const requireRole    = require('../middleware/role');
const logger         = require('../utils/logger');
const env            = require('../../config/env');

const router = Router();
router.use(authMiddleware);
router.use(requireRole('admin'));

const CRYPTO_BASE  = path.resolve(__dirname, '../../../network/crypto-config');
const NETWORK_BASE = path.resolve(__dirname, '../../../network');
// Même résolution que services/fabric.js
const WALLET_PATH  = process.env.FABRIC_WALLET_ABS_PATH || path.resolve(env.FABRIC.WALLET_PATH);
const SNAPSHOT_DIR = path.resolve(__dirname, '../../../snapshots');
const MAX_IMPORT_BYTES = 512 * 1024 * 1024;

// AES-256-GCM encrypt/decrypt using MASTER_KEY
function aesEncrypt(buf, key32hex) {
  const key  = Buffer.from(key32hex, 'hex');
  const iv   = crypto.randomBytes(12);
  const c    = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc  = Buffer.concat([c.update(buf), c.final()]);
  const tag  = c.getAuthTag();
  return Buffer.concat([iv, tag, enc]);
}

function aesDecrypt(buf, key32hex) {
  const key  = Buffer.from(key32hex, 'hex');
  const iv   = buf.subarray(0, 12);
  const tag  = buf.subarray(12, 28);
  const enc  = buf.subarray(28);
  const d    = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]);
}

// POST /api/admin/export-config
router.post('/export-config', async (req, res, next) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbchain-export-'));
  const tarPath = path.join(os.tmpdir(), `config-export-${Date.now()}.tar.gz`);
  try {
    // 1. Fabric crypto-config
    const cryptoDest = path.join(tmp, 'crypto-config');
    fs.cpSync(CRYPTO_BASE, cryptoDest, { recursive: true });

    // 2. Wallet
    if (fs.existsSync(WALLET_PATH)) {
      fs.cpSync(WALLET_PATH, path.join(tmp, 'wallet'), { recursive: true });
    }

    // 3. Network config files (configtx, env files)
    const netDest = path.join(tmp, 'network');
    fs.mkdirSync(netDest, { recursive: true });
    for (const f of ['configtx.yaml', 'docker-compose-node1.yaml']) {
      const src = path.join(NETWORK_BASE, f);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(netDest, f));
    }

    // 4. PostgreSQL dump
    const pgDump = path.join(tmp, 'postgres.sql');
    const dbUrl  = env.DATABASE_URL;
    // --clean --if-exists : la restauration remplace les objets existants au lieu d'échouer dessus
    execSync(`pg_dump --clean --if-exists "${dbUrl}" -f "${pgDump}"`, { stdio: 'pipe' });

    // 5. Channel artifacts (genesis + channel tx)
    const artifacts = path.join(NETWORK_BASE, 'channel-artifacts');
    if (fs.existsSync(artifacts)) {
      fs.cpSync(artifacts, path.join(tmp, 'channel-artifacts'), { recursive: true });
    }

    // 5b. État du ledger : dernier snapshot Fabric disponible (voir services/snapshot.js)
    let ledgerSnapshot = null;
    if (fs.existsSync(SNAPSHOT_DIR)) {
      ledgerSnapshot = fs.readdirSync(SNAPSHOT_DIR).filter((f) => f.startsWith('ledger-') && f.endsWith('.tar.gz')).sort().pop() || null;
      if (ledgerSnapshot) {
        fs.mkdirSync(path.join(tmp, 'ledger'), { recursive: true });
        fs.copyFileSync(path.join(SNAPSHOT_DIR, ledgerSnapshot), path.join(tmp, 'ledger', ledgerSnapshot));
      }
    }

    // 6. Metadata
    fs.writeFileSync(path.join(tmp, 'export-meta.json'), JSON.stringify({
      exportedAt: new Date().toISOString(),
      exportedBy: req.user.email || req.user.sub,
      version: '1.1',
      ledgerSnapshot,
    }, null, 2));

    // 7. Create tar.gz
    await tar.create({ gzip: true, file: tarPath, cwd: tmp }, ['.']);

    // 8. Encrypt with MASTER_KEY
    const plain = fs.readFileSync(tarPath);
    const enc   = aesEncrypt(plain, env.MASTER_KEY);

    fs.rmSync(tmp,    { recursive: true, force: true });
    fs.unlinkSync(tarPath);

    logger.info('Config export generated', { by: req.user.sub });

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="securebackup-config-${Date.now()}.tar.gz.enc"`);
    res.send(enc);
  } catch (err) {
    fs.rmSync(tmp,     { recursive: true, force: true });
    if (fs.existsSync(tarPath)) fs.unlinkSync(tarPath);
    next(err);
  }
});

// POST /api/admin/import-config
router.post('/import-config', async (req, res, next) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbchain-import-'));
  const tarPath = path.join(os.tmpdir(), `config-import-${Date.now()}.tar.gz`);
  try {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_IMPORT_BYTES) return res.status(413).json({ error: 'Archive trop volumineuse' });
      chunks.push(chunk);
    }
    const encBuf = Buffer.concat(chunks);
    if (encBuf.length < 29) return res.status(400).json({ error: 'Archive vide ou invalide' });

    // Decrypt (échec = mauvaise clé, fichier altéré ou non chiffré)
    let plain;
    try { plain = aesDecrypt(encBuf, env.MASTER_KEY); } catch (_) {
      return res.status(400).json({ error: 'Archive illisible — fichier altéré ou MASTER_KEY différente' });
    }
    fs.writeFileSync(tarPath, plain);

    // Extract
    await tar.extract({ file: tarPath, cwd: tmp });
    fs.unlinkSync(tarPath);

    // Validate metadata
    const metaPath = path.join(tmp, 'export-meta.json');
    if (!fs.existsSync(metaPath)) return res.status(400).json({ error: 'Archive invalide — métadonnées manquantes' });
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

    // Restore PostgreSQL
    const pgSql = path.join(tmp, 'postgres.sql');
    if (fs.existsSync(pgSql)) {
      // pg_dump 17 émet « SET transaction_timeout », inconnu de PostgreSQL 16
      const sql = fs.readFileSync(pgSql, 'utf8').replace(/^SET transaction_timeout = .*$/gm, '');
      fs.writeFileSync(pgSql, sql);

      // Archives < 1.1 : dump sans --clean (CREATE TABLE sur des tables existantes).
      // On vide d'abord le schéma public, dans la MÊME transaction que la restauration.
      const legacy = !meta.version || Number.parseFloat(meta.version) < 1.1;
      const files = [];
      if (legacy) {
        const resetSql = path.join(tmp, 'reset-schema.sql');
        fs.writeFileSync(resetSql, 'DROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\nGRANT ALL ON SCHEMA public TO public;\n');
        files.push(resetSql);
      }
      files.push(pgSql);

      // Tout ou rien : arrêt à la première erreur, dans une seule transaction
      try {
        const fileArgs = files.map((f) => `-f "${f}"`).join(' ');
        execSync(`psql -v ON_ERROR_STOP=1 --single-transaction -q "${env.DATABASE_URL}" ${fileArgs}`, { stdio: 'pipe' });
      } catch (err) {
        const detail = (err.stderr || '').toString().trim().split('\n').filter(Boolean).pop() || err.message;
        throw new Error(`Restauration PostgreSQL annulée (aucune modification) : ${detail}`);
      }
    }

    logger.info('Config import completed', { by: req.user.sub, exportedAt: meta.exportedAt });
    res.json({ ok: true, exportedAt: meta.exportedAt, exportedBy: meta.exportedBy });
  } catch (err) {
    next(err);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    if (fs.existsSync(tarPath)) fs.unlinkSync(tarPath);
  }
});

// POST /api/admin/snapshot — déclenche un snapshot immédiat
router.post('/snapshot', async (req, res, next) => {
  try {
    const snapshot = require('../services/snapshot');
    const results = await snapshot.runAll();
    logger.info('Snapshot manuel déclenché', { by: req.user.sub });
    res.json({ ok: true, ...results });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/snapshots — liste les snapshots disponibles
router.get('/snapshots', (req, res) => {
  const snapshotDir = path.resolve(__dirname, '../../../snapshots');
  if (!fs.existsSync(snapshotDir)) return res.json([]);
  const files = fs.readdirSync(snapshotDir)
    .filter(f => f.endsWith('.gz') || f.endsWith('.sql'))
    .map(f => {
      const stat = fs.statSync(path.join(snapshotDir, f));
      return { name: f, size: stat.size, createdAt: stat.birthtime };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(files);
});

module.exports = router;
