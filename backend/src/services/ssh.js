'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { NodeSSH } = require('node-ssh');
const { pipeline: pipelineAsync } = require('stream/promises');
const logger = require('../utils/logger');

const FORBIDDEN_PATHS = ['/etc', '/root', '/var/log/auth.log', '/proc', '/sys', '/dev'];
const MAX_SIZE_BYTES = 10 * 1024 * 1024 * 1024; // 10 Go

// Échappement shell POSIX : entoure de quotes simples (aucune expansion $(), `, $VAR…)
function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function assertSafePath(remotePath) {
  const normalized = path.posix.normalize(remotePath);
  for (const forbidden of FORBIDDEN_PATHS) {
    if (normalized === forbidden || normalized.startsWith(forbidden + '/')) {
      throw Object.assign(new Error(`Chemin interdit : ${remotePath}`), { status: 403 });
    }
  }
  return normalized;
}

async function buildConnectConfig({ host, port = 22, username, auth_type, credentials }) {
  // keepalive : la connexion reste ouverte sans trafic pendant la pause d'un run
  // planifié ; sans paquets de maintien, pare-feu et serveurs la coupent.
  const base = { host, port: Number(port), username, readyTimeout: 20000, keepaliveInterval: 15000, keepaliveCountMax: 8 };
  if (auth_type === 'password') {
    return { ...base, password: credentials.password };
  }
  // clé privée : credentials.privateKey est le contenu PEM
  return { ...base, privateKey: credentials.privateKey };
}

async function testConnection(params) {
  const ssh = new NodeSSH();
  const config = await buildConnectConfig(params);
  await ssh.connect(config);
  await ssh.dispose();
  logger.info(`SSH test OK: ${params.username}@${params.host}`);
}

async function executeCommand(ssh, command) {
  const result = await ssh.execCommand(command);
  if (result.code !== 0) throw new Error(`SSH command failed: ${result.stderr}`);
  return result.stdout.trim();
}

async function fetchFile(ssh, remotePath, localPath) {
  await ssh.getFile(localPath, remotePath);
}

async function fetchDirectory(ssh, remotePath, localPath) {
  // Créer une archive tar.gz côté distant et la télécharger
  const remoteDir = path.posix.dirname(remotePath);
  const dirName = path.posix.basename(remotePath);
  const remoteTar = `/tmp/securebackup_${Date.now()}.tar.gz`;

  await executeCommand(ssh, `tar -czf ${shellQuote(remoteTar)} -C ${shellQuote(remoteDir)} ${shellQuote(dirName)}`);
  await ssh.getFile(localPath, remoteTar);
  await executeCommand(ssh, `rm -f ${shellQuote(remoteTar)}`);
}

async function pushFile(ssh, localPath, remotePath) {
  await ssh.putFile(localPath, remotePath);
}

// Écrit un flux (async iterable / Readable) dans un fichier distant via SFTP,
// sans fichier temporaire local ni chargement en mémoire.
async function pushStream(ssh, readable, remotePath) {
  const sftp = await ssh.requestSFTP();
  try {
    await pipelineAsync(readable, sftp.createWriteStream(remotePath));
  } finally {
    try { sftp.end(); } catch (_) {}
  }
}

async function moveRemote(ssh, fromPath, toPath) {
  await executeCommand(ssh, `mv -f ${shellQuote(fromPath)} ${shellQuote(toPath)}`);
}

async function removeRemote(ssh, remotePath) {
  await executeCommand(ssh, `rm -f ${shellQuote(remotePath)}`).catch(() => {});
}

async function connect(params) {
  const ssh = new NodeSSH();
  const config = await buildConnectConfig(params);
  await ssh.connect(config);
  return ssh;
}

async function closeConnection(ssh) {
  await ssh.dispose();
}

// Récupère un fichier ou dossier distant vers un fichier local temporaire
// Retourne { localPath, isDirectory, remoteSize }
async function fetchRemotePath(ssh, remotePath) {
  const safe = assertSafePath(remotePath);

  // Vérifier existence et type
  const statOut = await executeCommand(ssh, `stat --printf="%F\\n%s" ${shellQuote(safe)} 2>/dev/null || echo "NOT_FOUND"`);
  if (statOut === 'NOT_FOUND' || statOut.trim() === '') {
    throw Object.assign(new Error(`Chemin distant introuvable : ${safe}`), { status: 404 });
  }

  const lines = statOut.split('\n');
  const fileType = lines[0].trim();
  const remoteSize = parseInt(lines[1] || '0', 10);

  if (remoteSize > MAX_SIZE_BYTES) {
    throw Object.assign(new Error(`Fichier trop volumineux (> 10 Go)`), { status: 413 });
  }

  const isDirectory = fileType.includes('directory');
  const tmpFile = path.join(os.tmpdir(), `ssh_${Date.now()}_${Math.random().toString(36).slice(2)}.tmp`);

  if (isDirectory) {
    await fetchDirectory(ssh, safe, tmpFile);
  } else {
    await fetchFile(ssh, safe, tmpFile);
  }

  return { localPath: tmpFile, isDirectory, remoteSize };
}

