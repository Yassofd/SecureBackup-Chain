'use strict';
/*
 * E3 — Disponibilité sous panne (hypothèse H3)
 *
 * Injecte des pannes en arrêtant des conteneurs (dockerode, via /var/run/docker.sock),
 * puis mesure le taux de réussite et la durée des restaurations et des sauvegardes.
 *
 * Scénarios (chaque scénario redémarre les conteneurs arrêtés avant de passer au suivant) :
 *   S0_nominal          aucune panne (référence)
 *   S1_ipfs_node        arrêt du nœud IPFS principal + son pair Cluster (ipfs0, cluster0)
 *   S2F_orderer_follower arrêt d'un orderer Raft suiveur sur 3
 *   S2L_orderer_leader  arrêt de l'orderer Raft leader (élection nécessaire)
 *   S3_orderer_2of3     arrêt du leader et d'un suiveur (perte de quorum : les écritures doivent échouer)
 *   S4_peer_org1        arrêt du pair d'org1
 *
 * Le leader Raft est relevé dans les journaux des orderers et journalisé avant chaque arrêt.
 * Après chaque injection puis après chaque redémarrage, une écriture est tentée en boucle :
 * le délai jusqu'à la première écriture réussie est consigné dans e3_events.csv (delay_ms),
 * à compter du dernier arrêt (ou du dernier redémarrage). Il inclut le temps de bloc.
 * La restauration suit la production (fail-closed) : sans écriture d'audit, elle échoue.
 * restore_data_only est un diagnostic (donnée lisible ?), pas un chemin de production.
 *
 * PRÉREQUIS : 3 organisations déployées.
 *
 * Usage (depuis le conteneur backend ou une machine ayant accès au socket Docker) :
 *   node scripts/eval/e3-availability.js --k=20 \
 *     --ipfs=ipfs0,cluster0 \
 *     --orderers=orderer.org1.example.com,orderer.org2.example.com,orderer.org3.example.com \
 *     --peer=peer0.org1.example.com --scenarios=S0,S1,S2F,S2L,S3,S4
 * Sortie : e3_availability.csv (une ligne par opération), e3_events.csv (chronologie)
 *          et orderer_logs/ (journaux Docker des orderers sur la durée de E3)
 */
const fs = require('fs');
const path = require('path');
const Docker = require('dockerode');
const C = require('./common');

const docker = new Docker({ socketPath: process.env.DOCKER_SOCKET || '/var/run/docker.sock' });

