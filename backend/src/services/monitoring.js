'use strict';
const Docker = require('dockerode');
const prisma = require('./db');
const { notifyAdmins } = require('./notifications');

const docker = new Docker({ socketPath: '/var/run/docker.sock' });

// Conteneurs Fabric/IPFS à surveiller avec leur type et organisation
const WATCHED_CONTAINERS = [
  // Nœud 1 — Org1
  { name: 'orderer.org1.example.com', type: 'orderer',   org: 'Org1', port: 7050 },
  { name: 'peer0.org1.example.com',   type: 'peer',      org: 'Org1', port: 7051 },
  { name: 'ca.org1.example.com',      type: 'ca',        org: 'Org1', port: 7054 },
  { name: 'couchdb0',                 type: 'couchdb',   org: 'Org1', port: 5984 },
  { name: 'ipfs0',                    type: 'ipfs',      org: 'Org1', port: 5001 },
  // Nœud 2 — Org2
  { name: 'orderer.org2.example.com', type: 'orderer',   org: 'Org2', port: 8050 },
  { name: 'peer0.org2.example.com',   type: 'peer',      org: 'Org2', port: 8051 },
  { name: 'ca.org2.example.com',      type: 'ca',        org: 'Org2', port: 8054 },
  { name: 'couchdb1',                 type: 'couchdb',   org: 'Org2', port: 6984 },
  { name: 'ipfs1',                    type: 'ipfs',      org: 'Org2', port: 5002 },
  // Nœud 3 — Org3
  { name: 'orderer.org3.example.com', type: 'orderer',   org: 'Org3', port: 9050 },
  { name: 'peer0.org3.example.com',   type: 'peer',      org: 'Org3', port: 9051 },
  { name: 'ca.org3.example.com',      type: 'ca',        org: 'Org3', port: 9054 },
  { name: 'couchdb2',                 type: 'couchdb',   org: 'Org3', port: 7984 },
  { name: 'ipfs2',                    type: 'ipfs',      org: 'Org3', port: 5003 },
  // Partagé
  { name: 'backup-cc',                type: 'chaincode', org: null,   port: null },
];

let intervalHandle = null;
const prevStatus = {};

async function getContainerMetrics(containerName) {
  try {
    const container = docker.getContainer(containerName);
    const info = await container.inspect();

    const running = info.State.Running;
    const health = info.State.Health ? info.State.Health.Status : null;

    let status = 'offline';
    if (running && health === 'healthy') status = 'online';
    else if (running && health === 'unhealthy') status = 'degraded';
    else if (running) status = 'online';

    const metrics = {
      image:   info.Config.Image,
      started: info.State.StartedAt,
      health:  health || 'none',
      pid:     info.State.Pid,
    };

    // Ajout stats CPU/mem si disponible (non-bloquant)
    try {
      const statsStream = await container.stats({ stream: false });
      if (statsStream && statsStream.cpu_stats) {
        const cpuDelta = statsStream.cpu_stats.cpu_usage.total_usage
          - statsStream.precpu_stats.cpu_usage.total_usage;
        const sysDelta = statsStream.cpu_stats.system_cpu_usage
          - statsStream.precpu_stats.system_cpu_usage;
        const numCpu = statsStream.cpu_stats.online_cpus || 1;
        metrics.cpuPercent = sysDelta > 0
          ? parseFloat(((cpuDelta / sysDelta) * numCpu * 100).toFixed(2))
          : 0;
        const mem = statsStream.memory_stats;
        if (mem && mem.usage) {
          metrics.memMB = parseFloat((mem.usage / 1024 / 1024).toFixed(1));
          metrics.memLimitMB = parseFloat((mem.limit / 1024 / 1024).toFixed(1));
        }
      }
    } catch (_) {}

    return { status, metrics };
  } catch (err) {
    return { status: 'offline', metrics: { error: err.message } };
  }
}

const lastLeader = {}; // nom d'orderer → dernier état leader connu

// Leader Raft : chaque orderer journalise "Raft leader changed: X -> Y channel=… node=N".
// Cet orderer est leader si la dernière transition observée désigne son propre id (Y === N).
// Si ses logs récents n'en contiennent aucune, on conserve le dernier état connu.
async function detectLeader(nodes) {
  for (const ord of nodes.filter((n) => n.type === 'orderer')) {
    ord.isLeader = false;
    if (ord.status !== 'online') { lastLeader[ord.name] = false; continue; }
    try {
      const logs = await docker.getContainer(ord.name).logs({ stdout: true, stderr: true, tail: 5000 });
      const re = /Raft leader changed: \d+ -> (\d+) channel=\S+ node=(\d+)/g;
      let m; let last = null;
      while ((m = re.exec(logs.toString('utf8'))) !== null) last = m;
      if (last) lastLeader[ord.name] = last[1] === last[2];
    } catch (_) { /* garde l'état précédent */ }
    ord.isLeader = !!lastLeader[ord.name];
  }
}

// Org1 (nœud local) + organisations enregistrées via le déploiement
async function deployedOrgs() {
  const rows = await prisma.fabricNode.findMany({ select: { orgNum: true } });
  return new Set(['Org1', ...rows.map((r) => `Org${r.orgNum}`)]);
}

async function collect() {
  try {
    const orgs = await deployedOrgs();
    const watched = WATCHED_CONTAINERS.filter((d) => !d.org || orgs.has(d.org));
    const notDeployed = WATCHED_CONTAINERS.filter((d) => d.org && !orgs.has(d.org)).map((d) => d.name);
    if (notDeployed.length) {
      await prisma.networkNode.deleteMany({ where: { name: { in: notDeployed } } });
      notDeployed.forEach((n) => { delete prevStatus[n]; delete lastLeader[n]; });
    }

    const snapshots = await Promise.all(
      watched.map(async (def) => {
        const { status, metrics } = await getContainerMetrics(def.name);
        return { ...def, status, metrics };
      }),
    );

    await detectLeader(snapshots);

    for (const snap of snapshots) {
      const prev = prevStatus[snap.name];

      await prisma.networkNode.upsert({
        where:  { name: snap.name },
        create: {
          name:         snap.name,
          type:         snap.type,
          organization: snap.org,
          port:         snap.port,
          status:       snap.status,
          isLeader:     snap.isLeader,
          lastSeen:     snap.status !== 'offline' ? new Date() : null,
          metrics:      snap.metrics,
        },
        update: {
          status:   snap.status,
          isLeader: snap.isLeader,
          lastSeen: snap.status !== 'offline' ? new Date() : null,
          metrics:  snap.metrics,
        },
      });

      // Alerte si passage en offline/degraded
      if (prev && prev !== snap.status && (snap.status === 'offline' || snap.status === 'degraded')) {
        notifyAdmins(
          'node_alert',
          `Nœud ${snap.status === 'offline' ? 'hors ligne' : 'dégradé'} : ${snap.name}`,
          `Le nœud ${snap.name} (${snap.type}) est passé en état "${snap.status}".`,
        ).catch(() => {});
      }
      prevStatus[snap.name] = snap.status;
    }
  } catch (err) {
    console.error('[monitoring] collect error:', err.message);
  }
}

function start() {
  if (intervalHandle) return;
  collect();
  intervalHandle = setInterval(collect, 30_000);
}

function stop() {
  if (intervalHandle) { clearInterval(intervalHandle); intervalHandle = null; }
}

module.exports = { start, stop, collect };
