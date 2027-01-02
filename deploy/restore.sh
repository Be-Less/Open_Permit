#!/usr/bin/env bash
# Restores a backup made by backup.sh. REPLACES the current database and
# uploaded documents.
#
#   ./restore.sh backups/db-20270102-023000.dump backups/uploads-20270102-023000.tar.gz
#
# Asks for confirmation; pass --yes as a third argument to skip it (scripts).
set -euo pipefail
cd "$(dirname "$0")"

db_file="${1:?usage: restore.sh <db-*.dump> <uploads-*.tar.gz> [--yes]}"
files_file="${2:?usage: restore.sh <db-*.dump> <uploads-*.tar.gz> [--yes]}"
[[ -r "$db_file" && -r "$files_file" ]] || { echo "Cannot read the backup files." >&2; exit 1; }
gzip -t "$files_file"

if [[ "${3:-}" != "--yes" ]]; then
  echo "This REPLACES all current data with the backup:"
  echo "  $db_file"
  echo "  $files_file"
  read -r -p "Type RESTORE to continue: " answer
  [[ "$answer" == "RESTORE" ]] || { echo "Cancelled."; exit 1; }
fi

echo "Stopping the website and API..."
docker compose stop web backend

echo "Restoring the database..."
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U openpermit -d postgres \
  -c 'DROP DATABASE IF EXISTS openpermit WITH (FORCE)' \
  -c 'CREATE DATABASE openpermit OWNER openpermit'
docker compose exec -T db pg_restore -U openpermit -d openpermit --no-owner --exit-on-error < "$db_file"

echo "Restoring uploaded documents..."
docker compose run --rm --no-deps -T --entrypoint sh backend \
  -c 'find /app/storage/uploads -mindepth 1 -delete && tar -C /app/storage -xzf -' < "$files_file"

echo "Starting again (pending migrations are applied first)..."
docker compose up -d
echo "Restore complete."
