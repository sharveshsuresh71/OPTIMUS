#!/usr/bin/env bash
# Proves a backup restores. Restores into a SCRATCH database, never production, and checks the row.
# Usage: SCRATCH_DATABASE_URL=... AGE_IDENTITY=~/age/key.txt scripts/restore-test.sh backups/optimus-XXXX.sql.age
set -euo pipefail
: "${SCRATCH_DATABASE_URL:?set SCRATCH_DATABASE_URL (a throwaway database, not production)}"
: "${AGE_IDENTITY:?set AGE_IDENTITY (path to your age private key)}"
FILE="${1:?pass the backup file}"
age -d -i "$AGE_IDENTITY" "$FILE" | psql -v ON_ERROR_STOP=1 "$SCRATCH_DATABASE_URL" -q
ROWS=$(psql -At "$SCRATCH_DATABASE_URL" -c "select count(*) from vault_state where id = 'default'")
if [ "$ROWS" = "1" ]; then echo "RESTORE OK: vault row present"; else echo "RESTORE FAILED: expected 1 row, got $ROWS"; exit 1; fi
