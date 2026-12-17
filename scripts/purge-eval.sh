#!/usr/bin/env bash
# Supprime l'instance d'évaluation (projets Docker sbc-eval et sbc-eval-nodes).
#   make purge-eval          conteneurs, volumes et images de l'instance
#   make purge-eval DRY=1    liste seulement
#   make purge-eval ALL=1    supprime aussi son dossier (résultats bruts, PDF compris)
set -uo pipefail
DRY="${DRY:-}"; ALL="${ALL:-}"
DIR="${EVAL_DIR:-/etc/blockchainapp/sbc-eval}"

# Des conteneurs « prod-* » signifient que la production est mise de côté par l'instance d'évaluation
if docker ps -a --format '{{.Names}}' | grep -q '^prod-'; then
  echo "  ✗ La production est encore renommée (prod-*). Lancez d'abord $DIR/restore-production.sh"; exit 1
fi

C=$(for p in sbc-eval sbc-eval-nodes; do docker ps -a --filter "label=com.docker.compose.project=$p" --format '{{.Names}}'; done)
V=$(docker volume ls -q | grep -E '^sbc-eval(-nodes)?_')
I=$(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^sbc-eval-')

echo "  Conteneurs :"; printf '%s\n' "${C:-(aucun)}" | sed 's/^/    /'
echo "  Volumes    :"; printf '%s\n' "${V:-(aucun)}" | sed 's/^/    /'
echo "  Images     :"; printf '%s\n' "${I:-(aucune)}" | sed 's/^/    /'
if [ -n "$ALL" ] && [ -d "$DIR" ]; then echo "  Dossier    : $DIR"; fi
if [ -n "$DRY" ]; then echo "  Simulation : rien n'a été supprimé."; exit 0; fi

read -rp "  Tapez 'CONFIRMER' pour supprimer : " CONFIRM
[ "$CONFIRM" = "CONFIRMER" ] || { echo "  Annulé."; exit 1; }

err=0
for c in $C; do docker rm -f -v "$c" >/dev/null || err=1; done
for v in $V; do docker volume rm "$v" >/dev/null || err=1; done
for i in $I; do docker rmi "$i" >/dev/null || err=1; done
if [ -n "$ALL" ] && [ -d "$DIR" ]; then rm -rf -- "$DIR" || err=1; fi
[ "$err" = 0 ] && echo "  ✓ Instance d'évaluation supprimée" || { echo "  ⚠ Suppression incomplète"; exit 1; }
