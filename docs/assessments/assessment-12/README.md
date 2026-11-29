# Assessment 12 — Ledger and Payment Testing

## Objective
Verify insufficient funds, duplicate requests, concurrent transfers, reversals, webhook replay, rounding boundaries, failed settlement transitions, and global ledger balance invariants (`SUM(DEBIT) == SUM(CREDIT)`).

## Test Matrix (`services/api/tests/integration/ledger-payment-suite.test.ts`)
1. **Insufficient Funds & Hold Boundaries**: Rejects debits exceeding `availableBalance` even when total `balance` is higher.
2. **Duplicate Requests**: Idempotency-Key replays return cached success without re-debiting; payload mismatch returns `409 Conflict`.
3. **Concurrent Transfers**: 6 parallel competing transfers only permit balance-backed operations; system total remains invariant.
4. **Reversals**: Compensating entries invert original legs, restoring exact balances, and block double reversal.
5. **Webhook Replay**: HMAC-SHA256 verification enforces 300s timestamp window and deduplication.
6. **Rounding Boundaries**: Exact 4-decimal `BigInt` / `Decimal` math with `ROUND_HALF_EVEN` fee rounding boundaries.
7. **Failed Settlement**: Terminal `FAILED` state cannot transition to `SETTLED`.
8. **Global Ledger Balance Invariant**: `SUM(DEBIT) == SUM(CREDIT)` holds across multi-hop transfer chains.

## Verification

```bash
npm --workspace=services/api test -- tests/integration/ledger-payment-suite.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
