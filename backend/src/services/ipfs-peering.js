'use strict';
/**
 * Maintient des connexions directes (swarm peering) entre les nœuds IPFS locaux
 * (ipfs0 = Org1, ipfs1 = Org2, …). Sans elles, un nœud ne trouve les blocs
 * d'un autre que via le DHT public : les pins du cluster expirent (pin_timeout
 * 2 min → « context canceled ») et la réplication reste en PIN_ERROR.
 *
 * Le peering Kubo n'est pas persisté : on le réapplique au démarrage puis
 * toutes les 5 min (couvre un nœud redémarré ou une org fraîchement déployée).
 */
const logger = require('../utils/logger');

const MAX_NODES   = 5;               // ipfs0 … ipfs4 (Org1 … Org5)
const INTERVAL_MS = 5 * 60 * 1000;
let timer = null;

async function rpc(name, cmd, arg) {
  const qs  = arg ? `?arg=${encodeURIComponent(arg)}` : '';
  const res = await fetch(`http://${name}:5001/api/v0/${cmd}${qs}`, {
    method: 'POST',
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`${name} ${cmd} → HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
  return res.json();
}

async function ensurePeering() {
  const nodes = [];
  for (let i = 0; i < MAX_NODES; i++) {
    const name = `ipfs${i}`;
    try {
      const { ID } = await rpc(name, 'id');
      nodes.push({ name, id: ID });
    } catch (_) { /* nœud non déployé ou arrêté */ }
  }
  if (nodes.length < 2) return { nodes: nodes.length, added: 0 };

  let added = 0;
  for (const a of nodes) {
    let current = new Set();
    try {
      const { Peers } = await rpc(a.name, 'swarm/peering/ls');
      current = new Set((Peers || []).map((p) => p.ID));
    } catch (_) { /* on tente l'ajout quand même */ }
    for (const b of nodes) {
      if (a === b || current.has(b.id)) continue;
      try {
        await rpc(a.name, 'swarm/peering/add', `/dns4/${b.name}/tcp/4001/p2p/${b.id}`);
        added++;
      } catch (e) {
        logger.warn(`[ipfs-peering] ${a.name} → ${b.name} : ${e.message}`);
      }
    }
  }
  if (added) logger.info(`[ipfs-peering] ${added} lien(s) de peering ajouté(s) entre ${nodes.map((n) => n.name).join(', ')}`);
  return { nodes: nodes.length, added };
}

function start() {
  if (timer) return;
  const run = () => ensurePeering().catch((e) => logger.warn(`[ipfs-peering] ${e.message}`));
  run();
  timer = setInterval(run, INTERVAL_MS);
  timer.unref();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { start, stop, ensurePeering };
