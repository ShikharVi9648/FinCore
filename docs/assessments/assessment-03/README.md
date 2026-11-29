# Assessment 03 — Double-Entry Ledger Database

## Objective
Design `users`, `accounts`, `wallets`, `beneficiaries`, `ledger_transactions`, `ledger_entries`, `holds`, `settlements`, and `audit_logs` in PostgreSQL with immutable ledger entries, valid references, fixed-point precision (`DECIMAL(19, 4)`), and database-level constraints.

## Key Design Decisions & Trade-Offs

1. **ORM + Raw SQL Migration Hybrid (`Prisma` + PostgreSQL Triggers/Checks)**
   - **Choice:** Prisma manages typed queries and schema modeling (`services/api/prisma/schema.prisma`), while `services/api/prisma/migrations/0001_init_double_entry_ledger/migration.sql` adds database-enforced `CHECK` constraints and triggers that Prisma schema syntax cannot express natively.
   - **Trade-off:** Slightly more migration discipline required compared to pure ORM push, in exchange for database-level guarantees that no application bug or ad-hoc SQL can violate ledger integrity.

2. **Fixed-Point Precision (`DECIMAL(19, 4)`) & Node `BigInt` Scaling**
   - Monetary amounts are stored in PostgreSQL as `DECIMAL(19, 4)` and processed in Node.js using `BigInt` scaled by `10,000` (`services/api/src/lib/decimal.ts`), eliminating IEEE-754 binary floating-point rounding drift.

3. **Immutability & Compensating Entries**
   - PostgreSQL trigger `trg_ledger_entries_immutable` (`BEFORE UPDATE OR DELETE`) rejects any mutation or deletion on `ledger_entries` and `audit_logs` (`SQLSTATE 42501`).
   - Corrections, refunds, and reversals always append new compensating `LedgerTransaction` + `LedgerEntry` rows referencing `parent_transaction_id`.

4. **Balanced Double-Entry Enforcement**
   - Application layer (`validateLedgerLegs`) checks `SUM(DEBIT) === SUM(CREDIT)` before opening writes.
   - Database layer (`trg_ledger_entries_balanced` — `DEFERRABLE INITIALLY DEFERRED` constraint trigger) re-verifies at transaction `COMMIT` time that every settled/reversed transaction has at least 2 entries and `SUM(DEBIT) = SUM(CREDIT)`.

5. **Concurrency & Deadlock Prevention**
   - Transfers lock all involved `accounts` rows using `SELECT ... FOR UPDATE` sorted deterministically by `id ASC` (`sortAccountIdsForLocking`), preventing circular AB/BA lock waits.
   - `available_balance <= balance` and non-negative customer balances are enforced both in code and via `CHECK` constraints (`accounts_customer_non_negative_chk`, `accounts_available_le_balance_chk`).

## Setup & Verification

```bash
# Generate Prisma client
npm --workspace=services/api run prisma:generate

# Run automated unit tests for ledger invariants & decimal precision
npm --workspace=services/api test -- tests/unit/ledger-schema-and-engine.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt) for captured test execution results.
