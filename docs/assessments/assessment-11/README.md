# Assessment 11 — Secure Financial CI/CD

## Objective
Build automated CI/CD pipelines with test execution, dependency and secret scanning, container image scanning, signed/versioned artifact attestation, staging validation, manual production approvals, and rollback.

## Pipeline Architecture
1. **Continuous Integration & Security (`.github/workflows/ci-security.yml`)**:
   - **Governance & Secret Scanning**: Runs `scripts/check-governance.sh` + `gitleaks/gitleaks-action@v2`.
   - **Automated Tests & Typechecks**: Runs Node/TypeScript API tests + coverage, Next.js frontend build & tests, and Python `pytest` + coverage.
   - **Dependency Scanning**: Runs `npm audit` and `pip-audit`.
   - **Container Build, Trivy Scan & Provenance**: Builds Docker images tagged by SHA, scans with `aquasecurity/trivy-action`, computes SHA-256 checksums, and attests build provenance via `actions/attest-build-provenance`.
2. **Staging & Production Deployment (`.github/workflows/cd-deploy.yml`)**:
   - **Staging Validation (`deploy-staging`)**: Validates staging Compose configuration and executes health/readiness smoke checks.
   - **Manual Approval Gate (`deploy-production`)**: Targets GitHub `production` Environment (configured with required reviewers), deploys versioned tag, and runs `if: failure()` automated rollback to `previous_tag`.

## Verification

```bash
npm --workspace=services/api test -- tests/unit/cicd-pipeline.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
