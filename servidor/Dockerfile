# Servidor do Ankorix (API). O site é entregue pelo container "web" (Caddy), ver deploy/.
FROM node:22-alpine AS app
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY banco ./banco
COPY scripts ./scripts
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:3100/healthz || exit 1
CMD ["node", "src/servidor.js"]

# Backup diário: pg_dump criptografado com age e copiado para fora com rclone (igual ao CRM).
FROM alpine:3.20 AS backup
RUN apk add --no-cache postgresql16-client age rclone bash coreutils
COPY deploy/backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh
CMD ["/usr/local/bin/backup.sh"]
