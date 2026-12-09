'use strict';
const crypto = require('crypto');
const fs = require('fs');
const { pipeline } = require('stream/promises');

/*
 * Chiffrement des sauvegardes — format SBC2
 * ─────────────────────────────────────────
 * AEAD en flux segmenté (construction « STREAM », cf. Google Tink
 * AES256_GCM_HKDF_1MB / age) :
 *
 *   en-tête (47 o) : "SBC2" | version(1)=1 | flags(1) | log2(taille segment)(1)
 *                    | réservé(1)=0 | sel(32) | préfixe de nonce(7)
 *   segments       : AES-256-GCM(clair_i) || tag(16)  — 1 Mio de clair par segment
 *
 *   clé fichier = HKDF-SHA256(MASTER_KEY, sel, "SBC2/aes-256-gcm/file-key")
 *   nonce_i     = préfixe(7) || i (uint32 BE) || dernier(1 = 0x01 sinon 0x00)
 *   AAD         = en-tête complet
 *
 * Garanties : confidentialité + intégrité de chaque segment, détection de toute
 * réorganisation, suppression ou troncature (compteur + drapeau « dernier » dans
 * le nonce), en-tête authentifié, clé distincte par fichier (MASTER_KEY ne
 * chiffre jamais directement de données).
 *
 * Rétrocompatibilité : les sauvegardes historiques (IV(16) || AES-256-CBC) sont
 * toujours déchiffrées par decryptAES().
 */

const MAGIC = Buffer.from('SBC2');
const VERSION = 1;
const SEGMENT_LOG2 = 20; // 1 Mio
const SALT_LEN = 32;
const NONCE_PREFIX_LEN = 7;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + 4 + SALT_LEN + NONCE_PREFIX_LEN; // 47
const HKDF_INFO = Buffer.from('SBC2/aes-256-gcm/file-key');

// Bits de l'octet flags (réservés aux évolutions du pipeline)
const FLAG_ZSTD = 0x01; // phase 18 : clair compressé zstd avant chiffrement

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

function masterKeyBuffer(hexKey) {
  const key = Buffer.from(hexKey || '', 'hex');
  if (key.length !== 32) throw new Error('MASTER_KEY doit faire 32 octets (64 caractères hex)');
  return key;
}

function deriveFileKey(masterKey, salt) {
  return Buffer.from(crypto.hkdfSync('sha256', masterKey, salt, HKDF_INFO, 32));
}

function segmentNonce(prefix, index, last) {
  const nonce = Buffer.alloc(12);
  prefix.copy(nonce, 0);
  nonce.writeUInt32BE(index, NONCE_PREFIX_LEN);
  nonce[11] = last ? 1 : 0;
  return nonce;
}

// Crée un chiffreur SBC2 : renvoie l'en-tête et une fonction de scellement par segment.
function createSealer(hexKey, flags = 0) {
  const salt = crypto.randomBytes(SALT_LEN);
  const prefix = crypto.randomBytes(NONCE_PREFIX_LEN);
  const header = Buffer.concat([
    MAGIC,
    Buffer.from([VERSION, flags, SEGMENT_LOG2, 0]),
    salt,
    prefix,
  ]);
  const fileKey = deriveFileKey(masterKeyBuffer(hexKey), salt);
  let index = 0;

  function seal(plain, last) {
    if (index > 0xffffffff) throw new Error('Fichier trop volumineux pour le format SBC2');
    const cipher = crypto.createCipheriv('aes-256-gcm', fileKey, segmentNonce(prefix, index, last));
    cipher.setAAD(header);
    const out = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    index += 1;
    return out;
  }

  return { header, seal, segmentSize: 1 << SEGMENT_LOG2 };
}

function isSbc2(buffer) {
  return buffer.length >= HEADER_LEN + TAG_LEN
    && buffer.subarray(0, MAGIC.length).equals(MAGIC)
    && buffer[MAGIC.length] === VERSION;
}

// ── Chiffrement ──────────────────────────────────────────────────────────────

function encryptAES(buffer, hexKey) {
  const { header, seal, segmentSize } = createSealer(hexKey);
  const parts = [header];
  let offset = 0;
  do {
    const end = Math.min(offset + segmentSize, buffer.length);
    parts.push(seal(buffer.subarray(offset, end), end >= buffer.length));
    offset = end;
  } while (offset < buffer.length);
  return Buffer.concat(parts);
}

