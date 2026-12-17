#!/usr/bin/env bash
# Banc d'évaluation E1 à E4 (voir backend/scripts/eval/README.md).
#   make bench           essai réduit (quelques minutes)
#   make bench FULL=1    protocole complet du mémoire (long)
# E3 ARRÊTE des conteneurs, et les sauvegardes de test restent sur le ledger :
# à lancer sur une instance dédiée aux mesures, pas sur des données réelles.
set -uo pipefail
cd "$(dirname "$0")/.."
FULL="${FULL:-}"
B=securebackup-backend
RUN="${EVAL_RUN_ID:-run-$(date +%Y%m%d-%H%M%S)}"

docker ps --format '{{.Names}}' | grep -qx "$B" || { echo "  ✗ $B n'est pas démarré (make start)"; exit 1; }
ORDERERS=$(docker ps --format '{{.Names}}' | grep -E '^orderer\.org[0-9]+\.example\.com$' | sort -V | paste -sd, -)
N=$(echo "$ORDERERS" | tr , '\n' | grep -c .)

if [ -n "$FULL" ]; then
  E1="--sizes=1KB,100KB,1MB,10MB,100MB --reps=30 --warmup=3"; E2="--n=50 --size=2.5MB"; E4="--n=10"; E3="--k=20"
else
  E1="--sizes=1KB,1MB --reps=3 --warmup=1"; E2="--n=5 --size=2.5MB"; E4="--n=2"; E3="--k=3"
fi

echo "  Run $RUN — $N orderer(s) actif(s) — $([ -n "$FULL" ] && echo 'protocole complet' || echo 'essai réduit')"
echo "  ⚠ Des sauvegardes de test seront écrites et des conteneurs arrêtés puis relancés."
read -rp "  Tapez 'CONFIRMER' pour lancer : " CONFIRM
[ "$CONFIRM" = "CONFIRMER" ] || { echo "  Annulé."; exit 1; }

failed=""
run() {
  local script=$1; shift
  echo "  → $script $*"
  docker exec -e EVAL_RUN_ID="$RUN" "$B" node "scripts/eval/$script" "$@" || failed="$failed $script"
}
run e1-performance.js $E1
run e2-integrity.js $E2
if [ "$N" -ge 3 ]; then
  run e4-audit-tamper.js $E4
  # En dernier : il arrête des conteneurs
  run e3-availability.js $E3 --orderers="$ORDERERS" --scenarios=S0,S1,S2F,S2L,S3,S4
else
  echo "  ⓘ E3 et E4 ignorés : il faut au moins 3 organisations (page Déploiement)."
fi

mkdir -p "backend/eval-results/$RUN"
docker cp "$B:/securebackup/backend/eval-results/$RUN/." "backend/eval-results/$RUN/" || failed="$failed copie"
echo "  Résultats : backend/eval-results/$RUN/"
[ -z "$failed" ] || { echo "  ⚠ En échec :$failed"; exit 1; }
echo "  ✓ Banc terminé"
