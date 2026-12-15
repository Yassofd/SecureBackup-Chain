#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "2. Sauvegarder un document"
F="$ETAT/contrat-confidentiel.txt"
printf 'CONTRAT CONFIDENTIEL - demonstration du %s\nMontant : 25 000 000 FCFA\n' "$(date '+%d/%m/%Y %H:%M:%S')" > "$F"
etape "Le document en clair, sur la machine"
cat "$F"
echo; montre "sha256sum contrat-confidentiel.txt"
H=$(sha256sum "$F" | cut -d' ' -f1); echo "$H"
pause
etape "Envoi : chiffrement AES-256-GCM → IPFS → registre Fabric → signature ML-DSA-87"
montre "curl -F file=@contrat-confidentiel.txt $BASE/api/backups"
REP=$(api /backups -F "file=@$F;type=text/plain")
jq . <<<"$REP"
noter id "$(jq -r .backupId <<<"$REP")"; noter cid "$(jq -r .cid <<<"$REP")"; noter hash "$H"
ok "Sauvegarde enregistrée. Le CID est l'adresse du fichier chiffré ; le txId, la transaction blockchain."
