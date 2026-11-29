# Assessment 15 — Financial Incident Simulation & Capstone Challenge

## Objective
Investigate simulated production incidents—duplicate payment events, mismatched provider settlements, unbalanced ledger attempts, latency spikes, and suspicious activity alerts—and demonstrate the **Domain-Specific Capstone Challenge** (concurrent transfers, duplicate webhooks, failed settlement, and reversal with a strictly balanced ledger).

---

## Incident Reports

### Incident 01: Duplicate Payment Webhook & Retry Storm
- **Timeline**: `T+00m` Provider delivered `evt_dup_101`; `T+01m` network timeout caused provider retry of identical `evt_dup_101` alongside concurrent API transfer retry (`cap-idem-1`).
- **Root Cause**: Transient transport timeouts lead upstream callers/providers to replay events and POST requests.
- **Corrective Action & Prevention**:
  - `webhook_events.provider_event_id` `UNIQUE` constraint deduplicates provider events (`DUPLICATE_IGNORED`).
  - `idempotency_records` `(user_id, endpoint, idempotency_key)` stores SHA-256 request hash & response inside the ledger transaction.
- **Proof of Recovery**: Verified in `capstone-incident-simulation.test.ts` (retry returns `replayed: true`; account debited once).

### Incident 02: Mismatched Provider Settlement & Failed Settlement
- **Timeline**: `T+00m` Expected settlement `$250.0000`, provider reported `$240.0000` (discrepancy `$10.0000`); second settlement reported `payment.failed`.
- **Root Cause**: Provider fee deduction / partial failure caused settlement delta.
- **Corrective Action & Prevention**:
  - `webhooks.routes.ts` marks settlement `MISMATCHED` or `FAILED` rather than silently overwriting expected amounts.
  - Python `reconcile_settlements()` surfaces `mismatched_amounts`, `missing_in_provider`, and `net_discrepancy`.
  - State machine blocks `FAILED -> SETTLED` transitions.

### Incident 03: Unbalanced Ledger Posting Attempt
- **Timeline**: `T+00m` Simulated defective caller attempted `DEBIT $50.0000` paired with `CREDIT $49.9900`.
- **Root Cause**: Floating-point rounding or malformed multi-leg split.
- **Corrective Action & Prevention**:
  - Application guard `validateLedgerLegs` throws `422 UNBALANCED_LEDGER` before writes.
  - PostgreSQL `DEFERRABLE` trigger `trg_ledger_entries_balanced` prevents any imbalanced commit at the database layer.
  - All monetary math uses scaled `BigInt` (Node) and `Decimal` (Python).

### Incident 04: Downstream Latency Spike & Timeout
- **Timeline**: `T+00m` Sandbox notification endpoint stalled past 30ms timeout threshold.
- **Root Cause**: Unbounded HTTP wait exhausts worker concurrency.
- **Corrective Action & Prevention**:
  - `AbortController` enforces strict per-attempt timeouts; BullMQ retries idempotent notification jobs up to 3 attempts and records exhausted failures in `failed_jobs`.

### Incident 05: Suspicious Activity Velocity Alert
- **Timeline**: `T+00m` Synthetic customer executed 5 transfers within 60 minutes followed by a `$4,500.00` off-hours transfer to a new beneficiary.
- **Root Cause**: Velocity & amount spike heuristic triggered (`HIGH_VELOCITY_1H`, `AMOUNT_SPIKE_VS_BASELINE`, `NEW_BENEFICIARY_HIGH_VALUE`).
- **Corrective Action & Prevention**:
  - FastAPI `/api/v1/risk/score` emits `CRITICAL` alert for `OPERATIONS_ANALYST` queue with explicit disclaimer: *"Decision support signal only; risk scores are not proof of fraud and require analyst review."*

---

## Verification

```bash
npm --workspace=services/api test -- tests/integration/capstone-incident-simulation.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
