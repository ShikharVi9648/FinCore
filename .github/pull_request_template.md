## Summary
Describe the change, assessment reference, and business/technical motivation.

## Change Classification
- [ ] Feature (`feat:`)
- [ ] Bug fix / Hotfix (`fix:`)
- [ ] Database Migration (`services/api/prisma/migrations/`)
- [ ] Ledger / Financial Calculation Logic

## Mandatory Financial Engineering Checklist
- [ ] No real secrets, PII, or production banking credentials committed (`.env.example` placeholders only)
- [ ] Server-side validation & RBAC authorization enforced
- [ ] Double-entry ledger balance invariant (`SUM(DEBIT) == SUM(CREDIT)`) preserved
- [ ] If touching `prisma/migrations/`: migration is backward-compatible, uses explicit constraints, and has a tested rollback/recovery plan
- [ ] Automated tests added for main success path, invalid input, authorization/boundary, and failure path
- [ ] Documentation / OpenAPI contracts updated if API surface changed
