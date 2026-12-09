'use strict';
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const db = require('../services/db');

// Le JWT seul ne suffit pas : un compte suspendu, supprimé ou dont le rôle a
// changé doit perdre ses droits immédiatement, pas à l'expiration du jeton
// (15 min). On relit donc l'utilisateur, avec un cache court pour ne pas
// interroger la base à chaque requête ; il est vidé dès qu'un admin modifie
// ou supprime le compte (invalidateUser).
const CACHE_TTL_MS = 5000;
const cache = new Map(); // userId → { user, expires }

async function loadUser(id) {
  const hit = cache.get(id);
  if (hit && hit.expires > Date.now()) return hit.user;
  const user = await db.user.findUnique({
    where: { id },
    select: { id: true, role: true, disabled: true },
  });
  cache.set(id, { user, expires: Date.now() + CACHE_TTL_MS });
  return user;
}

function invalidateUser(id) {
  cache.delete(id);
}

async function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token manquant' });
  }
  let payload;
  try {
    payload = jwt.verify(header.slice(7), env.JWT.SECRET);
  } catch {
    return res.status(401).json({ error: 'Token invalide ou expiré' });
  }
  try {
    const user = await loadUser(payload.sub);
    if (!user) return res.status(401).json({ error: 'Compte supprimé' });
    if (user.disabled) return res.status(401).json({ error: 'Compte suspendu' });
    // Le rôle en base fait foi (un changement de rôle s'applique tout de suite)
    req.user = { ...payload, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = authMiddleware;
module.exports.invalidateUser = invalidateUser;
