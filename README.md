# FinCore — Digital Wallet, Double-Entry Ledger & Payment Processing Platform

> **Disclaimer:** FinCore is a simulated educational engineering platform. No real funds, real payment networks, or real banking credentials are used. All balances, payment provider calls, and MFA/notification flows operate strictly in sandbox/test mode with synthetic data.

## Architecture Overview

FinCore uses a modular multi-service architecture:

- **`apps/web`** — Next.js (App Router), TypeScript, Tailwind CSS, TanStack Query, Zod. Customer Wallet and Operations Console dashboards.
- **`services/api`** — Node.js, Express, TypeScript, Prisma (PostgreSQL), Zod, BullMQ (Redis). Core business API, double-entry ledger, identity/RBAC, transfer consistency engine, payment & notification integrations.
- **`services/analytics`** — Python 3, FastAPI, Pydantic, `Decimal` financial calculations engine, risk analytics service, pytest.
- **`infra/`** — Multi-stage non-root Dockerfiles, multi-environment Docker Compose (`local`, `staging`, `prod`), Nginx TLS reverse proxy, Prometheus monitoring/alerts, encrypted backup & restore drill scripts.
- **`docs/`** — OpenAPI 3.0.3 spec, Mermaid architecture/ER/sequence diagrams, and individual documentation + captured test evidence for Assessments 01–15.

## Assessments 01–15 Completion Index

| # | Assessment | Status | Docs & Evidence |
|---|-----------|--------|-----------------|
| 01 | Financial customer frontend | Completed | [Assessment 01](docs/assessments/assessment-01/README.md) |
| 02 | Financial REST APIs | Completed | [Assessment 02](docs/assessments/assessment-02/README.md) |
| 03 | Double-entry ledger database | Completed | [Assessment 03](docs/assessments/assessment-03/README.md) |
| 04 | Financial identity and authorization | Completed | [Assessment 04](docs/assessments/assessment-04/README.md) |
| 05 | Python financial calculations | Completed | [Assessment 05](docs/assessments/assessment-05/README.md) |
| 06 | FastAPI risk analytics | Completed | [Assessment 06](docs/assessments/assessment-06/README.md) |
| 07 | Transfer consistency engine | Completed | [Assessment 07](docs/assessments/assessment-07/README.md) |
| 08 | Payment and notification integrations | Completed | [Assessment 08](docs/assessments/assessment-08/README.md) |
| 09 | Containerized financial stack | Completed | [Assessment 09](docs/assessments/assessment-09/README.md) |
| 10 | Git and change governance | Completed | [Assessment 10](docs/assessments/assessment-10/README.md) |
| 11 | Secure financial CI/CD | Completed | [Assessment 11](docs/assessments/assessment-11/README.md) |
| 12 | Ledger and payment testing | Completed | [Assessment 12](docs/assessments/assessment-12/README.md) |
| 13 | Financial API contracts | Completed | [Assessment 13](docs/assessments/assessment-13/README.md) |
| 14 | Secure deployment and recovery | Completed | [Assessment 14](docs/assessments/assessment-14/README.md) |
| 15 | Financial incident simulation | Completed | [Assessment 15](docs/assessments/assessment-15/README.md) |

## Quick Start & Local Verification

```bash
# 1. Configure environment (placeholders only in .env.example)
cp .env.example .env

# 2. Run API tests & typecheck
npm --workspace=services/api run lint
npm --workspace=services/api test

# 3. Run Frontend tests & typecheck
npm --workspace=apps/web run lint
npm --workspace=apps/web test

# 4. Run Python Decimal calculations & FastAPI Risk tests
services/analytics/.venv/bin/pytest services/analytics/tests -v

# 5. Run containerized stack locally (requires Docker)
docker compose --env-file .env up --build
```

## Pushing All Assessments & Tags to GitHub

Each assessment (`assessment-01` through `assessment-15`) has its own semantic commit and annotated Git tag. To push everything to your GitHub repository:

```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main --tags
```
