#!/bin/bash
# Arrête un orderer et un nœud IPFS (jamais le nœud 1), sauvegarde, puis les redémarre.
cd "$(dirname "$0")"; . ./lib.sh
titre "9. Panne d'une organisation : le service continue"
ORD="${ORD:-orderer.org3.example.com}"; IPFS="${IPFS:-ipfs2}"
for c in "$ORD" "$IPFS"; do docker ps --format '{{.Names}}' | grep -qx "$c" || { echec "$c n'est pas démarré"; exit 1; }; done
[[ $(docker ps --format '{{.Names}}' | grep -c '^orderer\.') -ge 3 ]] || { echec "Il faut 3 orderers démarrés pour garder le quorum"; exit 1; }
api /backups >/dev/null   # vérifie la session avant de couper quoi que ce soit
relancer() { etape "Redémarrage de $ORD et $IPFS"; docker start "$ORD" "$IPFS" >/dev/null && ok "Nœuds relancés"; }
trap relancer EXIT        # relancés même en cas d'erreur ou de Ctrl+C
etape "On coupe $ORD et $IPFS"
montre "docker stop $ORD $IPFS"
docker stop "$ORD" "$IPFS" >/dev/null
docker ps -a --format '{{.Names}}\t{{.Status}}' | grep -E "^($ORD|$IPFS)"$'\t'
pause
etape "Nouvelle sauvegarde pendant la panne"
F="$ETAT/pendant-la-panne.txt"; date > "$F"
for essai in 1 2 3; do
  if REP=$(api /backups -F "file=@$F;type=text/plain" --max-time 60); then jq . <<<"$REP"; ok "Transaction validée malgré la panne (quorum Raft 2 sur 3)"; break; fi
  echo "Élection Raft en cours, nouvel essai ($essai/3)…"; sleep 5
done
pause
etape "Restauration pendant la panne (document de l'étape 2)"
if [[ -f $ETAT/id ]]; then api "/backups/$(cat "$ETAT/id")/download" --max-time 60; echo; ok "Fichier toujours disponible"; fi
pause
