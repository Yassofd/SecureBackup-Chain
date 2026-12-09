'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const zlib = require('zlib');
const { pipeline, Readable } = require('stream');
const tarStream = require('tar-stream');
const SftpClient = require('ssh2-sftp-client');
const logger = require('../utils/logger');

const FORBIDDEN_PATHS = ['/etc', '/root', '/var/log/auth.log', '/proc', '/sys', '/dev'];
const MAX_SIZE_BYTES = 10 * 1024 * 1024 * 1024; // 10 Go

function assertSafePath(remotePath) {
  const normalized = path.posix.normalize(remotePath);
  for (const forbidden of FORBIDDEN_PATHS) {
    if (normalized === forbidden || normalized.startsWith(forbidden + '/')) {
      throw Object.assign(new Error(`Chemin interdit : ${remotePath}`), { status: 403 });
    }
  }
  return normalized;
}

function buildConnectConfig({ host, port = 22, username, auth_type, credentials }) {
  // keepalive : la connexion reste ouverte sans trafic pendant la pause d'un run
  // planifié ; sans paquets de maintien, pare-feu et serveurs la coupent.
  const base = { host, port: Number(port), username, readyTimeout: 20000, keepaliveInterval: 15000, keepaliveCountMax: 8 };
  if (auth_type === 'password') return { ...base, password: credentials.password };
  return { ...base, privateKey: credentials.privateKey };
}

async function testConnection(params) {
  const sftp = new SftpClient();
  await sftp.connect(buildConnectConfig(params));
  await sftp.end();
  logger.info(`SFTP test OK: ${params.username}@${params.host}`);
}

async function connect(params) {
  const sftp = new SftpClient();
  await sftp.connect(buildConnectConfig(params));
  return sftp;
}

async function closeConnection(sftp) {
  try { await sftp.end(); } catch (_) {}
}

async function remoteFileExists(sftp, remotePath) {
  const result = await sftp.exists(remotePath);
  return result !== false;
}

async function mkdirRemote(sftp, remotePath) {
  await sftp.mkdir(remotePath, true);
}

