# Alpine 3.24 : dernière version fournissant postgresql16-client (même majeure que le serveur)
FROM node:24-alpine3.24

# Client PostgreSQL de la même version majeure que le serveur (postgres:16-alpine) :
# un pg_dump plus récent produit des dumps que le serveur refuse à la restauration.
RUN apk add --no-cache postgresql16-client openssl bash docker-cli docker-cli-compose

WORKDIR /securebackup/backend

COPY package*.json ./
RUN npm ci --only=production

COPY prisma ./prisma
RUN npx prisma generate

COPY . .

ENV NODE_ENV=production

EXPOSE 3000

COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

CMD ["./docker-entrypoint.sh"]
