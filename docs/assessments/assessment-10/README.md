# Assessment 10 — Git and Change Governance

## Objective
Maintain reviewed changes for ledger and calculation logic, protected branches, migration reviews, semantic commits, release tags, and a documented safe hotfix workflow.

## Governance Controls Implemented
1. **Code Ownership (`.github/CODEOWNERS`)**: Requires explicit ledger, DBA, security, and quant owner sign-off on `services/api/src/modules/ledger/`, `services/api/src/modules/transfers/`, `services/api/src/modules/auth/`, `services/api/prisma/migrations/`, and `services/analytics/src/`.
2. **Pull Request & Migration Review Gate (`.github/pull_request_template.md`)**: Mandatory checklist covering ledger invariants, migration backward-compatibility, server-side authorization, and secret hygiene.
3. **Semantic Commits (`.githooks/commit-msg`)**: Enforces Conventional Commits (`feat|fix|docs|test|chore|ci|refactor(scope): description`). Enable locally via:
   ```bash
   git config core.hooksPath .githooks
   ```
4. **Branch Protection Policy (for GitHub `main` branch)**:
   - Require pull request before merging (>= 2 approvals for ledger/migration changes via CODEOWNERS)
   - Require status checks to pass (`ci.yml` test, lint, secret scan, image scan)
   - Require linear/signed commit history; block force-pushes and deletions
5. **Release Tagging**:
   - Assessment milestones tagged (`assessment-01` .. `assessment-15`) and semantic release tags (`v0.1.0`, `v0.1.1-hotfix`).

## Safe Hotfix Workflow
When a critical bug is discovered in production release `v0.1.0`:
1. Branch from the release tag:
   ```bash
   git checkout -b hotfix/fix-ledger-rounding v0.1.0
   ```
2. Implement the minimal fix + regression test, commit with `fix(ledger): ...`, and open PR with CODEOWNERS review + full CI suite.
3. Merge into `main` (or tag `v0.1.1`) and cherry-pick/forward-port cleanly to active integration branches so the fix is never lost.

## Verification

```bash
bash scripts/check-governance.sh
```

## Captured Evidence
See [evidence/governance-check.txt](./evidence/governance-check.txt) and `git log --oneline --decorate`.
