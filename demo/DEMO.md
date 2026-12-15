# Démonstration en direct (environ 10 minutes)

Fil conducteur à annoncer au jury :
**« Je protège un contrat, je prouve qu'il est chiffré, je le falsifie, je le perds, je le récupère, puis je casse une partie du réseau. »**

## La veille

- Faire une répétition complète, panne comprise.
- Vérifier que les 3 orderers et les 3 nœuds IPFS tournent (`docker ps`).
- Vérifier l'espace disque (`df -h /`).
- Enregistrer une vidéo de la répétition : c'est le plan de secours.

## 10 minutes avant

```bash
cd /etc/blockchainapp/SecureBackup-Chain/demo
./00-connexion.sh          # email, mot de passe, code MFA (hors de la vue du jury)
curl -sk https://localhost:8443/api/health
```

Ouvrir aussi l'application dans le navigateur, déjà connectée, et agrandir la police du terminal.

## Déroulé

| # | Script | Ce que le jury voit | Ce que vous dites |
|---|--------|--------------------|-------------------|
| 1 | `./01-infrastructure.sh` | Les nœuds de plusieurs organisations, leur santé, le chef Raft | « Aucune organisation ne détient seule le registre. » |
| 2 | `./02-sauvegarde.sh` | Le contrat en clair, son empreinte, puis CID et transaction | « Le fichier est chiffré avant de quitter le serveur ; la blockchain ne garde que ses métadonnées. » |
| 3 | `./03-chiffrement-ipfs.sh` | Des octets illisibles, épinglés sur 3 pairs | « Voler un nœud de stockage ne donne pas le contenu. » |
| 4 | `./04-registre.sh` | L'entrée du ledger et la signature ML-DSA-87 | « La signature résiste aux attaques quantiques connues et détecte toute modification des métadonnées. » |
| 5 | `./05-integrite.sh` | Fichier intègre, puis un chiffre changé : altéré | « Un seul caractère suffit à changer toute l'empreinte. » |
| 6 | `./06-restauration.sh` | Original supprimé, restauré à l'identique | « La lecture est elle aussi inscrite à l'audit. » |
| 7 | `./07-audit.sh` | L'historique complet de ce qui vient de se passer | « Le registre s'écrit par ajout : on ne réécrit pas le passé. » |
| 8 | `./08-tls.sh` | TLS 1.3, `X25519MLKEM768`, TLS 1.2 refusé | « Le transport est lui aussi préparé au post-quantique. » |
| 9 | `./09-panne.sh` | Un orderer et un nœud IPFS coupés, le service continue | « La perte d'une organisation n'arrête pas les sauvegardes. » |

`./demo.sh` enchaîne les étapes 1 à 8. `AVEC_PANNE=1 ./demo.sh` ajoute la 9.

Entre les étapes 5 et 7, montrer les mêmes résultats dans l'interface web (« Vérifier » et « Audit »).

## En cas de problème

| Problème | Réaction |
|----------|----------|
| `HTTP 401` ou « Session expirée » | `./00-connexion.sh` |
| `HTTP 429` | Trop de requêtes : attendre, ne pas relancer en boucle |
| La panne ne se passe pas comme prévu | `./99-remise-en-etat.sh`, puis expliquer (élection Raft) ou montrer la vidéo |
| Plus rien ne répond | Passer à la vidéo de secours |

## Après la démonstration

```bash
./99-remise-en-etat.sh     # relance les nœuds et efface la session
```

Les sauvegardes de démonstration restent inscrites sur le ledger : c'est le principe du registre.

## Questions probables du jury (répondre franchement)

- **« Et si le nœud 1 tombe ? »** L'API dépend du nœud 1 : la bascule automatique n'est pas encore réalisée. La démonstration coupe une autre organisation.
- **« Tout est-il post-quantique ? »** Non. La signature des sauvegardes et le transport web le sont ; Fabric (ECDSA P-256) et SSH ne le sont pas encore.
- **« Tout tourne-t-il sur une seule machine ? »** Pour cette démonstration, oui : la panne simulée est celle de conteneurs, pas d'un site.
- **« Qui est l'acteur d'une vérification dans l'audit ? »** L'identité Fabric de l'organisation, et non l'utilisateur de l'application.
- **« Le consensus est-il toujours stable ? »** Une instabilité Raft a été observée pendant les essais ; en citer les conditions telles que décrites au chapitre 5.
