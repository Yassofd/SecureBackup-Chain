'use strict';
/*
 * E1 — Performance et surcoût du registre (hypothèse H3 en partie, objectif iv)
 *
 * Pour chaque taille de fichier et chaque répétition, deux chaînes sont mesurées
 * dans un ordre tiré au hasard :
 *   - "ledger"   : chaîne complète SecureBackup-Chain, identique à la production :
 *                  SBC2 (AES-256-GCM) + SHA-256 -> IPFS -> registerBackup -> signature ML-DSA-87 ;
 *                  restauration getBackup -> vérif. ML-DSA-87 -> audit BACKUP_READ -> IPFS + déchiffrement
 *                  en flux -> comparaison SHA-256 ; puis verifyIntegrity, mesurée à part
 *   - "baseline" : architecture de référence SANS registre ni signature (même chiffrement SBC2,
 *                  même IPFS, hash comparé localement)
 * Un nouveau fichier aléatoire est généré à chaque mesure pour éviter la déduplication IPFS.
 *
 * Usage (depuis backend/, stack démarrée) :
 *   node scripts/eval/e1-performance.js --sizes=1KB,100KB,1MB,10MB,100MB --reps=30 --warmup=3
 * Sortie : eval-results/<run>/e1_performance.csv
 */
const fs = require('fs');
const C = require('./common');

(async () => {
  const a = C.args({ sizes: '1KB,100KB,1MB,10MB,100MB', reps: '30', warmup: '3' });
  const sizes = a.sizes.split(',').map(C.parseSize);
  const reps = +a.reps, warmup = +a.warmup;

  const pf = await C.preflight();
  C.saveJson('e1_environment.json', C.environmentInfo({ ...pf, sizes, reps, warmup }));

  const out = C.csvWriter('e1_performance.csv', [
    'size_bytes', 'rep', 'mode', 'success', 'error',
    'ms_encrypt_hash_ipfs', 'ms_fabric_register', 'ms_pq_sign', 'pq_signed', 'ms_backup_total',
    'ms_ledger_read', 'ms_pq_verify', 'ms_audit_read', 'ms_ipfs_decrypt', 'ms_restore_total',
    'ms_fabric_verify', 'audit_recorded', 'hash_match', 'integrity_valid', 'timestamp',
  ]);

  async function measure(size, rep, mode) {
    const file = C.makeRandomFile(size);
    const row = { size_bytes: size, rep, mode, timestamp: new Date().toISOString() };
    try {
      const ledger = mode === 'ledger';
      const b = await C.instrumentedBackup(file, { register: ledger });
      const r = await C.instrumentedRestore(b.backupId, { cid: b.cid, expectedHash: b.fileHash, viaLedger: ledger });
      Object.assign(row, b, r, { success: 1, integrity_valid: r.valid ? 1 : 0 });
    } catch (e) {
      Object.assign(row, { success: 0, error: e.message.slice(0, 200) });
    } finally {
      fs.rmSync(file, { force: true });
    }
    return row;
  }

  for (const size of sizes) {
    process.stdout.write(`\nTaille ${size} o : échauffement`);
    for (let w = 0; w < warmup; w++) { await measure(size, -1, 'ledger'); await measure(size, -1, 'baseline'); process.stdout.write('.'); }
    process.stdout.write(' mesures');
    for (let rep = 1; rep <= reps; rep++) {
      const order = Math.random() < 0.5 ? ['ledger', 'baseline'] : ['baseline', 'ledger'];
      for (const mode of order) out.row(await measure(size, rep, mode));
      process.stdout.write(rep % 10 === 0 ? String(rep) : '.');
    }
  }
  console.log(`\n\nTerminé : ${out.file}`);
  C.fabric.disconnect();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
