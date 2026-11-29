#!/usr/bin/env bash
set -euo pipefail

echo "=== FinCore Git & Change Governance Check ==="

# 1. Verify required governance files exist
for f in ".github/CODEOWNERS" ".github/pull_request_template.md" ".githooks/commit-msg"; do
  if [[ ! -f "$f" ]]; then
    echo "FAIL: Missing governance file $f"
    exit 1
  fi
done
echo "PASS: Governance files present"

# 2. Verify CODEOWNERS protects ledger, migrations, auth, and calculations
for pattern in "modules/ledger" "prisma/migrations" "modules/auth" "services/analytics"; do
  if ! grep -q "$pattern" .github/CODEOWNERS; then
    echo "FAIL: CODEOWNERS missing protection for $pattern"
    exit 1
  fi
done
echo "PASS: Critical financial paths protected in CODEOWNERS"

# 3. Verify all recent commits follow semantic commit convention
INVALID_COMMITS=$(git log --format="%s" | grep -vE '^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9_-]+\))?!?: .+$' || true)
if [[ -n "$INVALID_COMMITS" ]]; then
  echo "FAIL: Non-semantic commit messages detected:"
  echo "$INVALID_COMMITS"
  exit 1
fi
echo "PASS: All commits follow semantic commit format"

# 4. Verify no .env secrets tracked in git
if git ls-files | grep -E '(^|/)\.env(\.local|\.prod|\.staging)?$'; then
  echo "FAIL: Secret .env file tracked in git!"
  exit 1
fi
echo "PASS: No secret .env files tracked"
