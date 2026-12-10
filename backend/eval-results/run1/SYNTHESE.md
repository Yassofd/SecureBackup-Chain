# Synthèse du run complet (run1) — 10 décembre 2026

Instance dédiée `sbc-eval`, 3 organisations (3 orderers Raft, 3 pairs, 3 nœuds IPFS), code 5d5e322 + banc
d'évaluation + audit de restauration « fail-closed ». Machine unique : AMD EPYC, 4 vCPU, 7,7 Go de RAM,
Node 24.23.0, Docker 29.9.2, IPFS 0.43.2.
Les CSV de ce dossier sont les mesures brutes ; les valeurs ci-dessous en sont calculées. Heures en UTC.

## E1 — Performance (30 répétitions par taille et par mode, médianes en secondes)

| Taille | Sauvegarde sans registre | Sauvegarde avec registre | Restauration sans registre | Restauration avec registre |
|---|---|---|---|---|
| 1 Ko | 0,10 | 2,53 | 0,03 | 2,61 |
| 100 Ko | 0,13 | 2,59 | 0,03 | 2,50 |
| 1 Mo | 0,34 | 3,09 | 0,09 | 2,64 |
| 10 Mo | 1,32 | 3,91 | 0,54 | 2,87 |
| 100 Mo | 9,69 | 12,52 | 4,37 | 6,56 |

- Surcoût du registre : environ 2,4 à 2,8 s par sauvegarde et 2,2 à 2,6 s par restauration (écart des médianes).
- L'essentiel vient des écritures : inscription 2,35 à 2,77 s, audit de lecture 2,33 à 2,44 s.
  La signature ML-DSA-87 prend 26 à 86 ms et sa vérification moins de 10 ms.
- Toutes les restaurations sont intègres.
- Le délai de bloc (BatchTimeout) est une cause probable de ces ~2,4 s ; il n'a pas été isolé par une mesure.

## E2 — Intégrité (50 échantillons)

| Famille | Cas altérés mesurés | Détectés | Témoins | Faux positifs |
|---|---|---|---|---|
| Fichier restauré (empreinte du registre) | 298 | 298 | 50 | 0 |
| Chiffré stocké (authentification AEAD) | 250 | 250 | 50 | 0 |

Deux cas `bitflip` (échantillons 34 et 50) n'ont pas été mesurés : la transaction de vérification a été
rejetée en `MVCC_READ_CONFLICT`. Ils ne comptent ni comme détectés ni comme manqués.

## E4 — Inaltérabilité de l'audit (10 échantillons)

| Test | Résultat |
|---|---|
| T1 réécriture par le chaincode | refusée 10/10 |
| T2 ajout d'une entrée | original inchangé 10/10 |
| T3 falsification CouchDB d'org1 (audit) | seul le pair d'org1 diverge, 10/10 |
| T4 falsification CouchDB d'org1 (métadonnées) | signature invalide sur org1, valide sur org2 et org3, 10/10 |
| T4 après restauration | original et signature valide sur les trois pairs, 10/10 |

T4 exige un redémarrage du pair après la falsification : sans lui, le pair sert son cache d'état
(c'est l'explication probable de l'essai précédent, non concluant). T3 et T4 montrent une détection
**par comparaison entre pairs ou par signature**, pas un empêchement de la falsification.

## E3 — Disponibilité (20 restaurations et 5 sauvegardes par scénario)

| Scénario | Restaurations | Sauvegardes | Restauration médiane / max | Première écriture réussie après la panne |
|---|---|---|---|---|
| S0 sans panne | 20/20 | 5/5 | 3,0 / 4,0 s | 2,2 s |
| S1 nœud IPFS | 20/20 | 5/5 | 3,1 / 5,8 s | 3,1 s |
| S2F orderer suiveur | 20/20 | 5/5 | 2,7 / 16,9 s | 24,6 s |
| S2L orderer leader | **18/20** | 5/5 | 6,0 / 25,6 s | 40,9 s |
| S3 deux orderers sur trois | **0/20** | 0/5 | — | aucune en 104 s |
| S4 pair d'org1 | 20/20 | 5/5 | 2,5 / 3,4 s | 5,4 s |

Après redémarrage, les restaurations et sauvegardes réussissent toutes dans chaque scénario.
Après S3, la première écriture n'a réussi que 76 s après le redémarrage (10 tentatives).

En S3, la donnée reste lisible (20/20 en `restore_data_only`), mais c'est un diagnostic : la route de
production refuse le téléchargement (503) puisque l'audit ne peut pas être écrit. C'est la conséquence
directe du choix « fail-closed ».

### Instabilité Raft observée

Avec un seul orderer arrêté, le cluster restant ne garde pas toujours un leader stable.

- S2F (seul org2 arrêté) : le suiveur org3 perd le leader org1 à six reprises entre 17:04:15 et 17:06:21,
  alors qu'org1 reste leader de son point de vue.
- S2L (seul org1 arrêté) : élections répétées entre org2 et org3 de 17:08 à 17:12 ; org2 se retire une
  fois faute de quorum (`quorum is not active`, 17:11:58).
- La cause n'est pas identifiée. Pistes non testées : résolution DNS du conteneur arrêté sur un hôte
  unique, charge de la machine, réglages `TickInterval` / `ElectionTick`.

Le critère « S1 et S2 : 100 % de restaurations » est donc atteint pour S1 et S2F, **pas pour S2L**.
Ne pas écrire que la perte d'un orderer est transparente.

## Limites à mentionner dans le mémoire

- Un seul hôte et un seul run : les délais ne valent pas pour un déploiement multi-machines.
- Les délais d'E3 incluent les temps d'attente du SDK (connexion à un orderer éteint, 30 s d'attente de
  confirmation), pas seulement l'élection Raft.
- E3 ne compte que 5 sauvegardes par scénario.

## Fichiers

- `e1_performance.csv`, `e2_integrity.csv`, `e3_availability.csv`, `e3_events.csv`, `e4_audit.csv`
- `e*_environment.json` : environnement de test
- `orderer_logs/` : journaux Docker des trois orderers pendant E3 (16:58 à 17:29)
- `journaux_scripts/` : sorties des quatre scripts et chronologie du run
- `../essai-reduit/` : essai préalable d'E3 et E4, à ne pas mélanger avec ce run
