'use strict';
const fs  = require('fs');
const env = require('../config/env');
const app = require('./app');
const logger = require('./utils/logger');
const { isInitialized, INIT_FILE } = require('./middleware/require-initialized');

const PORT = env.PORT;

async function syncInitState() {
  if (!isInitialized()) return;
  try {
    const db    = require('./services/db');
    const count = await db.user.count({ where: { role: 'admin' } });
    if (count === 0) {
      fs.truncateSync(INIT_FILE, 0);
      logger.warn('initialized.json réinitialisé — aucun admin trouvé en base (volumes recréés ?)');
    }
  } catch (_) {}
}

const server = app.listen(PORT, async () => {
  logger.info(`API démarrée sur le port ${PORT}`, { env: env.NODE_ENV });
  await syncInitState();
  const scheduler = require('./services/scheduler');
  await scheduler.loadAll();
  const monitoring = require('./services/monitoring');
  monitoring.start();
  require('./services/host-metrics').start();
  require('./services/ipfs-peering').start();
  const snapshot = require('./services/snapshot');
  snapshot.start();
  // Signatures post-quantiques ML-DSA-87 : rattrapage des sauvegardes non signées
  const pqSignature = require('./services/pq-signature');
  const fabric = require('./services/fabric');
  // Fabric peut ne pas être prêt au démarrage : nouvel essai toutes les 30 s (10 max)
  const runBackfill = (attempt = 1) => pqSignature.backfill(() => fabric.evaluateTransaction('getAllBackups'))
    .catch((err) => {
      if (attempt >= 10) return logger.error(`[pq-signature] Rattrapage abandonné : ${err.message}`);
      logger.warn(`[pq-signature] Rattrapage différé (essai ${attempt}) : ${err.message}`);
      setTimeout(() => runBackfill(attempt + 1), 30_000).unref();
    });
  setTimeout(runBackfill, 5_000).unref();
});

// Node.js default requestTimeout is 5 minutes — kills large file uploads.
// Disabled here; nginx proxy_read_timeout (3600s) is the effective limit.
server.requestTimeout = 0;
server.headersTimeout = 65000; // slightly above nginx keepalive_timeout (default 75s)

process.on('SIGTERM', () => {
  const fabric = require('./services/fabric');
  fabric.disconnect();
  const monitoring = require('./services/monitoring');
  monitoring.stop();
  require('./services/host-metrics').stop();
  require('./services/ipfs-peering').stop();
  const snapshot = require('./services/snapshot');
  snapshot.stop();
  server.close(() => process.exit(0));
});

module.exports = server;
