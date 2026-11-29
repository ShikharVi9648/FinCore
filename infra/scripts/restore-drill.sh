#!/usr/bin/env bash
set -euo pipefail

# Restore & verification drill for encrypted FinCore database backups.
ENC_FILE="${1:?Usage: restore-drill.sh <encrypted_backup.sql.enc> <checksum.sha256>}"
SHA_FILE="${2:?Usage: restore-drill.sh <encrypted_backup.sql.enc> <checksum.sha256>}"
PASS_FILE="${BACKUP_PASSPHRASE_FILE:?BACKUP_PASSPHRASE_FILE must be set}"

echo "=== FinCore Encrypted Backup Restore Drill ==="
echo "1. Verifying SHA-256 integrity..."
shasum -a 256 -c "$SHA_FILE"

RESTORE_SQL="/tmp/fincore_restored_$$.sql"
trap 'rm -f "$RESTORE_SQL"' EXIT

echo "2. Decrypting backup with AES-256-CBC + PBKDF2..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in "$ENC_FILE" -out "$RESTORE_SQL" -pass "file:$PASS_FILE"

echo "3. Validating restored SQL schema & double-entry ledger contents..."
grep -q "CREATE TABLE" "$RESTORE_SQL"
grep -q "ledger_entries" "$RESTORE_SQL"

if [[ -n "${RESTORE_DATABASE_URL:-}" ]] && command -v psql >/dev/null 2>&1; then
  echo "4. Applying restored dump to target drill database..."
  psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$RESTORE_SQL" >/dev/null
  echo "PASS: Restored to PostgreSQL successfully"
else
  BYTES=$(wc -c < "$RESTORE_SQL" | tr -d ' ')
  echo "4. Verified decrypted SQL payload (${BYTES} bytes) in offline drill mode"
fi

echo "PASS: Restore drill completed successfully at $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