// Ouvre une lecture en flux continu d'un fichier ou dossier distant :
// aucun fichier temporaire, aucune limite de taille (sauvegardes planifiées > 1 To).
// Retourne { iterable, isDirectory, size } — size est exacte pour un fichier,
// estimée (taille non compressée, du -sk) pour un dossier.
async function openRemoteReadStream(ssh, remotePath) {
  const safe = assertSafePath(remotePath);
  const statOut = await executeCommand(ssh, `stat --printf="%F\\n%s" ${shellQuote(safe)} 2>/dev/null || echo "NOT_FOUND"`);
  if (statOut === 'NOT_FOUND' || statOut.trim() === '') {
    throw Object.assign(new Error(`Chemin distant introuvable : ${safe}`), { status: 404 });
  }
  const [fileType = '', sizeLine = '0'] = statOut.split('\n');
  const isDirectory = fileType.includes('directory');

  if (!isDirectory) {
    // Flux brut via « cat » : bien plus rapide que la lecture SFTP bloc par bloc
    const iterable = await execStream(ssh, `cat -- ${shellQuote(safe)}`, 'cat');
    return { iterable, isDirectory: false, size: parseInt(sizeLine, 10) || 0 };
  }

  const duOut = await executeCommand(ssh, `du -sk ${shellQuote(safe)} 2>/dev/null | cut -f1 || echo 0`);
  const size = (parseInt(duOut, 10) || 0) * 1024;
  const iterable = await execStream(
    ssh,
    `tar -czf - -C ${shellQuote(path.posix.dirname(safe))} ${shellQuote(path.posix.basename(safe))}`,
    'tar',
  );
  return { iterable, isDirectory: true, size };
}

// Exécute une commande distante et renvoie sa sortie standard en flux (contre-pression
// respectée). Lève une erreur en fin de flux si la commande échoue : une copie
// incomplète ne doit jamais être enregistrée comme sauvegarde valide.
async function execStream(ssh, command, label) {
  const channel = await new Promise((resolve, reject) => {
    ssh.connection.exec(command, (err, ch) => (err ? reject(err) : resolve(ch)));
  });
  let stderr = '';
  channel.stderr.on('data', (d) => { stderr += d.toString(); });
  const exited = new Promise((resolve) => {
    channel.on('exit', (code) => resolve(code));
    channel.on('close', () => resolve(null));
  });
  async function* output() {
    let completed = false;
    try {
      for await (const chunk of channel) yield chunk;
      completed = true;
    } finally {
      // Interruption (annulation, erreur en aval) : fermer le canal distant
      if (!completed) channel.destroy?.();
    }
    const code = await exited;
    if (code !== 0) throw new Error(`${label} distant en échec (code ${code}) : ${stderr.trim().slice(0, 300)}`);
  }
  return output();
}

// Calcule le hash SHA-256 d'un fichier distant
async function remoteHash(ssh, remotePath) {
  const safe = assertSafePath(remotePath);
  // Pour un dossier, on hash le tar à la volée (sans le stocker)
  const statOut = await executeCommand(ssh, `stat --printf="%F" ${shellQuote(safe)} 2>/dev/null || echo "NOT_FOUND"`);
  if (statOut === 'NOT_FOUND') throw new Error(`Chemin distant introuvable : ${safe}`);

  let hashCmd;
  if (statOut.includes('directory')) {
    hashCmd = `tar -czO -C ${shellQuote(path.posix.dirname(safe))} ${shellQuote(path.posix.basename(safe))} | sha256sum | cut -d' ' -f1`;
  } else {
    hashCmd = `sha256sum ${shellQuote(safe)} | cut -d' ' -f1`;
  }
  return executeCommand(ssh, hashCmd);
}

async function checkDiskSpace(ssh, dirPath) {
  const out = await executeCommand(ssh, `df -PB1 ${shellQuote(dirPath)} 2>/dev/null || df -PB1 /`);
  const dataLine = out.split('\n').find((l) => !l.startsWith('Filesystem'));
  if (!dataLine) throw new Error("Impossible de lire l'espace disque");
  return parseInt(dataLine.split(/\s+/)[3], 10);
}

async function remoteFileExists(ssh, remotePath) {
  const result = await ssh.execCommand(`test -e ${shellQuote(remotePath)} && echo yes || echo no`);
  return result.stdout.trim() === 'yes';
}

async function mkdirRemote(ssh, remotePath) {
  await executeCommand(ssh, `mkdir -p ${shellQuote(remotePath)}`);
}

module.exports = {
  testConnection,
  connect,
  closeConnection,
  fetchRemotePath,
  openRemoteReadStream,
  remoteHash,
  executeCommand,
  shellQuote,
  fetchFile,
  fetchDirectory,
  pushFile,
  pushStream,
  moveRemote,
  removeRemote,
  checkDiskSpace,
  remoteFileExists,
  mkdirRemote,
};
