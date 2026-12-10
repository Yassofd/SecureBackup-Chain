'use strict';
/*
 * Outils communs du banc d'évaluation SecureBackup-Chain (chapitre 4 du mémoire).
 * Toutes les mesures sont écrites en CSV brut (une ligne par répétition) dans
 * backend/eval-results/<run>/ : aucune moyenne n'est calculée ici, l'analyse
 * statistique se fait ensuite sur les fichiers bruts.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const env = require('../../config/env');
const ipfs = require('../../src/services/ipfs');
const fabric = require('../../src/services/fabric');
const { createEncryptStream, createDecryptStream } = require('../../src/services/crypto');
const pqSignature = require('../../src/services/pq-signature');

const RUN_ID = process.env.EVAL_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-');
const OUT_DIR = path.resolve(__dirname, '../../eval-results', RUN_ID);
fs.mkdirSync(OUT_DIR, { recursive: true });

/** Horloge haute résolution, en millisecondes. */
const now = () => Number(process.hrtime.bigint()) / 1e6;

async function timed(fn) {
  const t0 = now();
  const value = await fn();
  return { value, ms: now() - t0 };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Écrit un CSV incrémental (ligne par ligne, pour ne rien perdre si le run s'arrête). */
function csvWriter(name, columns) {
  const file = path.join(OUT_DIR, name);
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  fs.writeFileSync(file, columns.join(',') + '\n');
  return {
    file,
    row(obj) { fs.appendFileSync(file, columns.map((c) => esc(obj[c])).join(',') + '\n'); },
  };
}

/** Lit les arguments --cle=valeur. */
function args(defaults) {
  const out = { ...defaults };
  for (const a of process.argv.slice(2)) {
    const m = a.match(/^--([^=]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
    else if (a.startsWith('--')) out[a.slice(2)] = 'true';
  }
  return out;
}

/** Description de la machine de test : à reporter dans le tableau « environnement expérimental ». */
function environmentInfo(extra = {}) {
  const safe = (cmd) => { try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } };
  return {
    runId: RUN_ID,
    date: new Date().toISOString(),
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} ${os.arch()}`,
    cpuModel: os.cpus()[0]?.model,
    cpuCores: os.cpus().length,
    ramGB: +(os.totalmem() / 1024 ** 3).toFixed(1),
    node: process.version,
    dockerServer: safe('docker version --format "{{.Server.Version}}"'),
    fabricChannel: env.FABRIC.CHANNEL,
    chaincode: env.FABRIC.CHAINCODE,
    ipfsApi: env.IPFS.API_URL,
    ipfsCluster: env.IPFS.CLUSTER_URL,
    ...extra,
  };
}

function saveJson(name, obj) {
  fs.writeFileSync(path.join(OUT_DIR, name), JSON.stringify(obj, null, 2));
}

/** Vérifie que IPFS et Fabric répondent ; arrête le script sinon. */
async function preflight() {
  if (!env.MASTER_KEY) { console.error('MASTER_KEY absent de backend/.env'); process.exit(1); }
  if (!pqSignature.isSupported()) console.warn('⚠️  ML-DSA-87 non disponible dans ce Node.js : les sauvegardes du banc ne seront pas signées.');
  try { await ipfs.version(); } catch (e) { console.error(`IPFS injoignable : ${e.message}`); process.exit(1); }
  try { await fabric.healthCheck(); } catch (e) { console.error(`Fabric injoignable : ${e.message}`); process.exit(1); }
  let peers = null;
  try {
    // /peers répond en NDJSON (une ligne par pair)
    const r = await fetch(`${env.IPFS.CLUSTER_URL}/peers`, { signal: AbortSignal.timeout(5000) });
    if (r.ok) peers = (await r.text()).trim().split('\n').filter(Boolean).length;
  } catch { /* cluster absent */ }
  return { ipfsClusterPeers: peers, ipfsVersion: (await ipfs.version()).Version, pqSignatureSupported: pqSignature.isSupported(), encryptionFormat: 'SBC2 (AES-256-GCM segmenté 1 Mio, HKDF-SHA256)' };
}

/** Taille lisible -> octets : 1KB, 10MB, 1GB. */
function parseSize(s) {
  const m = String(s).trim().match(/^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB)?$/i);
  if (!m) throw new Error(`Taille invalide : ${s}`);
  const mult = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[(m[2] || 'B').toUpperCase()];
  return Math.round(parseFloat(m[1]) * mult);
}

/** Fichier aléatoire (incompressible) écrit dans un dossier temporaire. */
function makeRandomFile(bytes) {
  const file = path.join(os.tmpdir(), `sbc-eval-${crypto.randomUUID()}.bin`);
  const fd = fs.openSync(file, 'w');
  const CHUNK = 4 * 1024 * 1024;
  let left = bytes;
  while (left > 0) { const n = Math.min(CHUNK, left); fs.writeSync(fd, crypto.randomBytes(n)); left -= n; }
  fs.closeSync(fd);
  return file;
}

/**
 * Sauvegarde instrumentée, identique au chemin de production (routes/backups.js, POST /) :
 * flux clair -> SBC2 (AES-256-GCM segmenté, clé fichier HKDF) + SHA-256 en une passe
 * -> IPFS (Cluster si disponible) -> registerBackup -> signature ML-DSA-87 des métadonnées.
 */
async function instrumentedBackup(filePath, { register = true } = {}) {
  const fileName = path.basename(filePath);
  const t0 = now();
  const { stream, getHash, getSize } = createEncryptStream(fs.createReadStream(filePath), env.MASTER_KEY);
  const cid = await ipfs.addFromAsyncIterable(stream, fileName);
  const t1 = now();
  const fileHash = getHash();
  const size = getSize();
  const backupId = crypto.randomUUID();
  let t2 = t1, t3 = t1, pqSigned = null;
  if (register) {
    const entry = await fabric.submitTransaction('registerBackup', backupId, cid, fileName, fileHash, String(size), 'application/octet-stream');
    t2 = now();
    pqSigned = await pqSignature.signBackup(entry);
    t3 = now();
  }
  return {
    backupId, cid, fileHash, size,
    ms_encrypt_hash_ipfs: t1 - t0,       // partie « architecture de référence » (sans registre)
    ms_fabric_register: register ? t2 - t1 : null,
    ms_pq_sign: register ? t3 - t2 : null,
    pq_signed: register ? (pqSigned ? 1 : 0) : null,
    ms_backup_total: t3 - t0,
  };
}

/** Lecture IPFS + déchiffrement SBC2 authentifié en flux + SHA-256 du clair. */
async function catDecryptHash(cid) {
  const source = await ipfs.catStream(cid);
  const dec = createDecryptStream(source, env.MASTER_KEY);
  try {
    for await (const _chunk of dec.stream) { /* consommation du flux */ }
  } catch (err) {
    source.destroy();
    throw err;
  }
  return { hash: dec.getHash(), size: dec.getSize() };
}

/**
 * Restauration instrumentée, identique au chemin de production (GET /:id/download) :
 * getBackup -> vérification de la signature ML-DSA-87 -> entrée d'audit BACKUP_READ
 * -> lecture IPFS et déchiffrement SBC2 en flux -> comparaison du SHA-256 au registre.
 * La transaction verifyIntegrity (route /verify, distincte en production) est mesurée à part.
 */
async function instrumentedRestore(backupId, { cid, expectedHash, viaLedger = true, withVerifyTx = true } = {}) {
  const t0 = now();
  let entry = { backupId, cid, fileHash: expectedHash };
  let t1 = t0, t2 = t0, t3 = t0, auditRecorded = null;
  if (viaLedger) {
    entry = await fabric.evaluateTransaction('getBackup', backupId);
    t1 = now();
    await pqSignature.assertNotTampered(entry);
    t2 = now();
    // Comme en production (GET /:id/download, fail-closed) : sans trace d'audit, rien n'est livré
    try {
      await fabric.submitTransaction('recordAuditEntry', 'BACKUP_READ', backupId, JSON.stringify({ source: 'eval' }));
    } catch (err) {
      err.step = 'audit';
      throw err;
    }
    auditRecorded = 1;
    t3 = now();
  }
  const { hash } = await catDecryptHash(entry.cid);
  const t4 = now();
  const hashMatch = hash === entry.fileHash;
  let valid = hashMatch, t5 = t4;
  if (viaLedger && withVerifyTx) {
    const r = await fabric.submitTransaction('verifyIntegrity', backupId, hash);
    valid = r.valid;
    t5 = now();
  }
  return {
    valid,
    hash_match: hashMatch ? 1 : 0,
    audit_recorded: auditRecorded,
    ms_ledger_read: viaLedger ? t1 - t0 : null,
    ms_pq_verify: viaLedger ? t2 - t1 : null,
    ms_audit_read: viaLedger ? t3 - t2 : null,
    ms_ipfs_decrypt: t4 - t3,
    ms_restore_total: t4 - t0,           // chemin de production (sans verifyIntegrity)
    ms_fabric_verify: viaLedger && withVerifyTx ? t5 - t4 : null,
  };
}

module.exports = {
  env, ipfs, fabric, OUT_DIR, RUN_ID,
  now, timed, sleep, csvWriter, args, environmentInfo, saveJson, preflight,
  parseSize, makeRandomFile, instrumentedBackup, instrumentedRestore, catDecryptHash, pqSignature,
};