// Télécharge un fichier ou dossier distant vers un fichier local temporaire.
// Retourne { localPath, isDirectory, remoteSize }
async function fetchRemotePath(sftp, remotePath) {
  const safe = assertSafePath(remotePath);

  const typeResult = await sftp.exists(safe);
  if (!typeResult) {
    throw Object.assign(new Error(`Chemin distant introuvable : ${safe}`), { status: 404 });
  }

  const isDirectory = typeResult === 'd';

  if (!isDirectory) {
    const stat = await sftp.stat(safe);
    if (stat.size > MAX_SIZE_BYTES) {
      throw Object.assign(new Error('Fichier trop volumineux (> 10 Go)'), { status: 413 });
    }
  }

  const tmpBase = path.join(os.tmpdir(), `sftp_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  const tmpFile = tmpBase + '.tmp';

  if (isDirectory) {
    // L'archive doit contenir le dossier sous son nom d'origine (comme en SSH)
    const workDir = tmpBase + '_dir';
    const dirName = path.posix.basename(safe) || 'racine';
    const tmpDir = path.join(workDir, dirName);
    fs.mkdirSync(tmpDir, { recursive: true });
    await sftp.downloadDir(safe, tmpDir);
    execFileSync('tar', ['-czf', tmpFile, '-C', workDir, dirName]);
    fs.rmSync(workDir, { recursive: true, force: true });
  } else {
    await sftp.get(safe, tmpFile);
  }

  const remoteSize = fs.statSync(tmpFile).size;
  return { localPath: tmpFile, isDirectory, remoteSize };
}

async function pushFile(sftp, localPath, remotePath) {
  await sftp.put(localPath, remotePath);
}

// Écrit un flux dans un fichier distant, sans fichier temporaire local.
async function pushStream(sftp, readable, remotePath) {
  await sftp.put(Readable.from(readable), remotePath);
}

async function moveRemote(sftp, fromPath, toPath) {
  if (await sftp.exists(toPath)) await sftp.delete(toPath);
  await sftp.rename(fromPath, toPath);
}

async function removeRemote(sftp, remotePath) {
  try { await sftp.delete(remotePath); } catch (_) {}
}

// Lecture parallèle d'un fichier distant : READ_DEPTH requêtes SFTP en vol,
// rendues dans l'ordre. La lecture séquentielle (createReadStream) est limitée
// par la latence d'un aller-retour par bloc. Gère les lectures partielles.
const READ_CHUNK = 256 * 1024;
const READ_DEPTH = 16;

async function* parallelRead(client, remotePath, size) {
  const raw = client.sftp; // SFTPWrapper ssh2 sous-jacent
  const call = (fn, ...args) => new Promise((resolve, reject) => {
    raw[fn](...args, (err, ...res) => (err ? reject(err) : resolve(res)));
  });
  const [handle] = await call('open', remotePath, 'r');

  const readExact = async (position, length) => {
    const buf = Buffer.allocUnsafe(length);
    let got = 0;
    while (got < length) {
      const [n] = await call('read', handle, buf, got, length - got, position + got);
      if (!n) throw new Error(`Lecture SFTP tronquée : ${remotePath} (${position + got}/${size} octets)`);
      got += n;
    }
    return buf;
  };

  try {
    let next = 0;
    const inflight = [];
    const issue = () => {
      const len = Math.min(READ_CHUNK, size - next);
      const p = readExact(next, len);
      p.catch(() => {}); // évite un rejet non géré si une requête précédente échoue
      inflight.push(p);
      next += len;
    };
    while (next < size && inflight.length < READ_DEPTH) issue();
    while (inflight.length) {
      const buf = await inflight.shift();
      if (next < size) issue();
      yield buf;
    }
  } finally {
    await call('close', handle).catch(() => {});
  }
}

// Liste récursivement un dossier distant (métadonnées seulement).
async function listTree(sftp, root, rel = '') {
  const out = [];
  const entries = await sftp.list(rel ? `${root}/${rel}` : root);
  for (const e of entries) {
    const relPath = rel ? `${rel}/${e.name}` : e.name;
    if (e.type === 'd') {
      out.push({ type: 'directory', rel: relPath, mtime: e.modifyTime });
      out.push(...await listTree(sftp, root, relPath));
    } else if (e.type === '-') {
      out.push({ type: 'file', rel: relPath, size: e.size, mtime: e.modifyTime });
    } else {
      logger.warn(`[sftp] entrée ignorée (type ${e.type}) : ${root}/${relPath}`);
    }
  }
  return out;
}

// Ouvre une lecture en flux continu d'un fichier ou dossier distant :
// aucun fichier temporaire, aucune limite de taille (sauvegardes planifiées > 1 To).
// Un dossier est archivé à la volée en tar.gz (même structure qu'en SSH :
// <nom du dossier>/...). Retourne { iterable, isDirectory, size } — pour un
// dossier, size est la somme des tailles non compressées.
async function openRemoteReadStream(sftp, remotePath) {
  const safe = assertSafePath(remotePath).replace(/\/+$/, '') || '/';
  const type = await sftp.exists(safe);
  if (!type) throw Object.assign(new Error(`Chemin distant introuvable : ${safe}`), { status: 404 });

  if (type !== 'd') {
    const stat = await sftp.stat(safe);
    return { iterable: parallelRead(sftp, safe, stat.size), isDirectory: false, size: stat.size };
  }

  const dirName = path.posix.basename(safe) || 'racine';
  const tree = await listTree(sftp, safe);
  const size = tree.reduce((n, e) => n + (e.size || 0), 0);

  const pack = tarStream.pack();
  const gzip = zlib.createGzip();
  let packError = null;
  const output = pipeline(pack, gzip, (err) => { if (err && !packError) packError = err; });

  (async () => {
    const addEntry = (header, source) => new Promise((resolve, reject) => {
      const entry = pack.entry(header, (err) => (err ? reject(err) : resolve()));
      if (!source) return;
      source.on('error', (err) => { entry.destroy(err); reject(err); });
      source.pipe(entry);
    });
    await addEntry({ name: `${dirName}/`, type: 'directory', mode: 0o755 });
    for (const e of tree) {
      const name = `${dirName}/${e.rel}`;
      const mtime = e.mtime ? new Date(e.mtime) : new Date();
      if (e.type === 'directory') {
        await addEntry({ name: `${name}/`, type: 'directory', mode: 0o755, mtime });
      } else {
        await addEntry({ name, size: e.size, mode: 0o644, mtime },
          Readable.from(parallelRead(sftp, `${safe}/${e.rel}`, e.size)));
      }
    }
    pack.finalize();
  })().catch((err) => { packError = err; pack.destroy(err); });

  // pipeline() remplace l'erreur d'origine par une AbortError : on relance la vraie cause
  async function* archive() {
    try {
      for await (const chunk of output) yield chunk;
    } catch (err) {
      throw packError || err;
    }
    if (packError) throw packError;
  }
  return { iterable: archive(), isDirectory: true, size };
}

module.exports = {
  testConnection,
  connect,
  closeConnection,
  fetchRemotePath,
  openRemoteReadStream,
  pushFile,
  pushStream,
  moveRemote,
  removeRemote,
  mkdirRemote,
  remoteFileExists,
};
