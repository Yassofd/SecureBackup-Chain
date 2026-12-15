#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "1. L'infrastructure : plusieurs organisations, plusieurs nœuds"
etape "Conteneurs du réseau (orderers, peers, stockage IPFS)"
montre docker ps
docker ps --format '{{.Names}}\t{{.Status}}' | grep -E '^(orderer|peer0|ipfs|cluster|couchdb|ca\.|backup-cc|securebackup)' | sort | column -t -s $'\t'
pause
etape "Santé de l'application"
montre "curl $BASE/api/health"
curl -sk "$BASE/api/health" | jq .
etape "Consensus Raft : dernier chef élu, vu par chaque orderer"
for o in $(docker ps --format '{{.Names}}' | grep '^orderer\.' | sort); do
  printf '%-28s %s\n' "$o" "$(docker logs "$o" 2>&1 | grep 'Raft leader changed' | tail -1 | grep -oE 'leader changed: [0-9]+ -> [0-9]+' || echo 'aucun changement journalisé')"
done
