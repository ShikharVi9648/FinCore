import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission } from '../../middleware/authMiddleware.js';
import {
  issueReauthToken,
  loginUser,
  logoutSession,
  registerCustomer,
  rotateRefreshToken,
  setupUserMfa,
  verifyLoginMfa,
} from './auth.service.js';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  currency: z.enum(['USD', 'EUR', 'GBP']).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const mfaVerifySchema = z.object({
  mfaChallengeToken: z.string().min(10),
  code: z.string().regex(/^\d{6}$/),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const reauthSchema = z.object({
  password: z.string().min(1),
  purpose: z.enum(['HIGH_VALUE_TRANSFER', 'REFUND', 'REVERSAL', 'ACCOUNT_FREEZE', 'LIMIT_CHANGE']),
  mfaCode: z.string().regex(/^\d{6}$/).optional(),
});

function extractMeta(req: import('express').Request) {
  return {
    requestId: req.requestId,
    ipAddress: req.ip,
    userAgent: req.header('user-agent') ?? undefined,
  };
}

authRouter.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const result = await registerCustomer(body, extractMeta(req));
    res.status(201).json({ data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const result = await loginUser(body, extractMeta(req));
    res.status(200).json({ data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/verify', async (req, res, next) => {
  try {
    const body = mfaVerifySchema.parse(req.body);
    const result = await verifyLoginMfa(body, extractMeta(req));
    res.status(200).json({ data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/setup', requireAuth, async (req, res, next) => {
  try {
    const result = await setupUserMfa(req.user!.id, extractMeta(req));
    res.status(200).json({ data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const body = refreshSchema.parse(req.body);
    const result = await rotateRefreshToken(body.refreshToken, extractMeta(req));
    res.status(200).json({ data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    const body = refreshSchema.parse(req.body);
    await logoutSession(body.refreshToken, req.user!.id, req.user!.role, extractMeta(req));
    res.status(200).json({ data: { loggedOut: true }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reauth', requireAuth, async (req, res, next) => {
  try {
    const body = reauthSchema.parse(req.body);
    const result = await issueReauthToken(req.user!.id, body, extractMeta(req));
    res.status(200).json({ data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        mfaEnabled: true,
        createdAt: true,
      },
    });
    res.status(200).json({ data: user, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/audit-logs', requireAuth, requirePermission('AUDIT_READ'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count(),
    ]);

    res.status(200).json({
      data: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
