#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "7. Audit : tout ce qui vient de se passer est tracé"
ID=$(lire id 'Lancez ./02-sauvegarde.sh')
etape "Historique de la sauvegarde, lu sur le ledger"
api "/audit?target=$ID&limit=50" \
  | jq -r '["HORODATAGE","ACTION","ACTEUR","TRANSACTION"], (.entries[] | [(.timestamp|tostring|.[0:19]), .action, (.user // .fabricIdentity), ((.txId // "")|.[0:16])]) | @tsv' \
  | column -t -s $'\t'
echo; ok "Ces entrées sont inscrites dans la blockchain : on en ajoute, on ne les modifie pas."
