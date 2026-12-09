# ── Build ────────────────────────────────────────────────────────────────────
FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci --legacy-peer-deps

COPY . .

# VITE_API_URL vide = nginx proxy /api (même domaine)
RUN npm run build

# ── Production ───────────────────────────────────────────────────────────────
# nginx:alpine embarque OpenSSL >= 3.5 : TLS 1.3 + X25519MLKEM768 (post-quantique)
FROM nginx:alpine

RUN apk add --no-cache openssl

COPY --from=builder /app/dist /usr/share/nginx/html
# Modèle traité par envsubst au démarrage (HTTPS_PUBLIC_PORT) → /etc/nginx/conf.d/default.conf
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY docker-entrypoint.d/05-tls-cert.sh /docker-entrypoint.d/05-tls-cert.sh

ENV NGINX_ENVSUBST_FILTER=HTTPS_PUBLIC_PORT
ENV HTTPS_PUBLIC_PORT=443

EXPOSE 80 443

CMD ["nginx", "-g", "daemon off;"]
