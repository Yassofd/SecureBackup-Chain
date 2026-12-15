#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "4. Sur la blockchain : les métadonnées, pas le fichier"
ID=$(lire id 'Lancez ./02-sauvegarde.sh')
etape "Entrée lue sur le ledger Hyperledger Fabric"
REP=$(api "/backups/$ID")
jq '{backupId, fileName, fileSize, fileHash, cid, ownerMSP, timestamp, txId, status}' <<<"$REP"
[[ $(jq -r .fileHash <<<"$REP") == "$(lire hash '')" ]] && ok "L'empreinte du ledger est celle calculée avant l'envoi"
pause
etape "Signature post-quantique (FIPS 204) des métadonnées"
jq .pqSignature <<<"$REP"
