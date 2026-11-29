# Assessment 14 — Secure Deployment and Recovery

## Objective
Configure a simulated production-like deployment with HTTPS reverse proxy, restricted database access, encrypted backups, restore drills, monitoring/alerting, and separate test/staging/production configuration templates.

## Artifacts
- **HTTPS Reverse Proxy**: [`infra/nginx/fincore.conf`](../../../infra/nginx/fincore.conf) — enforces TLS 1.2/1.3, 301 redirect from HTTP, HSTS, `X-Frame-Options: DENY`, and proxies only Web/API (PostgreSQL & Redis remain on `fincore_private`).
- **Encrypted Backup & Restore Scripts**:
  - [`infra/scripts/backup-encrypted.sh`](../../../infra/scripts/backup-encrypted.sh) — `pg_dump` + `AES-256-CBC` PBKDF2 encryption + `SHA-256` checksum.
  - [`infra/scripts/restore-drill.sh`](../../../infra/scripts/restore-drill.sh) — verifies SHA-256 checksum, decrypts backup, validates schema & `ledger_entries`, and restores to drill DB.
- **Monitoring & Alerting**: [`infra/monitoring/prometheus.yml`](../../../infra/monitoring/prometheus.yml) and [`infra/monitoring/alerts.yml`](../../../infra/monitoring/alerts.yml).
- **Environment Templates**: [`infra/env/`](../../../infra/env/) (`test.env.example`, `staging.env.example`, `production.env.example`).

## Verification

```bash
npm --workspace=services/api test -- tests/unit/deployment-recovery.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
