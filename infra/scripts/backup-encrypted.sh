#!/usr/bin/env bash
set -euo pipefail

# Encrypted PostgreSQL backup script (AES-256-CBC + PBKDF2 + SHA-256 checksum).
# Supports --fixture <sql_file> for sandboxed backup/restore verification drills.

OUT_DIR="${1:-/tmp/fincore-backups}"
FIXTURE_SQL="${2:-}"
PASS_FILE="${BACKUP_PASSPHRASE_FILE:-}"
TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")

mkdir -p "$OUT_DIR"
RAW_DUMP="$OUT_DIR/fincore_${TIMESTAMP}.sql"
ENC_FILE="${RAW_DUMP}.enc"
SHA_FILE="${ENC_FILE}.sha256"

if [[ -n "$FIXTURE_SQL" && -f "$FIXTURE_SQL" ]]; then
  cp "$FIXTURE_SQL" "$RAW_DUMP"
elif [[ -n "${DATABASE_URL:-}" ]] && command -v pg_dump >/dev/null 2>&1; then
  pg_dump "$DATABASE_URL" --no-owner --no-acl > "$RAW_DUMP"
else
  echo "ERROR: Provide DATABASE_URL with pg_dump or pass a fixture SQL file as arg 2"
  exit 1
fi

if [[ -z "$PASS_FILE" ]]; then
  echo "ERROR: BACKUP_PASSPHRASE_FILE must be set"
  exit 1
fi

openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 -in "$RAW_DUMP" -out "$ENC_FILE" -pass "file:$PASS_FILE"
rm -f "$RAW_DUMP"

shasum -a 256 "$ENC_FILE" > "$SHA_FILE"
echo "BACKUP_CREATED=$ENC_FILE"
echo "CHECKSUM_FILE=$SHA_FILE"
