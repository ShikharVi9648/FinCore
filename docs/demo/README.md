# FinCore Submission Demo Video

- **Video File**: [`fincore-submission-demo.mp4`](./fincore-submission-demo.mp4) (1920×1080 H.264 MP4 with narrated walkthrough)
- **Environment**: Live local stack (`Next.js` on `:3000`, `Express API` on `:4000`, `FastAPI` on `:8000`, `PostgreSQL` & `Redis` in Docker)

## Walkthrough Scenes

1. **Overview & Architecture**: FinCore multi-service architecture across Assessments 01–15.
2. **Customer Sign-In & Simulated 2-Step MFA**: Logging in as `alice@fincore.sim` and completing RFC-6238 TOTP MFA verification via `/auth/mfa/verify`.
3. **Customer Wallet & Balances**: Simulated balance cards, explicit simulation banner, beneficiaries, and transaction history.
4. **Atomic Double-Entry Transfer**: Sending `$25.00` simulated USD to `FC-1000-0002` with `Idempotency-Key` and observing the settled ledger state.
5. **RBAC Boundary (`403 Access Denied`)**: Confirming `CUSTOMER` role is blocked from `/ops`.
6. **Operations Console**: Signing in as `analyst@fincore.sim` (`OPERATIONS_ANALYST`) to inspect settled volume KPIs, dispute queue, and risk decision-support notice.
7. **FastAPI Risk & Decimal Math (`/docs`)**: Live Swagger UI for velocity risk scoring and exact `Decimal` calculations.
8. **Automated Verification & Security Drills**: Summary of Vitest (`48/48`), RTL (`5/5`), Pytest (`10/10`), governance checks, AES-256 restore drill, and GitHub tags (`assessment-01` .. `assessment-15`, `v1.0.0`).

## Known Limitations (Educational Sandbox)
- Payment provider (`SANDBOX_PAY`), MFA delivery, and Email/SMS notifications (`SANDBOX_NOTIFY`) operate strictly in simulated/test mode with synthetic data.
- No real funds, live payment networks, or real banking credentials are used.