/** Journaux d'un conteneur en texte : retire les en-têtes de multiplexage Docker et les couleurs. */
async function containerLogs(name, opts = {}) {
  const buf = await docker.getContainer(name).logs({ stdout: true, stderr: true, follow: false, ...opts });
  let text = '';
  if (buf.length >= 8 && buf[0] <= 2 && buf[1] === 0 && buf[2] === 0 && buf[3] === 0) {
    const parts = [];
    for (let o = 0; o + 8 <= buf.length;) {
      const len = buf.readUInt32BE(o + 4);
      parts.push(buf.subarray(o + 8, o + 8 + len));
      o += 8 + len;
    }
    text = Buffer.concat(parts).toString();
  } else text = buf.toString();
  // eslint-disable-next-line no-control-regex -- séquences de couleur ANSI
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

/**
 * Leader Raft courant : dernière ligne « Raft leader changed » de chaque orderer en marche.
 * La correspondance identifiant Raft -> conteneur vient du champ node= de ses propres lignes.
 */
async function raftLeader(orderers, channel) {
  const ids = {};
  let latest = null;
  for (const name of orderers) {
    const info = await docker.getContainer(name).inspect();
    const re = new RegExp(`^(\\S+ \\S+) UTC .*Raft leader changed: \\d+ -> (\\d+) channel=${channel} node=(\\d+)`, 'gm');
    const matches = [...(await containerLogs(name)).matchAll(re)];
    if (!matches.length) continue;
    const [, at, leader, node] = matches[matches.length - 1];
    ids[node] = name;
    if (info.State.Running && (!latest || at > latest.at)) latest = { at, leader };
  }
  if (!latest || latest.leader === '0') return null;
  return ids[latest.leader] || null;
}

(async () => {
  const a = C.args({
    k: '20', size: '1MB', settle: '15000', optimeout: '60000', probecap: '90000',
    ipfs: 'ipfs0,cluster0',
    orderers: 'orderer.org1.example.com,orderer.org2.example.com,orderer.org3.example.com',
    peer: 'peer0.org1.example.com',
    scenarios: 'S0,S1,S2F,S2L,S3,S4',
  });
  const k = +a.k, size = C.parseSize(a.size), settle = +a.settle, opTimeout = +a.optimeout;
  const ords = a.orderers.split(',');
  const channel = C.env.FABRIC.CHANNEL;
  const followers = (leader) => ords.filter((o) => o !== leader);
  // La cible est choisie au moment de l'injection, d'après le leader du moment
  const SCEN = {
    S0: { name: 'S0_nominal', stop: () => [] },
    S1: { name: 'S1_ipfs_node', stop: () => a.ipfs.split(',') },
    S2F: { name: 'S2F_orderer_follower', raft: true, stop: (l) => followers(l).slice(0, 1) },
    S2L: { name: 'S2L_orderer_leader', raft: true, stop: (l) => [l] },
    S3: { name: 'S3_orderer_2of3', raft: true, stop: (l) => [l, followers(l)[0]] },
    S4: { name: 'S4_peer_org1', stop: () => [a.peer] },
  };

  const pf = await C.preflight();
  console.log(`Pairs IPFS Cluster : ${pf.ipfsClusterPeers ?? 'cluster injoignable'}`);
  if (!pf.ipfsClusterPeers || pf.ipfsClusterPeers < 2) console.warn('⚠️  Moins de 2 pairs Cluster : S1 testera une panne sans réplique.');
  C.saveJson('e3_environment.json', C.environmentInfo({ ...pf, k, size, settle, probeCap: +a.probecap, orderers: ords, scenarios: a.scenarios }));
  const startedAt = Math.floor(Date.now() / 1000);
  for (const o of ords) {
    const info = await docker.getContainer(o).inspect(); // échoue tout de suite si le nom est faux
    if (!info.State.Running) throw new Error(`${o} n'est pas démarré`);
  }
  if (!(await raftLeader(ords, channel))) throw new Error('Leader Raft introuvable dans les journaux des orderers');

  const ops = C.csvWriter('e3_availability.csv', ['scenario', 'phase', 'op', 'i', 'success', 'ms', 'integrity_valid', 'audit_recorded', 'replicas', 'error', 'timestamp']);
  const events = C.csvWriter('e3_events.csv', ['scenario', 'event', 'container', 'raft_leader', 'delay_ms', 'attempts', 't_ms', 'timestamp']);
  const T0 = C.now();
  const ev = (scenario, event, container = '', extra = {}) => events.row({ scenario, event, container, ...extra, t_ms: (C.now() - T0).toFixed(1), timestamp: new Date().toISOString() });

  const withTimeout = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${opTimeout} ms`)), opTimeout))]);

  async function replicaCount(cid) {
    const url = C.env.IPFS.CLUSTER_URL;
    if (!url) return null;
    try {
      const r = await fetch(`${url}/pins/${encodeURIComponent(cid)}`, { signal: AbortSignal.timeout(5000) });
      const j = await r.json();
      return Object.values(j.peer_map || {}).filter((p) => p.status === 'pinned').length;
    } catch { return null; }
  }

  // 1. Jeu de sauvegardes de référence, créé toutes infrastructures en ligne
  console.log(`Création de ${k} sauvegardes de référence…`);
  const set = [];
  for (let i = 0; i < k; i++) {
    const f = C.makeRandomFile(size);
    try { set.push(await C.instrumentedBackup(f)); } finally { fs.rmSync(f, { force: true }); }
  }
  console.log(`Attente de la réplication (${settle} ms)…`);
  await C.sleep(settle);
  for (const b of set) b.replicas = await replicaCount(b.cid);

  async function runOps(scenario, phase) {
    for (let i = 0; i < set.length; i++) {
      const b = set[i];
      const row = { scenario, phase, op: 'restore', i, replicas: b.replicas, timestamp: new Date().toISOString() };
      const t = C.now();
      try {
        // sans verifyIntegrity : la restauration de production ne l'exécute pas
        const r = await withTimeout(C.instrumentedRestore(b.backupId, { cid: b.cid, expectedHash: b.fileHash, viaLedger: true, withVerifyTx: false }));
        Object.assign(row, { success: 1, integrity_valid: r.valid ? 1 : 0, audit_recorded: r.audit_recorded });
      } catch (e) {
        // Le registre peut être indisponible : on vérifie en plus que la donnée reste lisible
        if (e.step === 'audit') row.audit_recorded = 0;
        row.error = e.message.slice(0, 150);
        row.success = 0;
        try {
          const r2 = await withTimeout(C.instrumentedRestore(b.backupId, { cid: b.cid, expectedHash: b.fileHash, viaLedger: false }));
          ops.row({ ...row, op: 'restore_data_only', success: 1, integrity_valid: r2.valid ? 1 : 0, ms: (C.now() - t).toFixed(1), error: '' });
        } catch (e2) {
          ops.row({ ...row, op: 'restore_data_only', success: 0, ms: (C.now() - t).toFixed(1), error: e2.message.slice(0, 150) });
        }
      }
      row.ms = (C.now() - t).toFixed(1);
      ops.row(row);
    }
    for (let i = 0; i < Math.min(5, set.length); i++) {
      const f = C.makeRandomFile(size);
      const row = { scenario, phase, op: 'backup', i, timestamp: new Date().toISOString() };
      const t = C.now();
      try { await withTimeout(C.instrumentedBackup(f)); row.success = 1; } catch (e) { row.success = 0; row.error = e.message.slice(0, 150); }
      row.ms = (C.now() - t).toFixed(1);
      ops.row(row);
      fs.rmSync(f, { force: true });
    }
  }

  /** Écritures répétées depuis l'instant `since` jusqu'à la première réussie (ou le plafond). */
  async function firstWrite(scenario, since, phase) {
    let attempts = 0, lastError = '';
    while (C.now() - since < +a.probecap) {
      attempts++;
      try {
        // une vraie écriture doit passer : healthCheck() ne teste aucune transaction
        await withTimeout(C.fabric.submitTransaction('recordAuditEntry', 'BACKUP_READ', set[0].backupId, JSON.stringify({ source: 'eval-probe' })));
        ev(scenario, `first_write_${phase}`, '', { delay_ms: (C.now() - since).toFixed(1), attempts, raft_leader: await raftLeader(ords, channel) });
        return true;
      } catch (e) { lastError = e.message.slice(0, 80); await C.sleep(250); }
    }
    ev(scenario, `no_write_${phase}`, lastError, { delay_ms: (C.now() - since).toFixed(1), attempts });
    return false;
  }

  for (const key of a.scenarios.split(',')) {
    const sc = SCEN[key];
    if (!sc) { console.warn(`Scénario inconnu : ${key}`); continue; }
    console.log(`\n=== ${sc.name} ===`);
    const leader = await raftLeader(ords, channel);
    if (sc.raft && !leader) { ev(sc.name, 'skipped_no_leader'); console.warn('Pas de leader Raft : scénario ignoré'); continue; }
    const targets = sc.stop(leader);
    ev(sc.name, 'start', '', { raft_leader: leader });
    const stopped = [];
    try {
      for (const name of targets) {
        const current = await raftLeader(ords, channel);
        ev(sc.name, 'before_stop', name, { raft_leader: current });
        console.log(`Leader Raft : ${current ?? 'aucun'} — arrêt de ${name}`);
        await docker.getContainer(name).stop({ t: 0 });
        stopped.push(name);
        ev(sc.name, 'container_stopped', name);
      }
      // S0 donne la durée d'une écriture nominale, référence des autres délais
      await firstWrite(sc.name, C.now(), 'after_fault');
      await runOps(sc.name, 'during_fault');
      ev(sc.name, 'ops_done', '', { raft_leader: await raftLeader(ords, channel) });
    } finally {
      for (const name of stopped) {
        await docker.getContainer(name).start();
        ev(sc.name, 'container_started', name);
      }
    }
    if (stopped.length) {
      const restarted = C.now();
      C.fabric.disconnect();
      if (await firstWrite(sc.name, restarted, 'after_restart')) {
        await C.sleep(10000); // les nœuds redémarrés rattrapent leur retard avant la série suivante
        await runOps(sc.name, 'after_recovery');
      }
    }
    ev(sc.name, 'end', '', { raft_leader: await raftLeader(ords, channel) });
  }

  fs.mkdirSync(path.join(C.OUT_DIR, 'orderer_logs'), { recursive: true });
  for (const o of ords) {
    fs.writeFileSync(path.join(C.OUT_DIR, 'orderer_logs', `${o}.log`), await containerLogs(o, { since: startedAt, timestamps: false }));
  }
  console.log(`\nTerminé : ${ops.file}`);
  C.fabric.disconnect();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
