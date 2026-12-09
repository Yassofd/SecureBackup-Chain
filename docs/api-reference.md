# Référence de l'API

API REST du backend (`backend/src/app.js`), servie sous `/api`. En production, elle est exposée par le frontend nginx (port 80) qui relaie `/api` vers le backend (port 3000, non publié).

## Conventions

- **Authentification** : en-tête `Authorization: Bearer <accessToken>`. Le jeton JWT (`{ sub, email, role }`) expire après 15 min ; on le renouvelle avec `POST /api/auth/refresh`.
- **Rôles** : `admin`, `responsable`, `auditeur`. Un `responsable` ne voit et ne manipule que ses propres sauvegardes.
- **Réponses d'erreur** : `{ "error": "message" }` avec `400` (entrée invalide), `401` (jeton absent ou invalide), `403` (rôle insuffisant), `404`, `413` (archive trop grande), `503` (système non initialisé).
- **Initialisation** : tant que l'assistant `/setup` n'a pas été terminé, toutes les routes sauf `/api/setup` et `/api/health` renvoient `503`.
- **Limites de débit** : 500 requêtes / 15 min par IP au total ; 20 / 15 min sur `/api/auth/login`.

Légende de la colonne « Accès » : **public** (sans jeton), **connecté** (tout rôle), ou la liste des rôles autorisés.

## Santé et installation

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/api/health` | public | État de Fabric, IPFS et de la base : `{ fabric, ipfs, database }` (`ok`/`error`), toujours `200` |
| GET | `/api/setup/status` | public | Système initialisé ou non |
| GET | `/api/setup/wizard` | public | Données de l'assistant d'installation |
| GET | `/api/setup/connectivity` | public | Test de connectivité des services |
| GET | `/api/setup/connectivity/stream` | public | Idem, en flux SSE |
| GET | `/api/setup/download/node/:n` | public | Paquet d'installation du nœud `n` |
| POST | `/api/setup/test-server` | public | Teste un serveur distant |
| POST | `/api/setup/initialize` | public | Termine l'initialisation (crée l'administrateur) |

## Authentification et utilisateurs — `/api/auth`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| POST | `/login` | public | `{ email, password, mfaToken? }` → `{ accessToken, refreshToken, user }`, ou `{ mfaRequired: true }` si le MFA est actif et `mfaToken` absent |
| POST | `/refresh` | public | `{ refreshToken }` → nouveaux jetons |
| POST | `/logout` | connecté | Révoque le refresh token |
| GET | `/me` | connecté | Profil courant |
| PATCH | `/change-password` | connecté | Change le mot de passe |
| POST | `/mfa/enable` | connecté | Génère le secret TOTP et le QR code |
| POST | `/mfa/confirm` | connecté | Active le MFA avec un code TOTP |
| POST | `/mfa/disable` | connecté | Désactive le MFA |
| POST | `/register` | admin | Crée un utilisateur `{ email, password, role }` |
| GET | `/users` | admin | Liste des utilisateurs |
| PATCH | `/users/:id` | admin | Modifie un utilisateur (rôle, …) |
| DELETE | `/users/:id` | admin | Supprime un utilisateur |

## Sauvegardes — `/api/backups`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/` | connecté | Liste des sauvegardes (ledger), ordre chronologique |
| GET | `/:id` | connecté | Métadonnées d'une sauvegarde + `pqSignature` (`valid` / `invalid` / `unsigned`, ML-DSA-87) |
| GET | `/pq-public-keys` | connecté | Clés publiques ML-DSA-87 (PEM) pour vérification externe |
| GET | `/:id/pq-signature` | connecté | Signature ML-DSA-87 brute + message canonique signé (base64) |
| POST | `/` | admin, responsable | Upload `multipart/form-data` (champ `file`) : chiffrement SBC2 en flux, envoi IPFS, enregistrement Fabric → `201 { backupId, cid, txId }` |
| POST | `/chunks/:uploadId` | admin, responsable | Upload par morceaux pour gros fichiers (en-têtes `x-chunk-index`, `x-total-chunks`, `x-filename`, `x-mime-type`) |
| GET | `/:id/download` | admin, responsable | Télécharge et déchiffre le fichier (audit `BACKUP_READ`) ; `422` si la signature ML-DSA-87 ne correspond pas au ledger |
| POST | `/:id/verify` | connecté | Vérifie l'intégrité d'un fichier local (champ `file`) → `{ backupId, valid }` |
| POST | `/remote` | admin, responsable | Sauvegarde depuis un serveur SSH |
| POST | `/sftp-remote` | admin, responsable | Sauvegarde depuis un serveur SFTP |
| POST | `/:id/restore-remote` | admin, responsable | Restaure vers un serveur SSH |
| POST | `/:id/restore-sftp` | admin, responsable | Restaure vers un serveur SFTP |

