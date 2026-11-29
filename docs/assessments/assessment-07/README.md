# Assessment 07 — Transfer Consistency Engine

## Objective
Implement atomic double-entry transfers, balance checks, idempotency keys, transaction state transitions, and safe concurrent requests, explaining locking and optimistic concurrency choices.

## Concurrency Control & Locking Strategy

1. **Pessimistic Row-Level Locking (`SELECT ... FOR UPDATE`) for Transfers**
   - **Why Pessimistic over Pure Optimistic Locking?** Under high contention (e.g., multiple parallel transfers hitting a hot merchant or treasury fee account), optimistic locking (`UPDATE ... WHERE version = $v`) causes frequent retry storms. Pessimistic `SELECT ... FOR UPDATE` serializes balance mutations on contested rows inside PostgreSQL transactions.
   - **Deadlock Prevention**: `sortAccountIdsForLocking()` always acquires row locks in ascending UUID order (`ORDER BY id ASC`), eliminating AB/BA circular wait deadlocks when `A -> B` and `B -> A` run concurrently.
   - **Version Column**: Accounts also maintain an incrementing `version` column for auditability and optimistic checks on non-ledger metadata updates.

2. **Idempotency Keys (`Idempotency-Key` + SHA-256 Request Hash)**
   - Every transfer stores `(userId, endpoint, idempotencyKey, requestHash, responseStatus, responseBody)` inside the same atomic database transaction as the ledger entries.
   - Exact retries return the cached response with `X-Idempotent-Replay: true` without debiting twice; reusing a key with a different payload returns `409 IDEMPOTENCY_CONFLICT`.

3. **Explicit Transaction State Machine**
   - `PENDING -> AUTHORIZED | SETTLED | FAILED`
   - `AUTHORIZED -> SETTLED | FAILED`
   - `SETTLED -> REVERSED`
   - `FAILED` and `REVERSED` are terminal states (`assertValidTransactionTransition`).

## Verification

```bash
npm --workspace=services/api test -- tests/unit/transfer-consistency.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
