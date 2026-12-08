'use strict';
const nodeCrypto = require('crypto');
const { encryptAES, decryptAES, createEncryptStream, sha256, detectFormat } = require('../src/services/crypto');

const KEY = nodeCrypto.randomBytes(32).toString('hex');
const OTHER_KEY = nodeCrypto.randomBytes(32).toString('hex');
const MIB = 1 << 20;

async function collect(asyncIterable) {
  const parts = [];
  for await (const p of asyncIterable) parts.push(p);
  return Buffer.concat(parts);
}

async function* chunked(buffer, size) {
  for (let i = 0; i < buffer.length; i += size) yield buffer.subarray(i, i + size);
}

function legacyCbc(buffer, hexKey) {
  const iv = nodeCrypto.randomBytes(16);
  const c = nodeCrypto.createCipheriv('aes-256-cbc', Buffer.from(hexKey, 'hex'), iv);
  return Buffer.concat([iv, c.update(buffer), c.final()]);
}

describe('crypto SBC2 (AES-256-GCM segmenté + HKDF)', () => {
  const sizes = [0, 1, 1000, MIB - 1, MIB, MIB + 1, 3 * MIB + 17];

  it.each(sizes)('aller-retour buffer — %i octets', (n) => {
    const plain = nodeCrypto.randomBytes(n);
    const enc = encryptAES(plain, KEY);
    expect(enc.subarray(0, 4).toString()).toBe('SBC2');
    expect(decryptAES(enc, KEY).equals(plain)).toBe(true);
  });

  it.each(sizes)('aller-retour streaming + hash/taille du clair — %i octets', async (n) => {
    const plain = nodeCrypto.randomBytes(n);
    const { stream, getHash, getSize } = createEncryptStream(chunked(plain, 65536 + 3), KEY);
    const enc = await collect(stream);
    expect(getHash()).toBe(sha256(plain));
    expect(getSize()).toBe(n);
    expect(decryptAES(enc, KEY).equals(plain)).toBe(true);
  });

  it('chiffre différemment le même fichier (sel + nonce aléatoires)', () => {
    const plain = Buffer.from('même contenu');
    expect(encryptAES(plain, KEY).equals(encryptAES(plain, KEY))).toBe(false);
  });

  it('rejette une mauvaise clé', () => {
    const enc = encryptAES(Buffer.from('secret'), KEY);
    expect(() => decryptAES(enc, OTHER_KEY)).toThrow();
  });

  it('détecte la modification d\'un octet (ransomware / corruption)', () => {
    const enc = encryptAES(nodeCrypto.randomBytes(2 * MIB), KEY);
    for (const pos of [10, 60, MIB, enc.length - 1]) {
      const bad = Buffer.from(enc);
      bad[pos] ^= 0x01;
      expect(() => decryptAES(bad, KEY)).toThrow();
    }
  });

  it('détecte la troncature au dernier segment complet', () => {
    const enc = encryptAES(nodeCrypto.randomBytes(2 * MIB + 5), KEY);
    const truncated = enc.subarray(0, 47 + 2 * (MIB + 16));
    expect(() => decryptAES(truncated, KEY)).toThrow();
  });

  it('détecte la permutation de deux segments', () => {
    const enc = encryptAES(nodeCrypto.randomBytes(3 * MIB), KEY);
    const seg = MIB + 16;
    const h = enc.subarray(0, 47);
    const s0 = enc.subarray(47, 47 + seg);
    const s1 = enc.subarray(47 + seg, 47 + 2 * seg);
    const rest = enc.subarray(47 + 2 * seg);
    expect(() => decryptAES(Buffer.concat([h, s1, s0, rest]), KEY)).toThrow();
  });

  it('déchiffre toujours les sauvegardes historiques AES-256-CBC', () => {
    const plain = nodeCrypto.randomBytes(5000);
    const old = legacyCbc(plain, KEY);
    expect(detectFormat(old)).toMatch(/legacy/);
    expect(decryptAES(old, KEY).equals(plain)).toBe(true);
  });
});
