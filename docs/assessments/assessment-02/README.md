# Assessment 02 — Financial REST APIs

## Objective
Implement account, wallet, beneficiary, transfer, payment intent, refund, reversal, dispute, and statement APIs with strict validation and consistent error responses.

## Endpoint Summary (`/api/v1`)

- **Auth & Audit**: `/auth/register`, `/auth/login`, `/auth/mfa/verify`, `/auth/mfa/setup`, `/auth/refresh`, `/auth/logout`, `/auth/reauth`, `/auth/me`, `/auth/audit-logs`
- **Accounts**: `GET /accounts`, `GET /accounts/:id`, `POST /accounts`, `PATCH /accounts/:id/status`
- **Wallets**: `GET /wallets`, `POST /wallets`, `PATCH /wallets/:id`
- **Beneficiaries**: `GET /beneficiaries`, `POST /beneficiaries`, `DELETE /beneficiaries/:id`
- **Transfers & Reversals**: `POST /transfers` (idempotent), `GET /transfers`, `GET /transfers/:id`, `POST /transfers/:id/reverse`
- **Payment Intents & Refunds**: `GET /payment-intents`, `POST /payment-intents`, `POST /payment-intents/:id/confirm`, `POST /payment-intents/:id/refund`
- **Disputes**: `GET /disputes`, `POST /disputes`, `PATCH /disputes/:id`
- **Statements**: `GET /statements/:accountId` (JSON & `?format=csv`)
- **Observability**: `GET /health`, `GET /ready`, `GET /metrics`

## Design Decisions & Standards
- **Request Validation**: All request bodies validated with Zod schemas; invalid inputs return HTTP `400` with structured `VALIDATION_ERROR` details.
- **Consistent Error Envelope**: `{ error: { code, message, details? }, requestId, timestamp }` — stack traces are never returned to clients.
- **Correlation IDs**: Every request receives an `X-Request-Id` header and structured JSON request log.
- **Pagination & Filtering**: Collection endpoints accept `page`, `limit`, and domain filters (`status`, `type`, `from`, `to`).

## Verification

```bash
npm --workspace=services/api run lint
npm --workspace=services/api test -- tests/api/rest-api-contracts.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
