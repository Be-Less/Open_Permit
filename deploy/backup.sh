#!/usr/bin/env bash
# Backs up the database and the uploaded documents, checks the backup can be
# read, and removes backups older than KEEP_DAYS.
#
#   ./backup.sh                 (run from anywhere; uses this folder's stack)
#   crontab: 30 2 * * * /opt/openpermit/deploy/backup.sh >> /var/log/openpermit-backup.log 2>&1
#
# Copy the backup folder to another machine or storage too: a backup on the
# same disk does not survive losing the server.
set -euo pipefail
cd "$(dirname "$0")"
[[ -f .env ]] && set -a && . ./.env && set +a

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
now() { date "+%Y-%m-%dT%H:%M:%S%z"; }
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
stamp="$(date +%Y%m%d-%H%M%S)"
db_file="$BACKUP_DIR/db-$stamp.dump"
files_file="$BACKUP_DIR/uploads-$stamp.tar.gz"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

echo "[$(now)] Backing up the database..."
docker compose exec -T db pg_dump -U openpermit -d openpermit --format=custom > "$db_file"
# A custom-format dump that pg_restore can list is a usable one.
docker compose exec -T db pg_restore --list < "$db_file" > /dev/null

echo "[$(now)] Backing up uploaded documents..."
docker compose exec -T backend tar -C /app/storage -czf - uploads > "$files_file"
gzip -t "$files_file"

chmod 600 "$db_file" "$files_file"
( cd "$BACKUP_DIR" && sha256 "$(basename "$db_file")" "$(basename "$files_file")" > "checksums-$stamp.sha256" && chmod 600 "checksums-$stamp.sha256" )

find "$BACKUP_DIR" -type f \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' -o -name 'checksums-*.sha256' \) -mtime "+$KEEP_DAYS" -delete

echo "[$(now)] Done: $db_file ($(du -h "$db_file" | cut -f1)), $files_file ($(du -h "$files_file" | cut -f1))"