// Génère un flux chiffré SBC2 en streaming pur depuis un async iterable.
// Calcule simultanément le hash SHA-256 du clair et le nombre d'octets.
// Mémoire bornée à ~2 segments (2 Mio), quelle que soit la taille du fichier.
//
// Usage :
//   const { stream, getHash, getSize } = createEncryptStream(fileStream, MASTER_KEY);
//   const cid = await ipfs.addFromAsyncIterable(stream, filename);
//   const hash = getHash();   // disponible APRÈS que stream soit entièrement consommé
//   const size = getSize();
function createEncryptStream(inputAsyncIterable, hexKey) {
  const { header, seal, segmentSize } = createSealer(hexKey);
  const hasher = crypto.createHash('sha256');
  let size = 0;

  async function* gen() {
    yield header;
    let pending = [];
    let pendingLen = 0;
    for await (const raw of inputAsyncIterable) {
      const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      hasher.update(chunk);
      size += chunk.length;
      pending.push(chunk);
      pendingLen += chunk.length;
      // On ne scelle un segment que si des octets le suivent (il n'est donc pas le dernier)
      while (pendingLen > segmentSize) {
        const all = Buffer.concat(pending);
        yield seal(all.subarray(0, segmentSize), false);
        pending = [all.subarray(segmentSize)];
        pendingLen = pending[0].length;
      }
    }
    yield seal(Buffer.concat(pending), true);
  }

  return {
    stream:  gen(),
    getHash: () => hasher.digest('hex'),
    getSize: () => size,
  };
}

async function encryptFileToFile(inputPath, outputPath, hexKey) {
  const { stream } = createEncryptStream(fs.createReadStream(inputPath), hexKey);
  await pipeline(stream, fs.createWriteStream(outputPath));
}

// ── Déchiffrement ────────────────────────────────────────────────────────────

function decryptSbc2(buffer, hexKey) {
  const header = buffer.subarray(0, HEADER_LEN);
  const segLog2 = header[MAGIC.length + 2];
  if (segLog2 < 12 || segLog2 > 26) throw new Error('En-tête SBC2 invalide');
  const segmentSize = 1 << segLog2;
  const salt = header.subarray(MAGIC.length + 4, MAGIC.length + 4 + SALT_LEN);
  const prefix = header.subarray(MAGIC.length + 4 + SALT_LEN);
  const fileKey = deriveFileKey(masterKeyBuffer(hexKey), salt);

  const parts = [];
  let offset = HEADER_LEN;
  let index = 0;
  while (offset < buffer.length) {
    const end = Math.min(offset + segmentSize + TAG_LEN, buffer.length);
    const last = end === buffer.length;
    const segment = buffer.subarray(offset, end);
    if (segment.length < TAG_LEN) throw new Error('Données chiffrées tronquées');
    const decipher = crypto.createDecipheriv('aes-256-gcm', fileKey, segmentNonce(prefix, index, last));
    decipher.setAAD(header);
    decipher.setAuthTag(segment.subarray(segment.length - TAG_LEN));
    parts.push(decipher.update(segment.subarray(0, segment.length - TAG_LEN)), decipher.final());
    offset = end;
    index += 1;
  }
  if (index === 0) throw new Error('Données chiffrées tronquées');
  return { plain: Buffer.concat(parts), flags: header[MAGIC.length + 1] };
}

function decryptLegacyCbc(buffer, hexKey) {
  const key = masterKeyBuffer(hexKey);
  const iv = buffer.subarray(0, 16);
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  return Buffer.concat([decipher.update(buffer.subarray(16)), decipher.final()]);
}

// Déchiffre une sauvegarde (SBC2 ou format historique CBC).
// Lève une erreur si les données ont été altérées ou si la clé est mauvaise.
function decryptAES(buffer, hexKey) {
  if (isSbc2(buffer)) {
    // Pas de repli sur CBC : un échec d'authentification GCM signifie une
    // altération ou une mauvaise clé, et le CBC « réussirait » 1 fois sur 256
    // (padding valide par hasard) en renvoyant des données corrompues.
    const result = decryptSbc2(buffer, hexKey);
    if (result.flags & FLAG_ZSTD) throw new Error('Sauvegarde compressée zstd : décompression non disponible dans cette version');
    return result.plain;
  }
  return decryptLegacyCbc(buffer, hexKey);
}

