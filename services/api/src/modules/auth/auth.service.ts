import { AccountType, UserRole, UserStatus } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env.js';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  generateBase32Secret,
  generateOpaqueToken,
  generateTotpCode,
  hashPassword,
  sha256Hex,
  signAccessToken,
  signMfaChallengeToken,
  signRefreshToken,
  verifyMfaChallengeToken,
  verifyPassword,
  verifyRefreshToken,
  verifyTotpCode,
} from './auth.crypto.js';

export interface RequestMeta {
  requestId: string;
  ipAddress?: string;
  userAgent?: string;
}

function generateAccountNumber(): string {
  const part1 = Math.floor(1000 + Math.random() * 9000);
  const part2 = Math.floor(1000 + Math.random() * 9000);
  return `FC-${part1}-${part2}`;
}

async function issueTokenPair(
  user: { id: string; email: string; role: UserRole },
  familyId = uuidv4(),
) {
  const jti = uuidv4();
  const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role });
  const refreshToken = signRefreshToken({ sub: user.id, familyId, jti });

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const stored = await prisma.refreshToken.create({
    data: {
      id: jti,
      userId: user.id,
      tokenHash: sha256Hex(refreshToken),
      familyId,
      expiresAt,
    },
  });

  return { accessToken, refreshToken, refreshTokenId: stored.id, familyId };
}

export async function registerCustomer(
  input: { email: string; password: string; fullName: string; currency?: string },
  meta: RequestMeta,
) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(input.password);
  const currency = input.currency ?? 'USD';

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        fullName: input.fullName.trim(),
        role: UserRole.CUSTOMER,
        status: UserStatus.ACTIVE,
      },
    });

    const account = await tx.account.create({
      data: {
        userId: user.id,
        accountNumber: generateAccountNumber(),
        accountType: AccountType.CUSTOMER_CHECKING,
        currency,
        balance: '0.0000',
        availableBalance: '0.0000',
      },
    });

    const wallet = await tx.wallet.create({
      data: {
        userId: user.id,
        accountId: account.id,
        label: `Primary ${currency} Wallet`,
        currency,
        isPrimary: true,
        dailyTransferLimit: '10000.0000',
      },
    });

    await recordAuditLog(
      {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'USER_REGISTERED',
        resourceType: 'User',
        resourceId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { email, accountId: account.id, walletId: wallet.id },
      },
      tx,
    );

    return { user, account, wallet };
  });

  const tokens = await issueTokenPair(result.user);

  return {
    user: {
      id: result.user.id,
      email: result.user.email,
      fullName: result.user.fullName,
      role: result.user.role,
      mfaEnabled: result.user.mfaEnabled,
    },
    account: result.account,
    wallet: result.wallet,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
  };
}

export async function loginUser(input: { email: string; password: string }, meta: RequestMeta) {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    await recordAuditLog({
      actorUserId: user?.id ?? null,
      actorRole: user?.role ?? 'ANONYMOUS',
      action: 'LOGIN_FAILED',
      resourceType: 'AuthSession',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { email },
    });
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.status !== UserStatus.ACTIVE) {
    throw new ForbiddenError(`Account is ${user.status}`, 'ACCOUNT_DISABLED');
  }

  if (user.mfaEnabled) {
    const mfaChallengeToken = signMfaChallengeToken(user.id);
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'LOGIN_MFA_CHALLENGE_ISSUED',
      resourceType: 'AuthSession',
      resourceId: user.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    const includeLocalSimHint = env.NODE_ENV === 'development' && env.APP_ENV === 'local' && user.mfaSecret;
    return {
      mfaRequired: true,
      mfaChallengeToken,
      ...(includeLocalSimHint ? { simulatedMfaCode: generateTotpCode(user.mfaSecret!) } : {}),
    };
  }

  const tokens = await issueTokenPair(user);
  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'LOGIN_SUCCEEDED',
    resourceType: 'AuthSession',
    resourceId: user.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    mfaRequired: false,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      mfaEnabled: user.mfaEnabled,
    },
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
  };
}

