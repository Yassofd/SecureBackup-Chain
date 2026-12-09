'use strict';
// Métriques réelles de l'hôte et des services, échantillonnées toutes les 10 s.
// /proc/stat, /proc/meminfo et /proc/diskstats ne sont pas isolés par Docker :
// lus depuis le conteneur backend, ils reflètent la machine hôte.
const fs = require('fs');
const db = require('./db');
const fabric = require('./fabric');
const ipfs = require('./ipfs');

const SAMPLE_MS = 10_000;
const HISTORY_SIZE = 180; // 30 min
const DISK_RE = /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|hd[a-z]+|nvme\d+n\d+|mmcblk\d+)$/;

const history = [];
let handle = null;
let prevCpu = null;
let prevDisk = null;
const requestTimes = []; // horodatages des requêtes API de la dernière minute

function readCpu() {
  const parts = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  const idle = parts[3] + (parts[4] || 0); // idle + iowait
  const total = parts.reduce((a, b) => a + b, 0);
  return { idle, total };
}

function readMemPercent() {
  const txt = fs.readFileSync('/proc/meminfo', 'utf8');
  const get = (k) => Number((txt.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm')) || [])[1] || 0);
  const total = get('MemTotal');
  const avail = get('MemAvailable');
  return total ? ((total - avail) / total) * 100 : 0;
}

// Secteurs lus + écrits (512 octets) sur les disques physiques
function readDiskSectors() {
  let sectors = 0;
  for (const line of fs.readFileSync('/proc/diskstats', 'utf8').split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length > 9 && DISK_RE.test(f[2])) sectors += Number(f[5]) + Number(f[9]);
  }
  return sectors;
}

async function timed(fn) {
  const start = process.hrtime.bigint();
  try { await fn(); } catch (err) {
    if (!err.expected) return null;
  }
  return Number(process.hrtime.bigint() - start) / 1e6;
}

// Aller-retour complet jusqu'au peer : une clé inexistante répond "introuvable", c'est attendu.
function fabricProbe() {
  return fabric.evaluateTransaction('getBackup', 'latency-probe').catch((err) => {
    if (String(err.message).includes('introuvable')) { err.expected = true; }
    throw err;
  });
}

const round = (v, d = 1) => (v == null ? null : Number(v.toFixed(d)));

async function sample() {
  const now = Date.now();
  const point = { t: new Date(now).toISOString() };

  try {
    const cpu = readCpu();
    if (prevCpu) {
      const dTotal = cpu.total - prevCpu.total;
      point.cpu = dTotal > 0 ? round(100 * (1 - (cpu.idle - prevCpu.idle) / dTotal)) : 0;
    }
    prevCpu = cpu;
  } catch (_) { point.cpu = null; }

  try { point.ram = round(readMemPercent()); } catch (_) { point.ram = null; }

  try {
    const sectors = readDiskSectors();
    if (prevDisk) point.disk = round(((sectors - prevDisk.sectors) * 512) / 1048576 / ((now - prevDisk.at) / 1000));
    prevDisk = { sectors, at: now };
  } catch (_) { point.disk = null; }

  const [fabricMs, ipfsMs] = await Promise.all([timed(fabricProbe), timed(() => ipfs.version())]);
  point.fabricMs = round(fabricMs);
  point.ipfsMs = round(ipfsMs);

  while (requestTimes.length && requestTimes[0] < now - 60_000) requestTimes.shift();
  point.reqPerMin = requestTimes.length;

  try {
    const nodes = await db.networkNode.findMany({ select: { status: true } });
    point.nodesTotal = nodes.length;
    point.nodesOnline = nodes.filter((n) => n.status === 'online').length;
  } catch (_) { point.nodesTotal = null; point.nodesOnline = null; }

  // Le premier échantillon n'a pas de delta CPU/disque : on ne l'expose pas
  if (point.cpu !== undefined && point.disk !== undefined) {
    history.push(point);
    if (history.length > HISTORY_SIZE) history.shift();
  }
}

// Middleware : compte les requêtes API (hors sondes de santé)
function countRequests(req, res, next) {
  if (!req.path.startsWith('/api/health')) requestTimes.push(Date.now());
  next();
}

function getMetrics() {
  return { intervalMs: SAMPLE_MS, current: history[history.length - 1] || null, history };
}

function start() {
  if (handle) return;
  const tick = () => sample().catch(() => {});
  tick();
  handle = setInterval(tick, SAMPLE_MS);
}

function stop() {
  if (handle) { clearInterval(handle); handle = null; }
}

module.exports = { start, stop, getMetrics, countRequests };
