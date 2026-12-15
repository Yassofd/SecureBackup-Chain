#!/bin/bash
# À faire avant l'arrivée du jury : ouvre la session (mot de passe + code MFA).
cd "$(dirname "$0")"; . ./lib.sh
titre "Connexion à l'application"
read -rp  "Email        : " EMAIL
read -rsp "Mot de passe : " MDP; echo
connexion() { EMAIL="$EMAIL" MDP="$MDP" CODE="${1:-}" jq -n \
  '{email:env.EMAIL, password:env.MDP} + (if env.CODE=="" then {} else {mfaToken:env.CODE} end)' \
  | curl -sk -H 'Content-Type: application/json' --data @- "$BASE/api/auth/login"; }
REP=$(connexion) || { echec "Application injoignable : $BASE"; exit 1; }
if [[ $(jq -r '.mfaRequired // false' <<<"$REP") == true ]]; then
  read -rp "Code MFA     : " CODE
  REP=$(connexion "$CODE")
fi
jq -e .accessToken >/dev/null <<<"$REP" || { echec "Connexion refusée : $(jq -r '.error // .' <<<"$REP")"; exit 1; }
enregistrer_session "$REP"
ok "Connecté en tant que $(jq -r '.user.email + " (" + .user.role + ")"' <<<"$REP")"