// Déchiffre en flux une sauvegarde (SBC2 ou CBC historique) depuis un async
// iterable de chiffré. Mémoire bornée à ~2 segments quelle que soit la taille.
// Chaque segment SBC2 est authentifié avant d'être rendu : une altération ou une
// troncature lève une erreur au segment concerné (le flux s'interrompt).
// getHash() / getSize() (SHA-256 et taille du clair) sont disponibles une fois
// le flux entièrement consommé.
function createDecryptStream(inputAsyncIterable, hexKey) {
  const hasher = crypto.createHash('sha256');
  let size = 0;
  const emit = (plain) => { hasher.update(plain); size += plain.length; return plain; };

  async function* gen() {
    const iterator = inputAsyncIterable[Symbol.asyncIterator]();
    // Morceaux reçus non encore assemblés : on ne recolle qu'une fois par segment
    // (pas à chaque morceau), sinon le coût de copie croît avec la taille du segment.
    let parts = [];
    let pendingLen = 0;
    let done = false;
    const pull = async () => {
      const { value, done: d } = await iterator.next();
      if (d) { done = true; return; }
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      parts.push(chunk);
      pendingLen += chunk.length;
    };
    const flatten = () => {
      const all = parts.length === 1 ? parts[0] : Buffer.concat(parts, pendingLen);
      parts = [all];
      return all;
    };
    const consume = (n) => {
      const all = flatten();
      const rest = all.subarray(n);
      parts = rest.length ? [rest] : [];
      pendingLen = rest.length;
    };

    // Assez d'octets pour reconnaître le format
    while (!done && pendingLen < HEADER_LEN + TAG_LEN) await pull();
    let buf = flatten();

    if (!isSbc2(buf)) {
      // Format historique IV(16) || AES-256-CBC
      if (buf.length < 16) throw new Error('Données chiffrées tronquées');
      const decipher = crypto.createDecipheriv('aes-256-cbc', masterKeyBuffer(hexKey), buf.subarray(0, 16));
      let rest = buf.subarray(16);
      for (;;) {
        if (rest.length) { const out = decipher.update(rest); if (out.length) yield emit(out); }
        if (done) break;
        parts = []; pendingLen = 0;
        await pull();
        rest = parts.length ? parts[0] : Buffer.alloc(0);
      }
      const tail = decipher.final();
      if (tail.length) yield emit(tail);
      return;
    }

    const header = Buffer.from(buf.subarray(0, HEADER_LEN));
    const segLog2 = header[MAGIC.length + 2];
    if (segLog2 < 12 || segLog2 > 26) throw new Error('En-tête SBC2 invalide');
    if (header[MAGIC.length + 1] & FLAG_ZSTD) throw new Error('Sauvegarde compressée zstd : décompression non disponible dans cette version');
    const segLen = (1 << segLog2) + TAG_LEN;
    const salt = header.subarray(MAGIC.length + 4, MAGIC.length + 4 + SALT_LEN);
    const prefix = header.subarray(MAGIC.length + 4 + SALT_LEN);
    const fileKey = deriveFileKey(masterKeyBuffer(hexKey), salt);
    consume(HEADER_LEN);
    let index = 0;

    const open = (segment, last) => {
      if (segment.length < TAG_LEN) throw new Error('Données chiffrées tronquées');
      const decipher = crypto.createDecipheriv('aes-256-gcm', fileKey, segmentNonce(prefix, index, last));
      decipher.setAAD(header);
      decipher.setAuthTag(segment.subarray(segment.length - TAG_LEN));
      const plain = Buffer.concat([decipher.update(segment.subarray(0, segment.length - TAG_LEN)), decipher.final()]);
      index += 1;
      return plain;
    };

    for (;;) {
      // Un segment n'est « non dernier » que si des octets le suivent
      while (!done && pendingLen <= segLen) await pull();
      if (pendingLen > segLen) {
        const all = flatten();
        const plain = open(all.subarray(0, segLen), false);
        consume(segLen);
        yield emit(plain);
        continue;
      }
      // Fin du flux : le reste est le dernier segment
      yield emit(open(flatten(), true));
      return;
    }
  }

  return {
    stream:  gen(),
    getHash: () => hasher.digest('hex'),
    getSize: () => size,
  };
}

// Indique le format d'une sauvegarde chiffrée (pour l'UI / l'audit).
function detectFormat(buffer) {
  return isSbc2(buffer) ? 'SBC2 (AES-256-GCM segmenté, HKDF-SHA256)' : 'legacy (AES-256-CBC)';
}

module.exports = {
  sha256, sha256File, encryptAES, encryptFileToFile, decryptAES, createEncryptStream, createDecryptStream, detectFormat,
};
