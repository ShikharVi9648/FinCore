# Assessment 08 — Payment and Notification Integrations

## Objective
Integrate a simulated payment provider (`SANDBOX_PAY`) and email/SMS sandbox notification services (`SANDBOX_NOTIFY`) with HMAC-SHA256 webhook signature verification, replay-window protection, event deduplication, provider settlement reconciliation, and retry-safe BullMQ workers.

## Key Implementation Details
- **Signed Webhook Verification (`sandbox-provider.ts`)**: Verifies `t=<unix>,v1=<hmac_sha256>` using `crypto.timingSafeEqual` and enforces a 300-second timestamp tolerance window.
- **Event Deduplication (`webhooks.routes.ts`)**: `webhook_events.provider_event_id` has a database `UNIQUE` constraint; duplicate deliveries return `200 { status: "DUPLICATE_IGNORED" }` without re-posting ledger or settlement changes.
- **Settlement Reconciliation**: Compares `expectedAmount` vs `settledAmount` to transition settlements to `MATCHED`, `MISMATCHED`, or `FAILED`.
- **Retry-Safe Sandbox Notifications & BullMQ Worker (`worker.ts`)**: Uses `AbortController` timeouts, bounded retries (max 3 attempts with exponential backoff), PII masking in logs, and persists exhausted jobs into `failed_jobs` for controlled recovery.

## Verification

```bash
npm --workspace=services/api run lint
npm --workspace=services/api test -- tests/api/webhooks-and-integrations.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
