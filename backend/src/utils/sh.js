'use strict';

const { exec } = require('child_process');
const { promisify } = require('util');

const execAsync = promisify(exec);

/**
 * Équivalent asynchrone de execSync : renvoie stdout, rejette avec err.stdout / err.stderr.
 * À utiliser pour les commandes longues (docker, fabric-tools) : execSync figerait
 * toute l'API pendant leur exécution.
 */
async function sh(command, options = {}) {
  const { stdout } = await execAsync(command, { maxBuffer: 32 * 1024 * 1024, ...options });
  return stdout;
}

module.exports = { sh };
