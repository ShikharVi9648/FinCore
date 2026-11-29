# Assessment 09 — Containerized Financial Stack

## Objective
Dockerize the Next.js frontend, Express API, BullMQ worker, Python FastAPI analytics service, PostgreSQL, and Redis with non-root execution, private networking, health checks, persistent storage, and secret injection across local, staging, and production-like environments.

## Architecture & Security Controls
- **Non-Root Execution**: All application Dockerfiles (`apps/web/Dockerfile`, `services/api/Dockerfile`, `services/analytics/Dockerfile`) drop privileges to dedicated UID `1001` users (`nextjs`, `fincore`, `analytics`).
- **Private Internal Network**: `fincore_private` (`internal: true`) isolates PostgreSQL, Redis, Analytics, and Worker from external network access.
- **Health Checks & Startup Ordering**: Services wait on `condition: service_healthy` before starting dependent tiers.
- **Persistent Volumes**: `pgdata` and `redisdata` persist database and queue state across restarts.
- **Reproducible Environments (No Committed Secrets)**:
  - Local: `docker compose --env-file .env up --build`
  - Staging: `docker compose -f docker-compose.yml -f infra/compose/docker-compose.staging.yml up -d`
  - Production-like: `docker compose -f docker-compose.yml -f infra/compose/docker-compose.prod.yml up -d`

## Verification

```bash
npm --workspace=services/api test -- tests/unit/container-security.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
