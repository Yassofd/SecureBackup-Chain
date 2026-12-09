'use strict';
// Variables lues par config/env au premier require : à définir avant de charger l'app.
process.env.MASTER_KEY = 'a839c23c58aa888b60e4aababa00746368205eae8c0ecb86917e3334a574deaf';
process.env.JWT_SECRET = 'test-jwt-secret';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../src/services/fabric', () => ({
  submitTransaction: jest.fn(),
  evaluateTransaction: jest.fn(),
  healthCheck: jest.fn().mockResolvedValue(undefined),
  disconnect: jest.fn(),
}));

jest.mock('../src/services/ipfs', () => ({
  version: jest.fn().mockResolvedValue({ Version: '0.41.0' }),
  // L'upload envoie le flux chiffré en streaming : on le consomme comme le ferait IPFS.
  addFromAsyncIterable: jest.fn(async (iterable) => {
    // eslint-disable-next-line no-unused-vars
    for await (const _chunk of iterable) { /* consommation */ }
    return 'QmTestCid123';
  }),
  cat: jest.fn(),
}));

jest.mock('../src/services/db', () => ({
  $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  backupOwnership: {
    create: jest.fn().mockResolvedValue({}),
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('../src/services/notifications', () => ({
  notify: jest.fn(),
  notifyAdmins: jest.fn(),
}));

// Le système est considéré comme initialisé (sinon toutes les routes renvoient 503).
jest.mock('../src/middleware/require-initialized', () => ({
  requireInitialized: (req, res, next) => next(),
  isInitialized: () => true,
  getConfig: () => ({}),
}));

const fabric = require('../src/services/fabric');
const ipfs = require('../src/services/ipfs');
const db = require('../src/services/db');
const { encryptAES, sha256 } = require('../src/services/crypto');
const app = require('../src/app');

const token = (role, sub = `user-${role}`) =>
  `Bearer ${jwt.sign({ sub, email: `${role}@test.local`, role }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;
const ADMIN = token('admin');
const RESPONSABLE = token('responsable');
const AUDITEUR = token('auditeur');

beforeEach(() => jest.clearAllMocks());

describe('GET /api/health', () => {
  it('returns all components ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ fabric: 'ok', ipfs: 'ok', database: 'ok' });
  });

  it('reports fabric error (still 200 for install.sh)', async () => {
    fabric.healthCheck.mockRejectedValueOnce(new Error('down'));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ fabric: 'error', ipfs: 'ok', database: 'ok' });
  });
});

describe('Authentification et rôles', () => {
  it('rejects requests without token (401)', async () => {
    const res = await request(app).get('/api/backups');
    expect(res.status).toBe(401);
  });

  it('rejects an invalid token (401)', async () => {
    const res = await request(app).get('/api/backups').set('Authorization', 'Bearer pas-un-jwt');
    expect(res.status).toBe(401);
  });

  it('forbids upload for auditeur (403)', async () => {
    const res = await request(app).post('/api/backups').set('Authorization', AUDITEUR)
      .attach('file', Buffer.from('x'), 'x.txt');
    expect(res.status).toBe(403);
    expect(fabric.submitTransaction).not.toHaveBeenCalled();
  });

  it('forbids download for auditeur (403)', async () => {
    const res = await request(app).get('/api/backups/b001/download').set('Authorization', AUDITEUR);
    expect(res.status).toBe(403);
  });
});

describe('POST /api/backups', () => {
  it('returns 400 when not multipart', async () => {
    const res = await request(app).post('/api/backups').set('Authorization', ADMIN);
    expect(res.status).toBe(400);
  });

  it('encrypts, uploads to IPFS, registers on Fabric and records ownership', async () => {
    const fileContent = Buffer.from('hello world');
    fabric.submitTransaction.mockImplementationOnce(async (fn, backupId, cid) => ({ backupId, cid, txId: 'tx-abc' }));

    const res = await request(app).post('/api/backups').set('Authorization', ADMIN)
      .attach('file', fileContent, 'hello.txt');

    expect(res.status).toBe(201);
    expect(res.body.cid).toBe('QmTestCid123');
    expect(res.body.txId).toBe('tx-abc');
    expect(ipfs.addFromAsyncIterable).toHaveBeenCalled();
    expect(fabric.submitTransaction).toHaveBeenCalledWith(
      'registerBackup',
      expect.any(String),
      'QmTestCid123',
      'hello.txt',
      sha256(fileContent),
      String(fileContent.length),
      expect.any(String),
    );
    expect(db.backupOwnership.create).toHaveBeenCalledWith({
      data: { backupId: res.body.backupId, userId: 'user-admin' },
    });
  });
});

describe('GET /api/backups', () => {
  it('filters the list to owned backups for responsable', async () => {
    fabric.evaluateTransaction.mockResolvedValueOnce([
      { backupId: 'mine', timestamp: '2026-01-02' },
      { backupId: 'other', timestamp: '2026-01-01' },
    ]);
    db.backupOwnership.findMany.mockResolvedValueOnce([{ backupId: 'mine' }]);

    const res = await request(app).get('/api/backups').set('Authorization', RESPONSABLE);
    expect(res.status).toBe(200);
    expect(res.body.map((b) => b.backupId)).toEqual(['mine']);
  });
});

describe('GET /api/backups/:id', () => {
  it('returns backup from Fabric', async () => {
    const entry = { backupId: 'b001', cid: 'QmTestCid123', fileName: 'hello.txt' };
    fabric.evaluateTransaction.mockResolvedValueOnce(entry);

    const res = await request(app).get('/api/backups/b001').set('Authorization', ADMIN);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(entry);
  });

  it('returns 404 when backup not found', async () => {
    fabric.evaluateTransaction.mockRejectedValueOnce(new Error('Sauvegarde b999 introuvable'));
    const res = await request(app).get('/api/backups/b999').set('Authorization', ADMIN);
    expect(res.status).toBe(404);
  });

  it('returns 403 to a responsable who does not own the backup', async () => {
    db.backupOwnership.findFirst.mockResolvedValueOnce(null);
    const res = await request(app).get('/api/backups/b001').set('Authorization', RESPONSABLE);
    expect(res.status).toBe(403);
    expect(fabric.evaluateTransaction).not.toHaveBeenCalled();
  });
});

describe('GET /api/backups/:id/download', () => {
  it('decrypts and returns original file', async () => {
    const original = Buffer.from('secret content');
    const encrypted = encryptAES(original, process.env.MASTER_KEY);

    fabric.evaluateTransaction.mockResolvedValueOnce({
      backupId: 'b001',
      cid: 'QmTestCid123',
      fileName: 'secret.txt',
      mimeType: 'text/plain',
    });
    fabric.submitTransaction.mockResolvedValueOnce({}); // audit BACKUP_READ
    ipfs.cat.mockResolvedValueOnce(encrypted);

    const res = await request(app).get('/api/backups/b001/download').set('Authorization', ADMIN);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('secret.txt');
    expect(res.text).toBe(original.toString());
    expect(fabric.submitTransaction).toHaveBeenCalledWith('recordAuditEntry', 'BACKUP_READ', 'b001', expect.any(String));
  });
});

describe('POST /api/backups/:id/verify', () => {
  it('verifies integrity with correct file', async () => {
    fabric.submitTransaction.mockResolvedValueOnce({ backupId: 'b001', valid: true });
    const res = await request(app).post('/api/backups/b001/verify').set('Authorization', AUDITEUR)
      .attach('file', Buffer.from('hello world'), 'hello.txt');
    expect(res.status).toBe(200);
    expect(res.body.valid).toBe(true);
    expect(fabric.submitTransaction).toHaveBeenCalledWith('verifyIntegrity', 'b001', sha256(Buffer.from('hello world')));
  });

  it('returns 400 without file', async () => {
    const res = await request(app).post('/api/backups/b001/verify').set('Authorization', ADMIN);
    expect(res.status).toBe(400);
  });
});
