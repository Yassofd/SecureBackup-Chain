#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "5. Vérifier l'intégrité : détecter la moindre modification"
ID=$(lire id 'Lancez ./02-sauvegarde.sh'); F="$ETAT/contrat-confidentiel.txt"; M="$ETAT/contrat-falsifie.txt"
verifier() {
  local rep; rep=$(api "/backups/$ID/verify" -F "file=@$1")
  jq . <<<"$rep"
  if [[ $(jq -r .valid <<<"$rep") == true ]]; then ok "FICHIER INTÈGRE"; else echec "FICHIER ALTÉRÉ"; fi
}
etape "Cas 1 : le document d'origine"
verifier "$F"; pause
etape "Cas 2 : un fraudeur change un seul chiffre du montant"
sed 's/25 000 000/95 000 000/' "$F" > "$M"
diff "$F" "$M" || true
echo; montre "sha256sum"; sha256sum "$F" "$M" | sed "s#$ETAT/##"
echo; verifier "$M"
