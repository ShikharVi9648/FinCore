# FinCore — Digital Wallet, Double-Entry Ledger & Payment Processing Platform

> **Disclaimer:** FinCore is a simulated educational engineering platform. No real funds, real payment networks, or real banking credentials are used. All balances, payment provider calls, and MFA/notification flows operate strictly in sandbox/test mode with synthetic data.

## Architecture Overview

FinCore uses a modular multi-service architecture:

- **`apps/web`** — Next.js (App Router), TypeScript, Tailwind CSS, TanStack Query, Zod. Customer and Operations dashboards.
- **`services/api`** — Node.js, Express, TypeScript, Prisma (PostgreSQL), Zod, BullMQ (Redis). Core business API, double-entry ledger, identity/RBAC, transfer consistency engine, payment & notification integrations.
- **`services/analytics`** — Python 3, FastAPI, Pydantic, `Decimal` financial calculations engine, risk analytics service, pytest.
- **`infra/`** — Dockerfiles, multi-environment Docker Compose (`local`, `staging`, `prod`), reverse proxy (HTTPS), encrypted backup & restore scripts.
- **`docs/assessments/`** — Individual documentation, design trade-offs, and captured test/CI evidence for Assessments 01–15.

## Quick Links to Assessments

| # | Assessment | Status | Docs & Evidence |
|---|-----------|--------|-----------------|
| 01 | Financial customer frontend | Planned | [Assessment 01](docs/assessments/assessment-01/README.md) |
| 02 | Financial REST APIs | Planned | [Assessment 02](docs/assessments/assessment-02/README.md) |
| 03 | Double-entry ledger database | Planned | [Assessment 03](docs/assessments/assessment-03/README.md) |
| 04 | Financial identity and authorization | Planned | [Assessment 04](docs/assessments/assessment-04/README.md) |
| 05 | Python financial calculations | Planned | [Assessment 05](docs/assessments/assessment-05/README.md) |
| 06 | FastAPI risk analytics | Planned | [Assessment 06](docs/assessments/assessment-06/README.md) |
| 07 | Transfer consistency engine | Planned | [Assessment 07](docs/assessments/assessment-07/README.md) |
| 08 | Payment and notification integrations | Planned | [Assessment 08](docs/assessments/assessment-08/README.md) |
| 09 | Containerized financial stack | Planned | [Assessment 09](docs/assessments/assessment-09/README.md) |
| 10 | Git and change governance | Planned | [Assessment 10](docs/assessments/assessment-10/README.md) |
| 11 | Secure financial CI/CD | Planned | [Assessment 11](docs/assessments/assessment-11/README.md) |
| 12 | Ledger and payment testing | Planned | [Assessment 12](docs/assessments/assessment-12/README.md) |
| 13 | Financial API contracts | Planned | [Assessment 13](docs/assessments/assessment-13/README.md) |
| 14 | Secure deployment and recovery | Planned | [Assessment 14](docs/assessments/assessment-14/README.md) |
| 15 | Financial incident simulation | Planned | [Assessment 15](docs/assessments/assessment-15/README.md) |

## Local Prerequisites

- Node.js >= 20 LTS & npm
- Python >= 3.9+
- PostgreSQL 16 & Redis 7+ (or Docker + Docker Compose)

## Pushing to GitHub

Once you create your GitHub repository:

```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main --tags
```
