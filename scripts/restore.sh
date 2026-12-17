#!/usr/bin/env bash
# Restore a backup into the database given by TARGET_DATABASE_URL (use a scratch database to test restores).
# Usage: TARGET_DATABASE_URL=postgres://.../realvilla_restore_test scripts/restore.sh backups/realvilla-crm-XXXX.dump
set -euo pipefail
FILE="${1:?Give the dump file}"
: "${TARGET_DATABASE_URL:?Set TARGET_DATABASE_URL}"
pg_restore --clean --if-exists --no-owner --dbname "$TARGET_DATABASE_URL" "$FILE"
echo "Restored $FILE into $TARGET_DATABASE_URL"
