#!/bin/bash
# Filet de sécurité : relance les nœuds, puis (après la démo) efface la session.
cd "$(dirname "$0")"; . ./lib.sh
arretes=$(docker ps -a --filter status=exited --format '{{.Names}}' | grep -xE 'orderer\.org[0-9]\.example\.com|ipfs[0-9]' || true)
[[ -z $arretes ]] || docker start $arretes
curl -sk "$BASE/api/health"; echo
command rm -rf "$ETAT"; ok "Session de démonstration effacée"
