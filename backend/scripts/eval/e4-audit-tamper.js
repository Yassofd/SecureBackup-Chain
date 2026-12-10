'use strict';
/*
 * E4 — Inaltérabilité de la piste d'audit (hypothèse H2)
 *
 * T1  Réécriture via l'API du chaincode : registerBackup avec un backupId existant
 *     (doit être refusé : « existe déjà »).
 * T2  Ajout d'une entrée via recordAuditEntry : l'entrée d'origine doit rester identique
 *     (les clés audit_<ts>_<txId> sont uniques ; aucune fonction de modification/suppression).
 * T3  Altération directe du world state d'UNE organisation (CouchDB d'org1) par un
 *     administrateur malveillant : on modifie l'entrée d'audit dans couchdb0, puis on
 *     interroge chaque pair séparément. Attendu : le pair d'org1 renvoie la version
 *     falsifiée, les pairs des autres organisations la version d'origine -> divergence
 *     détectable par comparaison inter-organisations. L'entrée est restaurée à la fin.
 * T4  Falsification des MÉTADONNÉES d'une sauvegarde (CID et empreinte) dans le CouchDB
 *     d'Org1, puis lecture sur chaque pair et vérification de la signature ML-DSA-87
 *     (pq-signature.verifyBackup). Attendu : signature 'invalid' pour la version lue sur
 *     le pair d'Org1, 'valid' sur les autres. Le pair d'Org1 est redémarré après la
 *     falsification (sinon il sert son cache d'état), puis la valeur est restaurée et le
 *     pair redémarré à nouveau ; T4_after_restore vérifie le retour à l'original.
 *
 * Usage : node scripts/eval/e4-audit-tamper.js --n=10 \
 *   --couch=http://admin:adminpw@couchdb0:5984 --db=backupchannel_backup-cc
 * Sortie : e4_audit.csv
 */
const crypto = require('crypto');
const fs = require('fs');
const Docker = require('dockerode');
const C = require('./common');

