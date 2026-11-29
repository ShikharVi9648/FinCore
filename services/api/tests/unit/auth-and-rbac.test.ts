import { describe, expect, it, vi } from 'vitest';
import { UserRole } from '@prisma/client';
import {
  generateBase32Secret,
  generateTotpCode,
  hashPassword,
  sha256Hex,
  signAccessToken,
  signMfaChallengeToken,
  signRefreshToken,
  verifyAccessToken,
  verifyMfaChallengeToken,
  verifyPassword,
  verifyRefreshToken,
  verifyTotpCode,
} from '../../src/modules/auth/auth.crypto.js';
import {
  assertPermission,
  assertResourceOwnershipOrPermission,
  hasPermission,
} from '../../src/modules/auth/rbac.js';
import { redactSensitive } from '../../src/lib/logger.js';

describe('Assessment 04: Financial Identity, MFA, RBAC & Audit Security', () => {
  it('hashes passwords with bcrypt and never matches plaintext or wrong passwords', async () => {
    const hash = await hashPassword('SuperSecret!2026');
    expect(hash).not.toBe('SuperSecret!2026');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword('SuperSecret!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('signs and verifies access, refresh, and MFA challenge JWTs with strict type separation', () => {
    const access = signAccessToken({ sub: 'user-1', email: 'alice@fincore.sim', role: UserRole.CUSTOMER });
    const decoded = verifyAccessToken(access);
    expect(decoded.sub).toBe('user-1');
    expect(decoded.role).toBe(UserRole.CUSTOMER);

    const refresh = signRefreshToken({ sub: 'user-1', familyId: 'fam-1', jti: 'tok-1' });
    const decodedRefresh = verifyRefreshToken(refresh);
    expect(decodedRefresh.familyId).toBe('fam-1');

    // Cross-token confusion must fail
    expect(() => verifyAccessToken(refresh)).toThrow();
    expect(() => verifyRefreshToken(access)).toThrow();

    const mfaChallenge = signMfaChallengeToken('user-1');
    expect(verifyMfaChallengeToken(mfaChallenge).sub).toBe('user-1');
    expect(() => verifyAccessToken(mfaChallenge)).toThrow();
  });

  it('validates simulated RFC-6238 TOTP MFA codes and rejects invalid/malformed codes', () => {
    const secret = generateBase32Secret();
    const now = 1_760_000_000_000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, '000000', now)).toBe(false);
    expect(verifyTotpCode(secret, 'abc123', now)).toBe(false);
  });

  it('enforces 5-role RBAC permission boundaries and resource-level ownership', () => {
    // Customer can transfer & view own wallet, cannot freeze accounts or resolve disputes
    expect(hasPermission(UserRole.CUSTOMER, 'TRANSFER_CREATE')).toBe(true);
    expect(hasPermission(UserRole.CUSTOMER, 'ACCOUNT_FREEZE')).toBe(false);
    expect(() => assertPermission(UserRole.CUSTOMER, 'RECONCILE_RUN')).toThrow();

    // Support agent can read disputes & risk alerts, cannot execute refunds or freeze accounts
    expect(hasPermission(UserRole.SUPPORT_AGENT, 'DISPUTE_READ_ALL')).toBe(true);
    expect(hasPermission(UserRole.SUPPORT_AGENT, 'REFUND_EXECUTE')).toBe(false);

    // Operations analyst can resolve disputes, read audit logs, run reconciliation, cannot execute refunds
    expect(hasPermission(UserRole.OPERATIONS_ANALYST, 'DISPUTE_RESOLVE')).toBe(true);
    expect(hasPermission(UserRole.OPERATIONS_ANALYST, 'AUDIT_READ')).toBe(true);
    expect(hasPermission(UserRole.OPERATIONS_ANALYST, 'REFUND_EXECUTE')).toBe(false);

    // Finance admin can execute refunds, reversals, and freeze accounts
    expect(hasPermission(UserRole.FINANCE_ADMIN, 'REFUND_EXECUTE')).toBe(true);
    expect(hasPermission(UserRole.FINANCE_ADMIN, 'ACCOUNT_FREEZE')).toBe(true);

    // Resource-level ownership check
    expect(() =>
      assertResourceOwnershipOrPermission(
        { id: 'alice-id', role: UserRole.CUSTOMER },
        'alice-id',
        'AUDIT_READ',
      ),
    ).not.toThrow();

    // Customer trying to access Bob's wallet must fail
    expect(() =>
      assertResourceOwnershipOrPermission(
        { id: 'alice-id', role: UserRole.CUSTOMER },
        'bob-id',
        'AUDIT_READ',
      ),
    ).toThrow(/permission/i);

    // Analyst with override permission can inspect
    expect(() =>
      assertResourceOwnershipOrPermission(
        { id: 'analyst-id', role: UserRole.OPERATIONS_ANALYST },
        'bob-id',
        'AUDIT_READ',
      ),
    ).not.toThrow();
  });

  it('redacts sensitive credential fields before logging or auditing', () => {
    const sanitized = redactSensitive({
      email: 'alice@fincore.sim',
      password: 'plaintext-secret',
      refreshToken: 'tok-xyz',
      mfaSecret: 'BASE32SECRET',
      nested: { authorization: 'Bearer 123' },
    }) as Record<string, unknown>;

    expect(sanitized.email).toBe('alice@fincore.sim');
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.refreshToken).toBe('[REDACTED]');
    expect(sanitized.mfaSecret).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
    expect(sha256Hex('raw-token')).toHaveLength(64);
  });

  it('requires valid, unconsumed, purpose-matching reauthentication token (failure path)', async () => {
    const { requireReauth } = await import('../../src/middleware/authMiddleware.js');
    const middleware = requireReauth('REFUND');
    const next = vi.fn();

    // Missing X-Reauth-Token header must fail with ForbiddenError
    await middleware(
      {
        user: { id: 'u1', email: 'f@fincore.sim', role: UserRole.FINANCE_ADMIN },
        header: () => undefined,
      } as unknown as import('express').Request,
      {} as import('express').Response,
      next,
    );

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.statusCode).toBe(403);
    expect(err.code).toBe('REAUTH_REQUIRED');
  });
});
