# Assessment 05 — Python Financial Calculations

## Objective
Implement fee, interest, statement, and reconciliation calculations using Python `Decimal` rather than binary floating-point, including explicit rounding rules (`ROUND_HALF_EVEN` / `ROUND_HALF_UP`), boundary tests, and a correctness benchmark.

## Module Highlights (`services/analytics/src/fincore_analytics/calculations.py`)
- **Strict Type Guard (`to_decimal`)**: Rejects Python `float`, `NaN`, and `Infinity` inputs at runtime so IEEE-754 drift can never enter financial calculations.
- **Transfer Fee Engine (`calculate_fee`)**: Basis-point calculation with free tier (`< $50.00`), floor (`$0.25`), and cap (`$25.00`).
- **Interest Accrual (`calculate_simple_interest`)**: Exact `Decimal` day-count fraction (`days / 365`) with configurable rounding mode.
- **Statement Summarization (`summarize_statement`)**: Computes exact 4-decimal debit/credit totals and closing balance invariant.
- **Settlement Reconciliation (`reconcile_settlements`)**: Detects matched records, amount/currency mismatches, missing provider settlements, and missing ledger records.
- **Correctness Benchmark (`benchmark_decimal_vs_float`)**: Demonstrates `10,000 × $0.01 = $100.00` exactness with `Decimal` vs binary drift (`99.9999999999986` etc.) with `float`.

## Verification

```bash
services/analytics/.venv/bin/pytest services/analytics/tests/test_calculations.py -v
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
