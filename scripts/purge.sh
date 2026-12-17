#!/usr/bin/env bash
# Purge complète de SecureBackup-Chain : nœud 1 ET nœuds ajoutés (org2…orgN).
#   make purge          supprime (après confirmation)
#   make purge DRY=1    liste seulement ce qui serait supprimé
#
# Seules les ressources de ce projet sont visées : aucun « prune » Docker, les
# autres projets de l'hôte ne sont pas touchés. Le fichier .env est conservé.
set -uo pipefail
cd "$(dirname "$0")/.."
DRY="${DRY:-}"

label() { docker inspect -f "{{index .Config.Labels \"$2\"}}" "$1" 2>/dev/null; }

containers() {
  local id
  # Nœud 1 (compose racine)
  docker ps -a --filter label=com.docker.compose.project=securebackup --format '{{.Names}}'
  # Nœuds ajoutés : projet « network », nom trop générique pour s'y fier seul
  for id in $(docker ps -aq --filter label=com.docker.compose.project=network); do
    case "$(label "$id" com.docker.compose.project.config_files)" in
      *network/docker-compose*) docker inspect -f '{{.Name}}' "$id" | sed 's|^/||' ;;
    esac
  done
  # Chaincode recréé à la main par « make fix-chaincode » (sans label compose)
  docker ps -a --filter 'name=^backup-cc$' --format '{{.Names}}'
}

volumes() {
  docker volume ls -q | grep -E '^(securebackup_|network_(orderer|peer0|ipfs|cluster|couchdb))'
}

files() {
  ls -d network/docker-compose-node[2-9]*.yaml network/.env.node* network/.env \
        network/.chaincode-id network/crypto-config network/channel-artifacts \
        network/wallet backend/wallet backend/config/initialized.json 2>/dev/null
}

C=$(containers | sort -u)
V=$(volumes)
F=$(files)

echo "  Conteneurs :"; printf '%s\n' "${C:-(aucun)}" | sed 's/^/    /'
echo "  Volumes    :"; printf '%s\n' "${V:-(aucun)}" | sed 's/^/    /'
echo "  Fichiers   :"; printf '%s\n' "${F:-(aucun)}" | sed 's/^/    /'

if [ -n "$DRY" ]; then
  echo "  Simulation : rien n'a été supprimé."
  exit 0
fi

echo "  ⚠  Toutes les données (blockchain, fichiers, base) seront SUPPRIMÉES."
read -rp "  Tapez 'CONFIRMER' pour continuer : " CONFIRM
[ "$CONFIRM" = "CONFIRMER" ] || { echo "  Annulé."; exit 1; }

err=0
# -v retire aussi les volumes anonymes (données CouchDB, etc.)
for c in $C; do docker rm -f -v "$c" >/dev/null || err=1; done
docker compose down -v --remove-orphans >/dev/null 2>&1
for v in $(volumes); do docker volume rm "$v" >/dev/null || err=1; done
for f in $F; do rm -rf -- "$f" || err=1; done

# Réseaux : conservés s'ils servent encore à un autre projet (même arrêté)
for n in securebackup-net securebackup-fabric; do
  docker network inspect "$n" >/dev/null 2>&1 || continue
  others=$(docker ps -a --filter "network=$n" --format '{{.Names}}' | tr '\n' ' ')
  if [ -n "$others" ]; then
    echo "  ⓘ Réseau $n conservé, encore utilisé par : $others"
  else
    docker network rm "$n" >/dev/null || err=1
  fi
done

if [ "$err" = 0 ]; then
  echo "  ✓ Environnement purgé"
else
  echo "  ⚠ Purge incomplète — voir les erreurs ci-dessus"; exit 1
fi
