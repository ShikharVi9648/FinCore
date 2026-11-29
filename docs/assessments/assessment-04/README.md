# Assessment 04 — Financial Identity and Authorization

## Objective
Implement secure sessions, MFA simulation, role-based operations access, transaction confirmation, sensitive-action reauthentication, and audit trails without storing plaintext credentials.

## Key Design Decisions & Trade-Offs

1. **Password & Token Storage**
   - Passwords are hashed using `bcryptjs` (cost factor 10).
   - Refresh tokens and reauthentication tokens are hashed with `SHA-256` before persistence in `refresh_tokens` and `reauth_sessions` so database snapshots cannot be used to hijack active sessions.

2. **Refresh Token Rotation & Reuse Detection**
   - Every `/api/v1/auth/refresh` call rotates the refresh token within a `familyId`.
   - If a previously rotated/revoked refresh token is presented again, the API immediately revokes the entire `familyId` and writes a `REFRESH_TOKEN_REUSE_DETECTED` audit event.

3. **MFA Simulation (RFC 6238 TOTP)**
   - Users with `mfaEnabled = true` receive a short-lived (`5m`) `mfaChallengeToken` from `/login` and must complete `/mfa/verify` with a 6-digit TOTP code before receiving access/refresh tokens.

4. **5-Role RBAC & Resource-Level Authorization**
   - Enforces server-side RBAC across `CUSTOMER`, `SUPPORT_AGENT`, `OPERATIONS_ANALYST`, `FINANCE_ADMIN`, and `PLATFORM_ADMIN` (`services/api/src/modules/auth/rbac.ts`).
   - Resource-level ownership (`assertResourceOwnershipOrPermission`) ensures customers can only read/transact on their own accounts, wallets, beneficiaries, and disputes.

5. **Sensitive-Action Reauthentication (`X-Reauth-Token`)**
   - Operations such as `REFUND`, `REVERSAL`, `ACCOUNT_FREEZE`, `HIGH_VALUE_TRANSFER`, and `LIMIT_CHANGE` require a purpose-bound, single-use `X-Reauth-Token` issued via `POST /api/v1/auth/reauth`.

6. **Immutable Audit Trail & Secret Redaction**
   - `recordAuditLog` appends immutable records to `audit_logs` (enforced by PostgreSQL trigger) with automatic key redaction (`services/api/src/lib/logger.ts`).

## Setup & Verification

```bash
npm --workspace=services/api test -- tests/unit/auth-and-rbac.test.ts
```

## Captured Evidence
See [evidence/test-output.txt](./evidence/test-output.txt).
