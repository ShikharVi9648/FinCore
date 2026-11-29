# Assessment 13 — Financial API Contracts

## Objective
Document the FinCore transaction lifecycle, double-entry ledger semantics, idempotency contract, canonical error codes, HMAC-SHA256 webhook signature format, pagination, statement CSV/JSON exports, and test-mode setup.

## Contract Artifacts
- **OpenAPI 3.0.3 Specification**: [`docs/api/openapi.json`](../../api/openapi.json)
- **Postman Collection**: [`postman/FinCore.postman_collection.json`](../../../postman/FinCore.postman_collection.json)
- **System Architecture, ER & Sequence Diagrams**: [`docs/architecture/diagrams.md`](../../architecture/diagrams.md)

## Key Contract Rules
1. **Transaction Lifecycle**: `PENDING -> AUTHORIZED -> SETTLED` (or `FAILED`); `SETTLED -> REVERSED` via compensating entries only.
2. **Idempotency**: Required `Idempotency-Key` header on `POST /transfers` and `POST /payment-intents`. Replays return `X-Idempotent-Replay: true`; payload mismatch returns `409 IDEMPOTENCY_CONFLICT`.
3. **Webhook Signatures**: `X-Webhook-Signature: t=<unix_sec>,v1=<hmac_sha256_hex>` computed over `${t}.${rawJsonBody}` with a 300-second replay window.
4. **Pagination**: `?page=1&limit=20` returns `{ data, pagination: { page, limit, total, totalPages }, requestId }`.
5. **Statement Export**: `GET /api/v1/statements/:accountId?format=csv` streams RFC-4180 CSV.

## Verification

```bash
npm --workspace=services/api test -- tests/unit/api-contracts-spec.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
