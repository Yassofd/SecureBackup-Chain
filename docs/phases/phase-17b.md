# Étape 17b — Cryptographie post-quantique

**Objectif** : Protéger SecureBackup-Chain contre la menace quantique (« récolter maintenant, déchiffrer plus tard ») avec les algorithmes normalisés par le NIST en 2024.

**Prérequis** : Phase 17 et campagne de stabilisation terminées.

---

## Bilan par composant

| Composant | Algorithme | Résistant au quantique |
|---|---|---|
| Contenu des sauvegardes (SBC2) | AES-256-GCM, HKDF-SHA256, SHA-256 | ✅ (inchangé — Grover ne laisse que 128 bits effectifs) |
| Identifiants SSH, export de configuration | AES-256-GCM | ✅ (inchangé) |
| **Authenticité des sauvegardes** | **ML-DSA-87** (FIPS 204, niveau 5) | ✅ **nouveau** |
| **Navigateur ↔ nginx** | **TLS 1.3 + X25519MLKEM768** (FIPS 203 hybride) | ✅ **nouveau** |
| Fabric (TLS, signatures MSP) | ECDSA P-256 | ❌ dépend de Hyperledger Fabric |
| SSH vers serveurs distants | `ssh2` (pas de `mlkem768x25519`) | ❌ remplacé par MinIO TLS 1.3 en phase 21 |

## 1. Signature ML-DSA-87 des sauvegardes

- Service : `backend/src/services/pq-signature.js`.
- Message signé (canonique, JSON) : `["SBC-PQSIG-v1", backupId, cid, fileHash, fileSize, fileName, ownerMSP, timestamp, txId]` — uniquement les champs immuables de l'entrée du ledger.
- Signature créée juste après `registerBackup` (upload, upload par morceaux, SSH, SFTP, planifications). Un échec de signature ne fait pas échouer la sauvegarde (journalisé, rattrapé au démarrage).
- Clé : générée au premier usage, stockée dans `pq_signing_keys` ; clé privée PKCS#8 chiffrée AES-256-GCM par `MASTER_KEY` (HSM en phase 23). Identifiant = 16 premiers hex du SHA-256 de la clé publique SPKI.
- Vérification : `GET /api/backups/:id` (champ `pqSignature`), téléchargement et restaurations (`422` si invalide). Les sauvegardes sans signature restent accessibles (`unsigned`).
- Vérification externe : `GET /api/backups/pq-public-keys` (PEM) et `GET /api/backups/:id/pq-signature` (signature + message en base64), vérifiables avec OpenSSL ≥ 3.5 :

```bash
openssl pkeyutl -verify -pubin -inkey mldsa87.pem -rawin -in message.bin -sigfile signature.bin
```

## 2. HTTPS post-quantique (nginx)

- `frontend/nginx.conf` : TLS 1.3 uniquement, `ssl_ecdh_curve X25519MLKEM768:X25519:secp384r1`, HSTS, redirection 80 → HTTPS.
- Port public `HTTPS_PORT` (défaut **8443** : le 443 de l'hôte est déjà utilisé par un autre site).
- Certificat : `./certs/server.crt` + `server.key` (non commités). S'ils sont absents, un certificat auto-signé ECDSA P-384 est généré au démarrage (`frontend/docker-entrypoint.d/05-tls-cert.sh`). Pour la production, déposer un certificat émis par une AC.

## 3. Node 24 LTS

- `backend/Dockerfile` et l'étape de build du frontend passent de Node 18 (fin de vie) à Node 24 LTS (OpenSSL 3.5 : `ml-kem-*`, `ml-dsa-*`, `slh-dsa-*` natifs dans `crypto`).

## Validation

```bash
# Tests unitaires (Node 24)
npm test                       # 56 tests, dont 6 sur ML-DSA-87

# Échange de clés négocié
openssl s_client -connect localhost:8443 -groups X25519MLKEM768 </dev/null 2>/dev/null | grep -i "group"
```
