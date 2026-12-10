'use strict';
/*
 * E2 — Détection des altérations (hypothèse H1)
 *
 * Pour chaque échantillon, un fichier est sauvegardé normalement (SBC2 -> IPFS ->
 * registerBackup -> signature ML-DSA-87), puis on applique des altérations.
 *
 * A. Altérations du fichier restauré, vérifiées par le chaincode verifyIntegrity
 *    (comparaison de l'empreinte SHA-256 à la référence du registre) :
 *      control       aucune modification (doit être accepté -> faux positifs)
 *      bitflip       un bit inversé à une position aléatoire
 *      byte_replace  un octet remplacé
 *      truncate      dernier octet supprimé
 *      append        un octet ajouté à la fin
 *      ransomware    fichier entier chiffré avec une clé inconnue
 *      substitution  fichier remplacé par un autre de même taille
 *
 * B. Altérations du contenu STOCKÉ (chiffré SBC2 lu dans IPFS), suivies d'une
 *    restauration (déchiffrement authentifié puis comparaison SHA-256) :
 *      cipher_control        chiffré non modifié (doit être restauré sans erreur)
 *      cipher_bitflip        un bit inversé dans un segment
 *      cipher_header         un bit inversé dans l'en-tête (sel / préfixe de nonce)
 *      cipher_truncate_tail  32 derniers octets supprimés
 *      cipher_drop_segment   segment n°1 supprimé          (fichiers d'au moins 3 segments)
 *      cipher_swap_segments  segments n°0 et n°1 permutés   (fichiers d'au moins 3 segments)
 *    Couche de détection : 'aead_auth' (échec GCM / format) ou 'ledger_hash'.
 *    Le CID du contenu altéré est aussi recalculé (sans épinglage).
 *
 * Taille par défaut 2,5 Mio = 3 segments SBC2 de 1 Mio, pour couvrir B en entier.
 * Usage : node scripts/eval/e2-integrity.js --n=50 --size=2.5MB
 * Sortie : eval-results/<run>/e2_integrity.csv
 */
const crypto = require('crypto');
const fs = require('fs');
const C = require('./common');
const { sha256, decryptAES } = require('../../src/services/crypto');

const HEADER_LEN = 47;            // format SBC2
const SEG_LEN = (1 << 20) + 16;   // 1 Mio de clair + tag GCM

const FILE_ATTACKS = {
  control: (b) => Buffer.from(b),
  bitflip: (b) => { const c = Buffer.from(b); const i = crypto.randomInt(c.length); c[i] ^= 1 << crypto.randomInt(8); return c; },
  byte_replace: (b) => { const c = Buffer.from(b); const i = crypto.randomInt(c.length); c[i] = (c[i] + 1 + crypto.randomInt(255)) % 256; return c; },
  truncate: (b) => b.subarray(0, b.length - 1),
  append: (b) => Buffer.concat([b, crypto.randomBytes(1)]),
  ransomware: (b) => { const k = crypto.randomBytes(32), iv = crypto.randomBytes(16); const ci = crypto.createCipheriv('aes-256-cbc', k, iv); return Buffer.concat([iv, ci.update(b), ci.final()]); },
  substitution: (b) => crypto.randomBytes(b.length),
};

const nSegments = (enc) => Math.ceil((enc.length - HEADER_LEN) / SEG_LEN);
const segment = (enc, i) => enc.subarray(HEADER_LEN + i * SEG_LEN, Math.min(HEADER_LEN + (i + 1) * SEG_LEN, enc.length));

