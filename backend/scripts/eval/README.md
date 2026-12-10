# Banc d'évaluation — chapitre 4 du mémoire

Quatre expériences, une par hypothèse. Chaque script écrit des **mesures brutes** (une ligne par
répétition) dans `backend/eval-results/<run>/`, plus un fichier `*_environment.json` qui décrit la
machine de test. Aucune moyenne n'est calculée par les scripts : l'analyse se fait sur les CSV.

## Protocole expérimental

| Exp. | Hypothèse | Procédure | Indicateurs | Critère de succès |
|---|---|---|---|---|
| E1 | Évaluation complémentaire : surcoût du registre | 5 tailles (1 Ko → 100 Mo) × 30 répétitions, chaîne de production complète (SBC2, `registerBackup`, signature ML-DSA-87, audit `BACKUP_READ`) vs architecture de référence sans Fabric ni signature, ordre tiré au hasard, nouveau fichier aléatoire à chaque mesure | Temps de chaque étape : chiffrement + IPFS, inscription, signature, lecture registre, vérification de signature, audit, lecture + déchiffrement, `verifyIntegrity` | Surcoût du registre quantifié (moyenne, médiane, p95, IC 95 %) ; 100 % de restaurations intègres |
| E2 | H1 : toute altération est détectée | n = 50 fichiers de 2,5 Mio (3 segments SBC2) × 7 traitements du fichier restauré + 6 traitements du chiffré stocké (bit, en-tête, troncature, suppression et permutation de segments) ; témoins non modifiés | Taux de détection, taux de faux positifs sur les témoins, couche de détection (`aead_auth` ou `ledger_hash`) | Détection = 100 %, faux positifs = 0 % |
| E3 | H3 (scénario S1, nœud IPFS) ; complémentaire (S2–S4, Fabric) | Arrêt de conteneurs : nœud IPFS, orderer suiveur, orderer leader, 2 orderers sur 3, pair d'org1 ; leader Raft journalisé avant chaque arrêt ; k = 20 restaurations et 5 sauvegardes par scénario, puis après redémarrage | Taux de réussite, durée par opération, nombre de répliques, délai jusqu'à la première écriture réussie | S1 et S2 : 100 % de restaurations ; S3 : écritures refusées (perte de quorum attendue) |
| E4 | H2 : toute falsification par une seule organisation est détectable | T1 réécriture via le chaincode ; T2 ajout d'entrée ; T3 falsification directe d'une entrée d'audit dans le CouchDB d'Org1 puis lecture sur chaque pair ; T4 falsification des métadonnées d'une sauvegarde, redémarrage du pair d'org1, vérification de la signature ML-DSA-87, restauration et second redémarrage | Refus de T1, original intact en T2, divergence entre pairs en T3, signature invalide sur le pair falsifié en T4 | T1/T2 : 100 % ; T3/T4 : falsification détectée |

## Prérequis

1. Stack démarrée (`make start`), chaincode déployé.
2. **Au moins 3 organisations déployées** (3 orderers Raft, 3 pairs, 3 nœuds IPFS Cluster) ;
   sans cela, E3 et E4-T3 ne peuvent pas tester la redondance.
3. Exécuter depuis le conteneur backend (il voit les noms DNS `peer0.org1.example.com`,
   `couchdb0`, `ipfs0`, et le socket Docker) :

```bash
docker compose exec backend sh
cd /securebackup/backend          # adapter au chemin du backend dans le conteneur
export EVAL_RUN_ID=run1           # même dossier de sortie pour les 4 expériences
node scripts/eval/e1-performance.js --sizes=1KB,100KB,1MB,10MB,100MB --reps=30 --warmup=3
node scripts/eval/e2-integrity.js  --n=50 --size=2.5MB
node scripts/eval/e4-audit-tamper.js --n=10
node scripts/eval/e3-availability.js --k=20 --scenarios=S0,S1,S2F,S2L,S3,S4   # en dernier : arrête des conteneurs
```

Puis copier les résultats sur l'hôte : `docker cp securebackup-backend:/securebackup/backend/eval-results ./eval-results`.

## Remarques sur la version actuelle du POC

- Les sauvegardes créées par le banc (fichiers `sbc-eval-*.bin`) apparaissent dans la liste
  des sauvegardes de l'administrateur : faire les mesures sur une instance dédiée.
- La signature ML-DSA-87 exige Node.js 24 (image `node:24-alpine`) ; le préflight signale
  si elle n'est pas disponible, et la colonne `pq_signed` de E1 l'indique pour chaque mesure.

## Conseils pour des mesures fiables

- Fermer les autres applications ; ne pas utiliser la machine pendant E1.
- Noter dans le mémoire les caractéristiques de `e1_environment.json` (CPU, RAM, versions).
- Si un run est interrompu, relancer avec un nouvel `EVAL_RUN_ID` plutôt que de mélanger les fichiers.
- E1 avec 100 Mo × 30 × 2 modes dure longtemps : commencer par `--reps=3` pour vérifier, puis lancer le run complet.