export async function verifyLoginMfa(
  input: { mfaChallengeToken: string; code: string },
  meta: RequestMeta,
) {
  const challenge = verifyMfaChallengeToken(input.mfaChallengeToken);
  const user = await prisma.user.findUnique({ where: { id: challenge.sub } });
  if (!user || !user.mfaEnabled || !user.mfaSecret) {
    throw new UnauthorizedError('MFA is not configured for this user');
  }

  if (!verifyTotpCode(user.mfaSecret, input.code)) {
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'MFA_VERIFICATION_FAILED',
      resourceType: 'AuthSession',
      resourceId: user.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new UnauthorizedError('Invalid MFA verification code', 'INVALID_MFA_CODE');
  }

  const tokens = await issueTokenPair(user);
  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'LOGIN_MFA_SUCCEEDED',
    resourceType: 'AuthSession',
    resourceId: user.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      mfaEnabled: user.mfaEnabled,
    },
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
  };
}

export async function setupUserMfa(userId: string, meta: RequestMeta) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User not found');

  const secret = generateBase32Secret();
  await prisma.user.update({
    where: { id: userId },
    data: { mfaSecret: secret, mfaEnabled: true },
  });

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'MFA_ENABLED',
    resourceType: 'User',
    resourceId: user.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    mfaEnabled: true,
    simulatedSecret: secret,
    otpauthUri: `otpauth://totp/FinCore-Sim:${encodeURIComponent(user.email)}?secret=${secret}&issuer=FinCore-Sim`,
  };
}

export async function rotateRefreshToken(rawRefreshToken: string, meta: RequestMeta) {
  const decoded = verifyRefreshToken(rawRefreshToken);
  const tokenHash = sha256Hex(rawRefreshToken);

  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!existing) {
    throw new UnauthorizedError('Refresh token not recognized');
  }

  // Reuse detection: if a rotated/revoked token is replayed, revoke the entire token family!
  if (existing.revokedAt !== null) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog({
      actorUserId: existing.userId,
      actorRole: existing.user.role,
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
      resourceType: 'RefreshToken',
      resourceId: existing.familyId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new UnauthorizedError('Refresh token reuse detected; session family revoked', 'TOKEN_REUSE_REVOKED');
  }

  if (existing.expiresAt < new Date()) {
    throw new UnauthorizedError('Refresh token expired');
  }

  if (existing.user.status !== UserStatus.ACTIVE) {
    throw new ForbiddenError('Account is disabled');
  }

  const next = await issueTokenPair(existing.user, existing.familyId);
  await prisma.refreshToken.update({
    where: { id: existing.id },
    data: {
      revokedAt: new Date(),
      replacedByTokenId: next.refreshTokenId,
    },
  });

  return {
    accessToken: next.accessToken,
    refreshToken: next.refreshToken,
  };
}

export async function logoutSession(rawRefreshToken: string, userId: string, role: UserRole, meta: RequestMeta) {
  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (existing && existing.userId === userId) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await recordAuditLog({
    actorUserId: userId,
    actorRole: role,
    action: 'LOGOUT',
    resourceType: 'AuthSession',
    resourceId: existing?.familyId ?? null,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function issueReauthToken(
  userId: string,
  input: { password: string; purpose: string; mfaCode?: string },
  meta: RequestMeta,
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User not found');

  if (!(await verifyPassword(input.password, user.passwordHash))) {
    await recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'REAUTH_FAILED',
      resourceType: 'ReauthSession',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { purpose: input.purpose },
    });
    throw new UnauthorizedError('Reauthentication password incorrect', 'REAUTH_INVALID_PASSWORD');
  }

  if (user.mfaEnabled) {
    if (!input.mfaCode || !user.mfaSecret || !verifyTotpCode(user.mfaSecret, input.mfaCode)) {
      throw new ValidationError('Valid MFA code is required for sensitive action reauthentication');
    }
  }

  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + env.REAUTH_TTL_SECONDS * 1000);

  await prisma.reauthSession.create({
    data: {
      userId: user.id,
      tokenHash: sha256Hex(rawToken),
      purpose: input.purpose,
      expiresAt,
    },
  });

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    action: 'REAUTH_ISSUED',
    resourceType: 'ReauthSession',
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { purpose: input.purpose, expiresAt: expiresAt.toISOString() },
  });

  return {
    reauthToken: rawToken,
    purpose: input.purpose,
    expiresAt: expiresAt.toISOString(),
  };
}