const CIPHER_ATTACKS = {
  cipher_control: (e) => Buffer.from(e),
  cipher_bitflip: (e) => { const c = Buffer.from(e); const i = HEADER_LEN + crypto.randomInt(c.length - HEADER_LEN); c[i] ^= 1 << crypto.randomInt(8); return c; },
  cipher_header: (e) => { const c = Buffer.from(e); const i = 8 + crypto.randomInt(HEADER_LEN - 8); c[i] ^= 1 << crypto.randomInt(8); return c; },
  cipher_truncate_tail: (e) => e.subarray(0, e.length - 32),
  cipher_drop_segment: (e) => (nSegments(e) < 3 ? null
    : Buffer.concat([e.subarray(0, HEADER_LEN), segment(e, 0), ...Array.from({ length: nSegments(e) - 2 }, (_, k) => segment(e, k + 2))])),
  cipher_swap_segments: (e) => (nSegments(e) < 3 ? null
    : Buffer.concat([e.subarray(0, HEADER_LEN), segment(e, 1), segment(e, 0), ...Array.from({ length: nSegments(e) - 2 }, (_, k) => segment(e, k + 2))])),
};

(async () => {
  const a = C.args({ n: '50', size: '2.5MB' });
  const n = +a.n, size = C.parseSize(a.size);
  const pf = await C.preflight();
  C.saveJson('e2_environment.json', C.environmentInfo({ ...pf, n, size }));

  const out = C.csvWriter('e2_integrity.csv', [
    'sample', 'family', 'attack', 'expected_altered', 'detected', 'detection_layer', 'ledger_valid',
    'cid_changed', 'ms_verify', 'skipped', 'error', 'timestamp',
  ]);

  for (let s = 1; s <= n; s++) {
    const file = C.makeRandomFile(size);
    const original = fs.readFileSync(file);
    let b;
    try { b = await C.instrumentedBackup(file); } catch (e) { console.error(`backup ${s} : ${e.message}`); fs.rmSync(file); continue; }
    fs.rmSync(file, { force: true });

    // A. Fichier restauré altéré -> verifyIntegrity
    for (const attack of Object.keys(FILE_ATTACKS).sort(() => Math.random() - 0.5)) {
      const row = { sample: s, family: 'file', attack, expected_altered: attack === 'control' ? 0 : 1, timestamp: new Date().toISOString() };
      try {
        const altered = FILE_ATTACKS[attack](original);
        const { value, ms } = await C.timed(() => C.fabric.submitTransaction('verifyIntegrity', b.backupId, sha256(altered)));
        Object.assign(row, { ledger_valid: value.valid ? 1 : 0, detected: value.valid ? 0 : 1, detection_layer: value.valid ? '' : 'ledger_hash', ms_verify: ms });
      } catch (e) { row.error = e.message.slice(0, 200); }
      out.row(row);
    }

    // B. Chiffré stocké altéré -> déchiffrement authentifié puis empreinte
    let enc;
    try { enc = Buffer.from(await C.ipfs.cat(b.cid)); } catch (e) { console.error(`cat ${s} : ${e.message}`); continue; }
    for (const attack of Object.keys(CIPHER_ATTACKS).sort(() => Math.random() - 0.5)) {
      const row = { sample: s, family: 'stored_ciphertext', attack, expected_altered: attack === 'cipher_control' ? 0 : 1, timestamp: new Date().toISOString() };
      try {
        const tampered = CIPHER_ATTACKS[attack](enc);
        if (!tampered) { out.row({ ...row, skipped: 1 }); continue; }
        if (attack !== 'cipher_control') {
          const newCid = await C.ipfs.add(tampered, 'tampered.bin'); // CID du contenu altéré (non épinglé)
          row.cid_changed = newCid !== b.cid ? 1 : 0;
        }
        let plain = null;
        try { plain = decryptAES(tampered, C.env.MASTER_KEY); } catch { row.detected = 1; row.detection_layer = 'aead_auth'; }
        if (plain) {
          const { value, ms } = await C.timed(() => C.fabric.submitTransaction('verifyIntegrity', b.backupId, sha256(plain)));
          Object.assign(row, { ledger_valid: value.valid ? 1 : 0, detected: value.valid ? 0 : 1, detection_layer: value.valid ? '' : 'ledger_hash', ms_verify: ms });
        }
      } catch (e) { row.error = e.message.slice(0, 200); }
      out.row(row);
    }
    process.stdout.write(s % 10 === 0 ? String(s) : '.');
  }
  console.log(`\nTerminé : ${out.file}`);
  C.fabric.disconnect();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
