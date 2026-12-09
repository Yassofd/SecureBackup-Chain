'use strict';
const { execSync }  = require('child_process');
const fs            = require('fs');
const path          = require('path');
const cron          = require('node-cron');
const logger        = require('../utils/logger');
const env           = require('../../config/env');

const SNAPSHOT_DIR  = path.resolve(__dirname, '../../../snapshots');
const DOCKER_NETWORK   = process.env.DOCKER_NETWORK || 'securebackup-net';
const HOST_PROJECT_DIR = process.env.HOST_PROJECT_DIR || path.resolve(__dirname, '../../..');
const HOST_CRYPTO      = path.join(HOST_PROJECT_DIR, 'network', 'crypto-config');
const PEER_CONTAINER   = 'peer0.org1.example.com';
const PEER_SNAP_DIR    = '/var/hyperledger/production/snapshots/completed';

function ensureDir() {
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
}

function datestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function cleanOld(prefix, keepDays = 30) {
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  for (const f of fs.readdirSync(SNAPSHOT_DIR)) {
    if (!f.startsWith(prefix)) continue;
    const full = path.join(SNAPSHOT_DIR, f);
    if (fs.statSync(full).mtimeMs < cutoff) {
      fs.unlinkSync(full);
      logger.info('Snapshot expiré supprimé', { file: f });
    }
  }
}

async function snapshotPostgres() {
  ensureDir();
  const file = path.join(SNAPSHOT_DIR, `postgres-${datestamp()}.sql.gz`);
  try {
    execSync(`pg_dump "${env.DATABASE_URL}" | gzip > "${file}"`, {
      stdio: 'pipe',
      shell: true,
    });
    const size = fs.statSync(file).size;
    logger.info('Snapshot PostgreSQL créé', { file: path.basename(file), size });
    cleanOld('postgres-');
    return file;
  } catch (err) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    logger.error('Snapshot PostgreSQL échoué', { error: err.message });
    throw err;
  }
}

// Commande peer exécutée en Admin@org1 dans un conteneur fabric-tools (le binaire peer
// de l'hôte est lié à glibc et ne tourne pas dans l'image Alpine du backend).
function peerAdmin(cmd) {
  const d = 'org1.example.com';
  return execSync([
    'docker run --rm',
    `--network ${DOCKER_NETWORK}`,
    `-v "${HOST_CRYPTO}:/etc/hyperledger/crypto-config:ro"`,
    '-e CORE_PEER_TLS_ENABLED=true',
    '-e CORE_PEER_LOCALMSPID=Org1MSP',
    `-e CORE_PEER_ADDRESS=peer0.${d}:7051`,
    `-e CORE_PEER_MSPCONFIGPATH=/etc/hyperledger/crypto-config/peerOrganizations/${d}/users/Admin@${d}/msp`,
    `-e CORE_PEER_TLS_ROOTCERT_FILE=/etc/hyperledger/crypto-config/peerOrganizations/${d}/peers/peer0.${d}/tls/ca.crt`,
    'hyperledger/fabric-tools:2.5.4',
    `sh -c '${cmd} --peerAddress peer0.${d}:7051 --tlsRootCertFile $CORE_PEER_TLS_ROOTCERT_FILE'`,
  ].join(' '), { stdio: 'pipe' }).toString();
}

function completedHeights() {
  try {
    return execSync(`docker exec ${PEER_CONTAINER} ls ${PEER_SNAP_DIR}/${env.FABRIC.CHANNEL}`, { stdio: 'pipe' })
      .toString().split(/\s+/).filter(Boolean).map(Number).filter(Number.isFinite);
  } catch (_) { return []; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Snapshot natif Fabric (peer snapshot) : état complet du canal + txids, utilisable pour
// reconstruire un peer avec `peer channel joinbysnapshot`.
async function snapshotLedger() {
  ensureDir();
  const channel = env.FABRIC.CHANNEL;
  let file = null;
  try {
    const before = new Set(completedHeights());
    let height = null;
    try {
      peerAdmin(`peer snapshot submitrequest -c ${channel} -b 0`);
    } catch (err) {
      // Aucun bloc depuis le dernier snapshot encore présent sur le peer : on le réutilise
      const m = String(err.stderr || err.message).match(/already generated for block number (\d+)/);
      if (!m || !before.has(Number(m[1]))) throw err;
      height = Number(m[1]);
    }

    for (let i = 0; i < 120 && height === null; i += 1) {
      await sleep(1000);
      const fresh = completedHeights().filter((h) => !before.has(h));
      if (fresh.length) height = Math.max(...fresh);
    }
    if (height === null) throw new Error('snapshot Fabric non terminé après 120 s');

    file = path.join(SNAPSHOT_DIR, `ledger-${datestamp()}-h${height}.tar.gz`);
    execSync(`docker cp ${PEER_CONTAINER}:${PEER_SNAP_DIR}/${channel}/${height} - | gzip > "${file}"`,
      { stdio: 'pipe', shell: '/bin/sh' });
    // Fabric ne supprime jamais les snapshots terminés : nettoyage par l'administrateur
    execSync(`docker exec ${PEER_CONTAINER} rm -rf ${PEER_SNAP_DIR}/${channel}/${height}`, { stdio: 'pipe' });

    const size = fs.statSync(file).size;
    logger.info('Snapshot ledger créé', { file: path.basename(file), size, height });
    cleanOld('ledger-');
    return file;
  } catch (err) {
    if (file && fs.existsSync(file)) fs.unlinkSync(file);
    const detail = err.stderr ? err.stderr.toString().trim().split('\n').pop() : err.message;
    logger.error('Snapshot ledger échoué', { error: detail });
    throw new Error(detail);
  }
}

async function runAll() {
  logger.info('Démarrage snapshot quotidien');
  const results = { postgres: null, ledger: null, errors: [] };
  try { results.postgres = await snapshotPostgres(); } catch (e) { results.errors.push('postgres: ' + e.message); }
  try { results.ledger   = await snapshotLedger();   } catch (e) { results.errors.push('ledger: '   + e.message); }
  logger.info('Snapshot quotidien terminé', results);
  return results;
}

let task = null;

function start() {
  if (task) return;
  // Tous les jours à 02:00
  task = cron.schedule('0 2 * * *', () => {
    runAll().catch((err) => logger.error('Snapshot cron error', { error: err.message }));
  });
  logger.info('Snapshot cron démarré (quotidien à 02:00)');
}

function stop() {
  if (task) { task.stop(); task = null; }
}

module.exports = { start, stop, runAll, snapshotPostgres, snapshotLedger };
