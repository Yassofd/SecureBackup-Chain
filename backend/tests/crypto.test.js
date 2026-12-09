'use strict';
const nodeCrypto = require('crypto');
const { encryptAES, decryptAES, createEncryptStream, createDecryptStream, sha256, detectFormat } = require('../src/services/crypto');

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

describe('createDecryptStream (déchiffrement en flux)', () => {
  const decryptAll = async (cipher, key = KEY, chunk = 65536) => {
    const d = createDecryptStream(chunked(cipher, chunk), key);
    const plain = await collect(d.stream);
    return { plain, hash: d.getHash(), size: d.getSize() };
  };

  it.each([0, 1, MIB - 1, MIB, MIB + 1, 3 * MIB + 12345])('aller-retour SBC2 pour %i octets', async (n) => {
    const plain = nodeCrypto.randomBytes(n);
    const enc = await collect(createEncryptStream(chunked(plain, 70000), KEY).stream);
    for (const chunk of [1000, 65536, MIB + 7]) {
      const out = await decryptAll(enc, KEY, chunk);
      expect(out.plain.equals(plain)).toBe(true);
      expect(out.hash).toBe(sha256(plain));
      expect(out.size).toBe(n);
    }
  });

  it('détecte un octet altéré', async () => {
    const enc = encryptAES(nodeCrypto.randomBytes(2 * MIB), KEY);
    enc[enc.length - 100] ^= 0x01;
    await expect(decryptAll(enc)).rejects.toThrow();
  });

  it('détecte une troncature à une frontière de segment', async () => {
    const enc = encryptAES(nodeCrypto.randomBytes(2 * MIB + 10), KEY);
    const truncated = enc.subarray(0, 47 + 2 * (MIB + 16)); // dernier segment supprimé
    await expect(decryptAll(truncated)).rejects.toThrow();
  });

  it('refuse une mauvaise clé', async () => {
    const enc = encryptAES(Buffer.from('secret'), KEY);
    await expect(decryptAll(enc, OTHER_KEY)).rejects.toThrow();
  });

  it('déchiffre le format historique CBC en flux', async () => {
    const plain = nodeCrypto.randomBytes(MIB + 333);
    const out = await decryptAll(legacyCbc(plain, KEY), KEY, 4096);
    expect(out.plain.equals(plain)).toBe(true);
    expect(out.hash).toBe(sha256(plain));
  });
});

describe('decryptAES sans repli CBC', () => {
  it('lève une erreur pour un SBC2 altéré (jamais de données renvoyées)', () => {
    // Avec l'ancien repli CBC, ~1 essai sur 256 « réussissait » : on en teste 600.
    const plain = nodeCrypto.randomBytes(4096);
    for (let i = 0; i < 600; i++) {
      const enc = encryptAES(plain, KEY);
      enc[47 + (i % 4000)] ^= 0x01 + (i % 255);
      expect(() => decryptAES(enc, KEY)).toThrow();
    }
  });
});
