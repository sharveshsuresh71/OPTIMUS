#!/usr/bin/env bash
# Encrypted off-site backup of the OPTIMUS vault table from Neon.
# Needs: pg_dump (PostgreSQL client), age (https://age-encryption.org), and DATABASE_URL in the environment.
# Usage: DATABASE_URL=... AGE_RECIPIENT=age1... scripts/backup-neon.sh ./backups
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL}"
: "${AGE_RECIPIENT:?set AGE_RECIPIENT (your age public key). Encrypt with the public key, keep the private key offline}"
OUT="${1:-./backups}"
mkdir -p "$OUT"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT/optimus-$STAMP.sql.age"
pg_dump --no-owner --no-privileges --table=vault_state "$DATABASE_URL" | age -r "$AGE_RECIPIENT" -o "$FILE"
echo "Encrypted backup written: $FILE"
echo "Copy it off-site (a different provider or region) and run scripts/restore-test.sh monthly."