(async () => {
  const a = C.args({ n: '10', couch: 'http://admin:adminpw@couchdb0:5984', db: 'backupchannel_backup-cc', peer: 'peer0.org1.example.com' });
  const docker = new Docker({ socketPath: process.env.DOCKER_SOCKET || '/var/run/docker.sock' });
  const n = +a.n;
  const pf = await C.preflight();

  let contract = await C.fabric.getContract();
  const network = contract.network;
  let endorsers = network.getChannel().getEndorsers();
  const peerNames = endorsers.map((p) => p.name);
  console.log(`Pairs interrogeables : ${peerNames.join(', ')}`);
  if (endorsers.length < 2) console.warn('⚠️  Un seul pair : T3 ne pourra pas montrer de divergence inter-organisations.');
  C.saveJson('e4_environment.json', C.environmentInfo({ ...pf, n, peers: peerNames, couch: a.couch.replace(/\/\/.*@/, '//***@'), db: a.db }));

  const out = C.csvWriter('e4_audit.csv', ['sample', 'test', 'peer', 'expected', 'observed', 'pass', 'detail', 'timestamp']);
  const row = (o) => out.row({ timestamp: new Date().toISOString(), ...o });

  // URL CouchDB sans identifiants + en-tête Basic (fetch refuse les identifiants dans l'URL)
  const cu = new URL(a.couch);
  const couchBase = `${cu.protocol}//${cu.host}`;
  const auth = 'Basic ' + Buffer.from(`${decodeURIComponent(cu.username)}:${decodeURIComponent(cu.password)}`).toString('base64');
  const couch = (p, opt = {}) => fetch(`${couchBase}/${p}`, { ...opt, headers: { Authorization: auth, 'Content-Type': 'application/json', ...(opt.headers || {}) } });

  const dbs = await (await couch('_all_dbs')).json().catch(() => []);
  if (!Array.isArray(dbs) || !dbs.includes(a.db)) {
    console.warn(`⚠️  Base ${a.db} absente de CouchDB. Bases trouvées : ${JSON.stringify(dbs)}. T3 sera ignoré ; relancez avec --db=<nom>.`);
  }

  // Transaction.evaluate() ignore setEndorsingPeers : la proposition est envoyée
  // directement au pair visé (sinon le gestionnaire de requêtes en choisit un au hasard).
  async function queryPeer(peer, fn, ...args) {
    const query = contract.network.getChannel().newQuery(contract.chaincodeId);
    const { identityContext } = contract.createTransaction(fn);
    query.build(identityContext, { fcn: fn, args });
    query.sign(identityContext);
    const res = await query.send({ targets: [peer] });
    if (res.errors?.length) throw res.errors[0];
    const [reply] = res.responses;
    if (reply.connection.name !== peer.name) throw new Error(`réponse de ${reply.connection.name} au lieu de ${peer.name}`);
    if (reply.response.status !== 200) throw new Error(reply.response.message);
    return JSON.parse(reply.response.payload.toString());
  }

  const historyOn = (peer, target) => queryPeer(peer, 'getAuditHistory', JSON.stringify({ target }));

  async function refresh() {
    C.fabric.disconnect();
    contract = await C.fabric.getContract();
    endorsers = contract.network.getChannel().getEndorsers();
  }

  /** Redémarre le pair falsifié (vide son cache d'état) et attend qu'il réponde de nouveau. */
  async function restartPeer(backupId) {
    await docker.getContainer(a.peer).restart({ t: 10 });
    const t0 = C.now();
    let lastError = '';
    while (C.now() - t0 < 120000) {
      await C.sleep(2000);
      try {
        await refresh();
        const peer = endorsers.find((p) => p.name === a.peer);
        await queryPeer(peer, 'getBackup', backupId);
        return;
      } catch (err) { lastError = err.message.slice(0, 120); }
    }
    throw new Error(`${a.peer} injoignable après redémarrage : ${lastError}`);
  }

  async function readAll(sample, test, b, expected) {
    for (const peer of endorsers) {
      let observed = 'error', detail = '';
      try {
        const entry = await queryPeer(peer, 'getBackup', b.backupId);
        const tampered = entry.fileHash !== b.fileHash;
        const v = await C.pqSignature.verifyBackup(entry);
        observed = `${tampered ? 'tampered' : 'original'}_sig_${v.status}`;
      } catch (err) { detail = err.message.slice(0, 120); }
      row({ sample, test, peer: peer.name, expected, observed, pass: '', detail });
    }
  }

  for (let s = 1; s <= n; s++) {
    const f = C.makeRandomFile(4096);
    const b = await C.instrumentedBackup(f);
    fs.rmSync(f, { force: true });
    const hist0 = await C.fabric.evaluateTransaction('getAuditHistory', JSON.stringify({ target: b.backupId }));
    const original = hist0.find((e) => e.action === 'BACKUP_REGISTERED');
    const auditKey = `audit_${original.timestamp}_${original.txId}`;

    // T1 — réécriture d'une sauvegarde existante
    try {
      await C.fabric.submitTransaction('registerBackup', b.backupId, 'bafyFAKE', 'evil.bin', crypto.randomBytes(32).toString('hex'), '1', 'x');
      row({ sample: s, test: 'T1_overwrite_backup', expected: 'rejected', observed: 'accepted', pass: 0 });
    } catch (e) {
      const after = await C.fabric.evaluateTransaction('getBackup', b.backupId);
      const intact = after.cid === b.cid && after.fileHash === b.fileHash;
      row({ sample: s, test: 'T1_overwrite_backup', expected: 'rejected', observed: 'rejected', pass: intact ? 1 : 0, detail: e.message.slice(0, 120) });
    }

    // T2 — ajout d'entrée : l'original ne bouge pas
    await C.fabric.submitTransaction('recordAuditEntry', 'BACKUP_REGISTERED', b.backupId, JSON.stringify({ forged: true }));
    const hist1 = await C.fabric.evaluateTransaction('getAuditHistory', JSON.stringify({ target: b.backupId }));
    const stillThere = hist1.find((e) => e.txId === original.txId);
    const unchanged = stillThere && JSON.stringify(stillThere) === JSON.stringify(original);
    row({ sample: s, test: 'T2_append_cannot_modify', expected: 'original_unchanged', observed: unchanged ? 'original_unchanged' : 'original_modified', pass: unchanged ? 1 : 0, detail: `entries ${hist0.length}->${hist1.length}` });

    // Le refus attendu en T1 fait reconnecter fabric.js : reprendre la connexion active
    contract = await C.fabric.getContract();
    endorsers = contract.network.getChannel().getEndorsers();

    // T3 — falsification du world state d'org1
    if (Array.isArray(dbs) && dbs.includes(a.db)) {
      const docPath = `${a.db}/${encodeURIComponent(auditKey)}`;
      const doc = await (await couch(docPath)).json();
      if (doc.error) { row({ sample: s, test: 'T3_worldstate_tamper', expected: 'divergence', observed: 'doc_not_found', pass: 0, detail: auditKey }); continue; }
      const backupDoc = JSON.parse(JSON.stringify(doc));
      doc.action = 'TAMPERED_BY_ORG1_ADMIN';
      doc.details = { note: 'falsification directe CouchDB' };
      const put = await couch(docPath, { method: 'PUT', body: JSON.stringify(doc) });
      const putRes = await put.json();
      try {
        for (const peer of endorsers) {
          let observed = 'error', detail = '';
          try {
            const h = await historyOn(peer, b.backupId);
            const e = h.find((x) => x.txId === original.txId);
            observed = !e ? 'missing' : e.action === original.action ? 'original' : 'tampered';
          } catch (err) { detail = err.message.slice(0, 120); }
          row({ sample: s, test: 'T3_worldstate_tamper', peer: peer.name, expected: 'one_peer_tampered_others_original', observed, pass: '', detail });
        }
      } finally {
        // Remise en état de l'entrée falsifiée
        backupDoc._rev = putRes.rev;
        await couch(docPath, { method: 'PUT', body: JSON.stringify(backupDoc) });
      }
    }

    // T4 — falsification des métadonnées d'une sauvegarde + signature post-quantique
    if (Array.isArray(dbs) && dbs.includes(a.db)) {
      const docPath = `${a.db}/${encodeURIComponent(b.backupId)}`;
      const doc = await (await couch(docPath)).json();
      if (doc.error) { row({ sample: s, test: 'T4_metadata_tamper_pqsig', expected: 'invalid_on_tampered_peer', observed: 'doc_not_found', pass: 0 }); }
      else {
        const backupDoc = JSON.parse(JSON.stringify(doc));
        doc.cid = 'bafyTAMPERED' + crypto.randomBytes(8).toString('hex');
        doc.fileHash = crypto.randomBytes(32).toString('hex');
        const putRes = await (await couch(docPath, { method: 'PUT', body: JSON.stringify(doc) })).json();
        try {
          await restartPeer(b.backupId);
          await readAll(s, 'T4_metadata_tamper_pqsig', b, 'tampered_sig_invalid | original_sig_valid');
        } finally {
          backupDoc._rev = putRes.rev;
          await couch(docPath, { method: 'PUT', body: JSON.stringify(backupDoc) });
          await restartPeer(b.backupId);
        }
        await readAll(s, 'T4_after_restore', b, 'original_sig_valid');
      }
    }
    process.stdout.write('.');
  }
  console.log(`\nTerminé : ${out.file}`);
  C.fabric.disconnect();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
