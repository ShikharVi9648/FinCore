import { NextFunction, Request, Response } from 'express';
import { UserRole } from '@prisma/client';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { sha256Hex, verifyAccessToken } from '../modules/auth/auth.crypto.js';
import { assertPermission, Permission } from '../modules/auth/rbac.js';

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing or invalid Authorization Bearer token'));
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError(`Access restricted to roles: ${allowedRoles.join(', ')}`));
      return;
    }
    next();
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    try {
      assertPermission(req.user.role, permission);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Enforces single-use reauthentication token (`X-Reauth-Token`) for sensitive
 * operations (e.g., high-value transfers, refunds, reversals, account freeze).
 */
export function requireReauth(expectedPurpose: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const rawToken = req.header('x-reauth-token');
      if (!rawToken) {
        throw new ForbiddenError(
          `Sensitive action "${expectedPurpose}" requires X-Reauth-Token`,
          'REAUTH_REQUIRED',
        );
      }

      const tokenHash = sha256Hex(rawToken);
      const session = await prisma.reauthSession.findUnique({ where: { tokenHash } });
      if (
        !session ||
        session.userId !== req.user.id ||
        session.purpose !== expectedPurpose ||
        session.consumedAt !== null ||
        session.expiresAt < new Date()
      ) {
        throw new ForbiddenError('Invalid, expired, or mismatched reauthentication token', 'REAUTH_INVALID');
      }

      // Atomic compare-and-consume to prevent replay
      const updated = await prisma.reauthSession.updateMany({
        where: { id: session.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (updated.count !== 1) {
        throw new ForbiddenError('Reauthentication token already consumed', 'REAUTH_REPLAYED');
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
