# Fonctions communes à la démonstration (chargé par les autres scripts).
set -euo pipefail
BASE="${BASE:-https://localhost:8443}"
ETAT="${ETAT:-/tmp/sbc-demo-$(id -u)}"
umask 077; mkdir -p "$ETAT"

G=$'\e[1;32m'; R=$'\e[1;31m'; B=$'\e[1;36m'; J=$'\e[1;33m'; N=$'\e[0m'
titre()  { clear 2>/dev/null || true; printf '%s\n  %s\n%s\n\n' "$B═══════════════════════════════════════════════════════" "$1" "═══════════════════════════════════════════════════════$N"; }
etape()  { printf '\n%s▶ %s%s\n' "$J" "$1" "$N"; }
ok()     { printf '%s✔ %s%s\n' "$G" "$1" "$N"; }
echec()  { printf '%s✘ %s%s\n' "$R" "$1" "$N"; }
pause()  { [[ -n "${AUTO:-}" ]] || read -rp $'\n[Entrée pour continuer] ' _; }
montre() { printf '%s$ %s%s\n' "$B" "$*" "$N"; }

noter()  { printf '%s' "$2" > "$ETAT/$1"; }
lire()   { [[ -f "$ETAT/$1" ]] || { echec "Étape précédente manquante ($1). $2" >&2; exit 1; }; cat "$ETAT/$1"; }

enregistrer_session() { # $1 = réponse JSON de connexion ou de rafraîchissement
  printf 'Authorization: Bearer %s\n' "$(jq -r .accessToken <<<"$1")" > "$ETAT/entete"
  local r; r=$(jq -r '.refreshToken // empty' <<<"$1"); [[ -z $r ]] || noter refresh "$r"
}

rafraichir() {
  local rep
  rep=$(jq -n --arg t "$(lire refresh 'Lancez ./00-connexion.sh')" '{refreshToken:$t}' \
        | curl -skf -H 'Content-Type: application/json' --data @- "$BASE/api/auth/refresh") \
    || { echec "Session expirée : relancez ./00-connexion.sh" >&2; exit 1; }
  enregistrer_session "$rep"
}

# api <chemin> [options curl]  → corps de la réponse ; rafraîchit la session si besoin
api() {
  local chemin=$1 code; shift
  [[ -f "$ETAT/entete" ]] || { echec "Non connecté : lancez ./00-connexion.sh" >&2; exit 1; }
  code=$(curl -sk -o "$ETAT/corps" -w '%{http_code}' -H "@$ETAT/entete" "$@" "$BASE/api$chemin")
  if [[ $code == 401 ]]; then
    rafraichir
    code=$(curl -sk -o "$ETAT/corps" -w '%{http_code}' -H "@$ETAT/entete" "$@" "$BASE/api$chemin")
  fi
  if [[ $code != 2* ]]; then echec "HTTP $code sur $chemin : $(head -c 300 "$ETAT/corps")" >&2; return 1; fi
  cat "$ETAT/corps"
}