## Serveurs distants — `/api/ssh-servers` et `/api/sftp-servers`

Les deux carnets d'adresses ont les mêmes routes. Les identifiants sont chiffrés au repos avec `MASTER_KEY`.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/` | connecté | Liste des serveurs |
| POST | `/` | admin, responsable | Ajoute un serveur (mot de passe ou clé) |
| PUT | `/:id` | admin, responsable | Modifie un serveur |
| DELETE | `/:id` | admin, responsable | Supprime un serveur |
| POST | `/:id/test` | admin, responsable | Teste la connexion |

## Planifications — `/api/schedules`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/` | connecté | Liste des planifications |
| GET | `/active-runs` | connecté | Exécutions en cours (progression) |
| GET | `/:id/history` | connecté | Historique des exécutions |
| POST | `/` | admin, responsable | Crée une planification (cron, SSH/SFTP, chemin) |
| PUT | `/:id` | admin, responsable | Modifie une planification |
| DELETE | `/:id` | admin, responsable | Supprime une planification |
| POST | `/:id/pause` · `/:id/resume` | admin, responsable | Suspend / reprend la planification |
| POST | `/:id/run-now` | admin, responsable | Lance une exécution immédiate |
| POST | `/runs/:runId/pause` · `/runs/:runId/resume` | admin, responsable | Suspend / reprend une exécution |
| DELETE | `/runs/:runId` | admin, responsable | Annule une exécution |

## Audit — `/api/audit`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/` | connecté | Entrées d'audit du ledger. Filtres : `action`, `actor` (email ou identité Fabric), `from`, `to` (ISO 8601), `page`, `limit` (≤ 500) |
| GET | `/export` | connecté | Export `?format=csv` ou `?format=pdf`, mêmes filtres |

## Notifications — `/api/notifications`

Chaque utilisateur ne voit que ses propres notifications.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/` | connecté | Notifications et `unreadCount` |
| PATCH | `/:id/read` | connecté | Marque comme lue |
| PATCH | `/read-all` | connecté | Marque tout comme lu |
| DELETE | `/:id` | connecté | Supprime une notification |

## Réseau et supervision — `/api/network`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/topology` | connecté | Nœuds (peers, orderers, CA, CouchDB, IPFS, chaincode), statut et leader Raft |
| GET | `/health` | connecté | Synthèse `{ status, total, online, offline, degraded }` |
| GET | `/metrics` | connecté | Métriques hôte et services (CPU, RAM, disque, latences Fabric/IPFS, req/min), historique 30 min |
| GET | `/nodes/:id` | connecté | Détail d'un nœud |
| GET | `/nodes/:id/logs` | connecté | Logs Docker du nœud (`?lines=1..1000`) |

## Déploiement multi-org — `/api/deployment`

Déploiement mono-hôte : chaque organisation tourne dans ses propres conteneurs Docker sur la même machine.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/nodes` | connecté | Organisations déployées |
| GET | `/steps` | connecté | Étapes du déploiement |
| POST | `/nodes` | admin | Déploie l'organisation suivante → `{ jobId, orgNum, nodeId }` |
| GET | `/jobs/:id` · `/jobs/:id/stream` | connecté | Suivi d'un déploiement (JSON ou SSE) |
| DELETE | `/nodes/:id` | admin | Arrête et supprime une organisation |
| POST | `/org/:orgNum/stop` · `/org/:orgNum/start` | admin | Arrête / redémarre les conteneurs d'une organisation |
| GET | `/init-network/stream` | admin | Initialisation du réseau (SSE) |

## Administration — `/api/admin` (admin uniquement)

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/export-config` | Archive chiffrée `.tar.gz.enc` (base PostgreSQL, wallet, dernier snapshot du ledger) |
| POST | `/import-config` | Restaure une archive (corps brut `application/octet-stream`, 512 Mo max) |
| POST | `/snapshot` | Lance un snapshot (base + ledger) |
| GET | `/snapshots` | Liste des snapshots |
