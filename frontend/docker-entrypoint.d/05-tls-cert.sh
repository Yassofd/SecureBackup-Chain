#!/bin/sh
# Génère un certificat auto-signé si aucun certificat n'est fourni dans
# /etc/nginx/certs (monté depuis ./certs). Pour la production, déposer
# server.crt / server.key émis par une autorité de certification.
set -e
CERT_DIR=/etc/nginx/certs
if [ ! -s "$CERT_DIR/server.crt" ] || [ ! -s "$CERT_DIR/server.key" ]; then
  echo "[tls] Aucun certificat trouvé — génération d'un certificat auto-signé ECDSA P-384"
  mkdir -p "$CERT_DIR"
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:secp384r1 -sha384 -nodes \
    -days 825 -subj "/CN=${TLS_CN:-localhost}/O=SecureBackup-Chain" \
    -addext "subjectAltName=DNS:${TLS_CN:-localhost},DNS:localhost,IP:127.0.0.1" \
    -keyout "$CERT_DIR/server.key" -out "$CERT_DIR/server.crt"
  chmod 600 "$CERT_DIR/server.key"
fi
