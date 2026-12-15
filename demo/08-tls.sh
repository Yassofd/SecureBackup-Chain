#!/bin/bash
cd "$(dirname "$0")"; . ./lib.sh
titre "8. Transport : TLS 1.3 et échange de clés hybride post-quantique"
HP=${BASE#https://}
etape "Connexion TLS 1.3"
montre "openssl s_client -connect $HP -tls1_3 -brief"
openssl s_client -connect "$HP" -tls1_3 -brief </dev/null 2>&1 | grep -E 'Protocol version|Ciphersuite|group|Temp Key'
pause
etape "Un client ancien (TLS 1.2) est refusé"
montre "openssl s_client -connect $HP -tls1_2"
if openssl s_client -connect "$HP" -tls1_2 </dev/null >/dev/null 2>&1; then echec "TLS 1.2 accepté"; else ok "TLS 1.2 refusé par le serveur"; fi
