'use strict';
const { PrismaClient } = require('@prisma/client');

// Les tailles de sauvegarde (BigInt en base, fichiers > 2 Gio) doivent pouvoir
// être renvoyées en JSON : Number reste exact jusqu'à 9 Po.
if (!BigInt.prototype.toJSON) {
  // eslint-disable-next-line no-extend-native
  BigInt.prototype.toJSON = function toJSON() { return Number(this); };
}

const db = global.__prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') global.__prisma = db;

module.exports = db;
