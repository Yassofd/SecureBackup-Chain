'use strict';
const crypto = require('crypto');
const db = require('./db');
const { encrypt, decrypt } = require('./credentials');
const logger = require('../utils/logger');

/*
 * Signatures post-quantiques des sauvegardes — ML-DSA-87 (NIST FIPS 204)
 * ──────────────────────────────────────────────────────────────────────
 * Chaque sauvegarde inscrite dans le ledger reçoit une signature ML-DSA-87 de
 * ses métadonnées immuables (identifiant, CID, SHA-256, taille, nom, MSP,
 * horodatage et txId Fabric). Les signatures ECDSA P-256 de Fabric seront
 * cassables par un ordinateur quantique (Shor) ; ML-DSA-87 (niveau 5 NIST)
 * garantit l'authenticité des sauvegardes sur le long terme.
 *
 * Le contenu, lui, est déjà résistant : AES-256-GCM + SHA-256 (cf. crypto.js).
 * La clé privée est stockée chiffrée par MASTER_KEY en attendant le HSM (phase 23).
 */

const ALGORITHM = 'ML-DSA-87';
const NODE_KEY_TYPE = 'ml-dsa-87';
const MESSAGE_VERSION = 'SBC-PQSIG-v1';

let activeKeyPromise = null;
const publicKeyCache = new Map(); // keyId → KeyObject

function isSupported() {
  try {
    crypto.generateKeyPairSync(NODE_KEY_TYPE);
    return true;
  } catch (_) {
    return false;
  }
}

function keyIdOf(spkiDer) {
  return crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
}

// Message canonique signé : uniquement les champs immuables de l'entrée du ledger
function canonicalMessage(entry) {
  return Buffer.from(JSON.stringify([
    MESSAGE_VERSION,
    String(entry.backupId),
    String(entry.cid),
    String(entry.fileHash),
    String(entry.fileSize),
    String(entry.fileName),
    String(entry.ownerMSP ?? ''),
    String(entry.timestamp ?? ''),
    String(entry.txId ?? ''),
  ]), 'utf8');
}

async function loadOrCreateActiveKey() {
  const row = await db.pqSigningKey.findFirst({
    where: { active: true, algorithm: ALGORITHM },
    orderBy: { createdAt: 'desc' },
  });
  if (row) {
    const privateKey = crypto.createPrivateKey({
      key: Buffer.from(decrypt(row.privateKeyEnc), 'base64'), format: 'der', type: 'pkcs8',
    });
    return { id: row.id, privateKey };
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync(NODE_KEY_TYPE);
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' });
  const id = keyIdOf(spki);
  await db.pqSigningKey.create({
    data: {
      id,
      algorithm: ALGORITHM,
      publicKey: spki.toString('base64'),
      privateKeyEnc: encrypt(pkcs8.toString('base64')),
    },
  });
  logger.info(`[pq-signature] Nouvelle clé ${ALGORITHM} générée (id ${id})`);
  return { id, privateKey };
}

function getActiveKey() {
  if (!activeKeyPromise) {
    activeKeyPromise = loadOrCreateActiveKey().catch((err) => {
      activeKeyPromise = null; // nouvel essai au prochain appel
      throw err;
    });
  }
  return activeKeyPromise;
}

async function getPublicKey(keyId) {
  if (publicKeyCache.has(keyId)) return publicKeyCache.get(keyId);
  const row = await db.pqSigningKey.findUnique({ where: { id: keyId } });
  if (!row) return null;
  const key = crypto.createPublicKey({ key: Buffer.from(row.publicKey, 'base64'), format: 'der', type: 'spki' });
  publicKeyCache.set(keyId, key);
  return key;
}

// Signe une entrée du ledger. Ne fait jamais échouer la sauvegarde : une erreur
// est journalisée et la sauvegarde apparaît « non signée » (rattrapée au démarrage).
async function signBackup(entry) {
  try {
    const key = await getActiveKey();
    const signature = crypto.sign(null, canonicalMessage(entry), key.privateKey);
    await db.backupPqSignature.upsert({
      where: { backupId: entry.backupId },
      create: { backupId: entry.backupId, keyId: key.id, algorithm: ALGORITHM, signature: signature.toString('base64') },
      update: {},
    });
    logger.info('[audit] Sauvegarde signée (post-quantique)', { backupId: entry.backupId, algorithm: ALGORITHM, keyId: key.id });
    return true;
  } catch (err) {
    logger.error(`[pq-signature] Échec de signature de ${entry?.backupId} : ${err.message}`);
    return false;
  }
}

// Vérifie la signature d'une entrée du ledger.
// status : 'valid' | 'invalid' | 'unsigned'
async function verifyBackup(entry) {
  const row = await db.backupPqSignature.findUnique({ where: { backupId: entry.backupId } });
  if (!row) return { status: 'unsigned', algorithm: ALGORITHM };
  const base = { algorithm: row.algorithm, keyId: row.keyId, signedAt: row.signedAt };
  try {
    const publicKey = await getPublicKey(row.keyId);
    if (!publicKey) return { ...base, status: 'invalid', reason: 'Clé de signature inconnue' };
    const ok = crypto.verify(null, canonicalMessage(entry), publicKey, Buffer.from(row.signature, 'base64'));
    return ok ? { ...base, status: 'valid' } : { ...base, status: 'invalid', reason: 'Signature ne correspondant pas aux métadonnées du ledger' };
  } catch (err) {
    return { ...base, status: 'invalid', reason: err.message };
  }
}

// Vérifie et lève une erreur 422 si la signature existe mais est invalide.
// Les sauvegardes non signées (antérieures à l'étape 17b) restent accessibles.
async function assertNotTampered(entry) {
  const result = await verifyBackup(entry);
  if (result.status === 'invalid') {
    logger.error('[audit] Signature post-quantique invalide', { backupId: entry.backupId, reason: result.reason });
    const err = new Error('Intégrité compromise : signature post-quantique invalide');
    err.status = 422;
    throw err;
  }
  return result;
}

async function getPublicKeys() {
  const rows = await db.pqSigningKey.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map((r) => ({
    keyId: r.id,
    algorithm: r.algorithm,
    active: r.active,
    createdAt: r.createdAt,
    publicKeyPem: `-----BEGIN PUBLIC KEY-----\n${r.publicKey.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----\n`,
  }));
}

// Rattrapage : signe les sauvegardes du ledger qui n'ont pas encore de signature
// (créées avant l'étape 17b ou dont la signature a échoué).
async function backfill(listEntries) {
  if (!isSupported()) {
    logger.warn(`[pq-signature] ${ALGORITHM} indisponible dans ce runtime Node.js — signatures désactivées`);
    return 0;
  }
  const entries = await listEntries();
  const signed = new Set((await db.backupPqSignature.findMany({ select: { backupId: true } })).map((r) => r.backupId));
  let count = 0;
  for (const entry of entries) {
    if (signed.has(entry.backupId)) continue;
    if (await signBackup(entry)) count += 1;
  }
  if (count) logger.info(`[pq-signature] Rattrapage : ${count} sauvegarde(s) signée(s)`);
  return count;
}

module.exports = {
  ALGORITHM, isSupported, canonicalMessage, signBackup, verifyBackup, assertNotTampered, getPublicKeys, backfill,
};
