# Assessment 01 — Financial Customer & Operations Frontend

## Objective
Build responsive customer and operations dashboards (`Next.js App Router`, `TypeScript`, `Tailwind CSS`, `TanStack Query`, `Zod`) for balances, beneficiaries, transfers, transaction history, disputes, and financial reports, clearly labeling simulated balances and transaction states.

## Key Features Implemented
- **Explicit Simulation Banner & Labels**: Global top banner and per-account cards clearly indicate simulated balances with synthetic data only.
- **Customer Wallet (`/`)**:
  - Account & simulated balance cards (`ACTIVE` / `FROZEN` status badges)
  - Idempotent peer transfer form with Zod schema validation and backend error surfacing
  - Beneficiary management & saved recipients list
  - Filterable transaction history (`SETTLED`, `PENDING`, `AUTHORIZED`, `FAILED`, `REVERSED`)
  - Dispute submission & status tracking
- **Operations Console (`/ops`)**:
  - Role-gated to `SUPPORT_AGENT`, `OPERATIONS_ANALYST`, `FINANCE_ADMIN`, `PLATFORM_ADMIN` (customers see `403 Access Denied`)
  - Financial KPI summary, dispute resolution queue, and risk alerts disclaimer (*"Decision support signal only — not proof of fraud"*)
- **Accessibility & UX**: Semantic headings, `role="alert"` / `role="status"` live announcements, labeled inputs, loading/empty/error states.

## Setup & Verification

```bash
npm --workspace=apps/web run lint
npm --workspace=apps/web test
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
