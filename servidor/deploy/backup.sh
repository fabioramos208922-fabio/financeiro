#!/usr/bin/env bash
# Backup do banco do Ankorix: pg_dump -> criptografa com age (chave pública) -> guarda e copia para fora.
# Sem a identidade age (guardada FORA do servidor) ninguém abre o arquivo, nem quem invadir a VPS.
set -euo pipefail
: "${DATABASE_URL:?}" "${AGE_RECIPIENT:?}"
DIR="${BACKUP_DIR:-/backups}"
MANTER_DIAS="${BACKUP_MANTER_DIAS:-30}"
mkdir -p "$DIR"
ARQ="$DIR/ankorix-$(date -u +%Y%m%d-%H%M%S).dump.age"
pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" | age -r "$AGE_RECIPIENT" -o "$ARQ.tmp"
[ -s "$ARQ.tmp" ] || { echo "backup vazio" >&2; exit 1; }
mv "$ARQ.tmp" "$ARQ"
echo "backup criado: $ARQ ($(du -h "$ARQ" | cut -f1))"
find "$DIR" -name 'ankorix-*.dump.age' -mtime +"$MANTER_DIAS" -delete
if [ -n "${BACKUP_REMOTE:-}" ]; then
  rclone copy "$ARQ" "$BACKUP_REMOTE" --config "${RCLONE_CONFIG:-/run/rclone/rclone.conf}"
  echo "copiado para $BACKUP_REMOTE"
fi
