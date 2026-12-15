#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "6. Incident : le document est perdu, on le restaure"
ID=$(lire id 'Lancez ./02-sauvegarde.sh'); F="$ETAT/contrat-confidentiel.txt"
etape "Suppression de l'original"
command rm -f "$F" "$ETAT/restaure.txt"; montre "rm contrat-confidentiel.txt"
pause
etape "Restauration : contrôle de la signature, inscription à l'audit, déchiffrement"
api "/backups/$ID/download" > "$ETAT/restaure.txt"
cat "$ETAT/restaure.txt"
H=$(sha256sum "$ETAT/restaure.txt" | cut -d' ' -f1)
echo; echo "Empreinte du fichier restauré : $H"; echo "Empreinte d'origine           : $(lire hash '')"
if [[ $H == "$(lire hash '')" ]]; then ok "Restauration identique au bit près"; command cp -f "$ETAT/restaure.txt" "$F"; else echec "Différence"; fi
