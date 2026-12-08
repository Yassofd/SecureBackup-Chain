'use strict';
const { Router } = require('express');
const crypto = require('crypto');
const fabric = require('../services/fabric');
const db = require('../services/db');
const authMiddleware = require('../middleware/auth');
const logger = require('../utils/logger');

const router = Router();
router.use(authMiddleware);

class BadRequest extends Error {}

function parseDate(value, name) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new BadRequest(`Paramètre ${name} invalide`);
  return d.toISOString();
}

// CN de l'identité Fabric (x509::<sujet>::<émetteur>)
function fabricCn(actor) {
  const subject = String(actor || '').split('::')[1] || '';
  const m = subject.match(/CN=([^/]+)/);
  return m ? m[1] : (actor || '');
}

// Charge les entrées du ledger, rattache l'utilisateur applicatif et applique les filtres.
// Le filtre acteur est appliqué ici (et non dans le chaincode) pour couvrir aussi l'email.
async function loadEntries(query) {
  const { action, target, actor, dateFrom, dateTo } = query;
  const filters = {};
  if (action)   filters.action   = String(action);
  if (target)   filters.target   = String(target);
  if (dateFrom) filters.dateFrom = parseDate(dateFrom, 'dateFrom');
  if (dateTo)   filters.dateTo   = parseDate(dateTo, 'dateTo');

  let entries = await fabric.evaluateTransaction('getAuditHistory', JSON.stringify(filters));

  // Utilisateur applicatif : details.userId, sinon propriétaire de la sauvegarde créée
  const created = entries.filter((e) => e.action === 'BACKUP_REGISTERED' && !e.details?.userId).map((e) => e.target);
  const owners = created.length
    ? await db.backupOwnership.findMany({ where: { backupId: { in: created } }, select: { backupId: true, userId: true } })
    : [];
  const ownerOf = new Map(owners.map((o) => [o.backupId, o.userId]));

  const userIds = new Set(owners.map((o) => o.userId));
  for (const e of entries) if (e.details?.userId) userIds.add(e.details.userId);
  const users = userIds.size
    ? await db.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, email: true } })
    : [];
  const emailOf = new Map(users.map((u) => [u.id, u.email]));

  entries = entries.map((e) => {
    const userId = e.details?.userId || (e.action === 'BACKUP_REGISTERED' ? ownerOf.get(e.target) : undefined);
    const user = e.details?.userEmail || (userId && emailOf.get(userId)) || null;
    return { ...e, user, fabricIdentity: fabricCn(e.actor) };
  });

  if (actor) {
    const needle = String(actor).toLowerCase();
    entries = entries.filter((e) =>
      String(e.actor || '').toLowerCase().includes(needle)
      || String(e.user || '').toLowerCase().includes(needle));
  }
  return entries;
}

function handleError(err, res, next) {
  if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
  return next(err);
}

// GET /api/audit — audit trail depuis le ledger Fabric
router.get('/', async (req, res, next) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const entries = await loadEntries(req.query);
    const skip = (page - 1) * limit;
    res.json({ total: entries.length, page, limit, entries: entries.slice(skip, skip + limit) });
  } catch (err) {
    handleError(err, res, next);
  }
});

// Neutralise l'injection de formules dans Excel/LibreOffice (=, +, -, @, tab, CR)
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function detailsText(d) {
  if (!d || typeof d !== 'object') return '';
  return Object.entries(d)
    .filter(([k]) => k !== 'userId' && k !== 'userEmail')
    .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`)
    .join('; ');
}

// GET /api/audit/export?format=csv|pdf
router.get('/export', async (req, res, next) => {
  try {
    const format = req.query.format === 'pdf' ? 'pdf' : 'csv';
    const entries = await loadEntries(req.query);
    const reportHash = crypto.createHash('sha256').update(JSON.stringify(entries)).digest('hex');
    const generatedAt = new Date().toISOString();
    const generatedBy = req.user.email;
    const stamp = Date.now();

    logger.info('[audit] Export généré', { format, count: entries.length, by: generatedBy });

    if (format === 'csv') {
      const lines = [
        'timestamp,action,target,utilisateur,identite_fabric,details,txId',
        ...entries.map((e) =>
          [e.timestamp, e.action, e.target, e.user, e.fabricIdentity, detailsText(e.details), e.txId].map(csvCell).join(',')),
        '',
        csvCell(`# Généré le: ${generatedAt}`),
        csvCell(`# Par: ${generatedBy}`),
        csvCell(`# Hash du rapport: ${reportHash}`),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit_${stamp}.csv"`);
      return res.send('﻿' + lines.join('\r\n')); // BOM : accents corrects dans Excel
    }

    // PDF — paysage, une ligne par entrée en positionnement absolu
    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({ margin: 36, size: 'A4', layout: 'landscape' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="audit_${stamp}.pdf"`);
    doc.pipe(res);

    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const bottom = doc.page.height - doc.page.margins.bottom;
    const cols = [
      { title: 'Horodatage (UTC)', w: 92 },
      { title: 'Action', w: 96 },
      { title: 'Cible', w: 170 },
      { title: 'Utilisateur', w: 130 },
      { title: 'Détails', w: 182 },
      { title: 'TxID', w: right - left - 670 },
    ];
    const ROW_H = 13;

    doc.fontSize(16).font('Helvetica-Bold').text('SecureBackup — Audit Trail', { align: 'center' });
    doc.moveDown(0.3);
    doc.fontSize(9).font('Helvetica').fillColor('#555')
      .text(`Généré le : ${generatedAt}   |   Par : ${generatedBy}   |   Entrées : ${entries.length}`, { align: 'center' });
    doc.fontSize(7).fillColor('#888').text(`Hash du rapport (SHA-256) : ${reportHash}`, { align: 'center' });
    doc.moveDown(0.8).fillColor('#000');

    const drawRow = (values, y, bold) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7);
      let x = left;
      values.forEach((v, i) => {
        doc.text(String(v ?? ''), x, y, { width: cols[i].w - 4, height: ROW_H, lineBreak: false, ellipsis: true });
        x += cols[i].w;
      });
    };
    const drawHeader = (y) => {
      drawRow(cols.map((c) => c.title), y, true);
      doc.moveTo(left, y + ROW_H - 3).lineTo(right, y + ROW_H - 3).strokeColor('#333').stroke();
      return y + ROW_H;
    };

    let y = drawHeader(doc.y);
    for (const e of entries) {
      if (y + ROW_H > bottom) { doc.addPage(); y = drawHeader(doc.page.margins.top); }
      drawRow([
        e.timestamp ? e.timestamp.replace('T', ' ').slice(0, 19) : '',
        e.action,
        e.target,
        e.user || e.fabricIdentity,
        detailsText(e.details),
        e.txId,
      ], y, false);
      y += ROW_H;
    }
    doc.end();
  } catch (err) {
    handleError(err, res, next);
  }
});

module.exports = router;
