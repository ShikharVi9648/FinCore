# Assessment 06 — FastAPI Risk Analytics

## Objective
Create a bounded FastAPI analytics service for transaction velocity, unusual patterns, risk flags, and operations reporting using synthetic data, explicitly stating that risk scores are decision support rather than proof of fraud.

## Key Design & Implementation
- **Service Boundary**: `services/analytics` owns stateless risk scoring, financial math, and aggregation endpoints without duplicating authoritative ledger state.
- **Internal Service Authentication**: Sensitive endpoints require `X-Internal-Api-Key`.
- **Heuristic Signals (`risk_engine.py`)**:
  - `HIGH_VELOCITY_1H` / `ELEVATED_VELOCITY_1H`
  - `AMOUNT_SPIKE_VS_BASELINE` (>3x historical baseline average)
  - `LARGE_SINGLE_TRANSFER` & `NEW_BENEFICIARY_HIGH_VALUE`
  - `POTENTIAL_STRUCTURING_PATTERN`
  - `OFF_HOURS_LARGE_TRANSFER`
- **Decision-Support Disclaimer**: Every risk score and operations report explicitly includes:
  > *"Decision support signal only; risk scores are not proof of fraud and require analyst review."*

## Verification

```bash
services/analytics/.venv/bin/pytest services/analytics/tests/test_risk_api.py -v
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
