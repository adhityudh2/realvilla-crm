#!/usr/bin/env bash
# Daily database backup. Keeps 30 days of compressed dumps.
# Usage: DATABASE_URL=postgres://... scripts/backup.sh [backup-dir]
set -euo pipefail
DIR="${1:-$(dirname "$0")/../backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"
: "${DATABASE_URL:?Set DATABASE_URL}"
mkdir -p "$DIR"
FILE="$DIR/realvilla-crm-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --no-owner --file "$FILE" "$DATABASE_URL"
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"
find "$DIR" -name 'realvilla-crm-*.dump' -mtime +"$KEEP_DAYS" -print -delete
