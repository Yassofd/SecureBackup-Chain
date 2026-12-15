#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "3. Sur IPFS : le fichier est chiffré et répliqué"
CID=$(lire cid 'Lancez ./02-sauvegarde.sh')
etape "Ce que contient réellement le stockage"
montre "docker exec ipfs0 ipfs cat $CID | head -c 128 | od"
docker exec ipfs0 ipfs cat "$CID" | head -c 128 | od -A d -t x1z -v
echo; if docker exec ipfs0 ipfs cat "$CID" | grep -aq 'CONFIDENTIEL'; then echec "Le texte en clair est visible"; else ok "Le mot « CONFIDENTIEL » est introuvable : en-tête SBC2 puis octets chiffrés"; fi
pause
etape "Réplication sur les pairs IPFS Cluster"
montre "docker exec cluster0 ipfs-cluster-ctl status $CID"
docker exec cluster0 ipfs-cluster-ctl status "$CID"
