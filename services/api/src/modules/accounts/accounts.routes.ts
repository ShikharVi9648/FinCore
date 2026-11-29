import { Router } from 'express';
import { AccountStatus, AccountType } from '@prisma/client';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission, requireReauth } from '../../middleware/authMiddleware.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { assertResourceOwnershipOrPermission, hasPermission } from '../auth/rbac.js';

export const accountsRouter = Router();

const createAccountSchema = z.object({
  accountType: z.enum(['CUSTOMER_CHECKING', 'CUSTOMER_SAVINGS']).default('CUSTOMER_CHECKING'),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
});

const updateAccountStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'FROZEN', 'CLOSED']),
  reason: z.string().min(3).max(255),
});

accountsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip = (page - 1) * limit;

    const canViewAll = hasPermission(req.user!.role, 'OPS_REPORT_READ') && req.query.scope === 'all';
    const where = canViewAll ? {} : { userId: req.user!.id };

    const [items, total] = await Promise.all([
      prisma.account.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { wallets: true },
      }),
      prisma.account.count({ where }),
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

accountsRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const account = await prisma.account.findUnique({
      where: { id: String(req.params.id) },
      include: { wallets: true, holds: { where: { status: 'ACTIVE' } } },
    });
    if (!account) {
      throw new NotFoundError('Account not found');
    }
    assertResourceOwnershipOrPermission(req.user!, account.userId, 'OPS_REPORT_READ');

    res.status(200).json({ data: account, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

accountsRouter.post('/', requireAuth, requirePermission('WALLET_WRITE_OWN'), async (req, res, next) => {
  try {
    const body = createAccountSchema.parse(req.body);
    const accNum = `FC-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}`;

    const created = await prisma.$transaction(async (tx) => {
      const account = await tx.account.create({
        data: {
          userId: req.user!.id,
          accountNumber: accNum,
          accountType: body.accountType as AccountType,
          currency: body.currency,
          balance: '0.0000',
          availableBalance: '0.0000',
        },
      });

      const wallet = await tx.wallet.create({
        data: {
          userId: req.user!.id,
          accountId: account.id,
          label: `${body.accountType === 'CUSTOMER_SAVINGS' ? 'Savings' : 'Checking'} ${body.currency} Wallet`,
          currency: body.currency,
          isPrimary: false,
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ACCOUNT_CREATED',
          resourceType: 'Account',
          resourceId: account.id,
          requestId: req.requestId,
          metadata: { accountNumber: accNum, currency: body.currency },
        },
        tx,
      );

      return { account, wallet };
    });

    res.status(201).json({ data: created, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

accountsRouter.patch(
  '/:id/status',
  requireAuth,
  requirePermission('ACCOUNT_FREEZE'),
  requireReauth('ACCOUNT_FREEZE'),
  async (req, res, next) => {
    try {
      const body = updateAccountStatusSchema.parse(req.body);
      const existing = await prisma.account.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) throw new NotFoundError('Account not found');

      if (existing.accountType.startsWith('SYSTEM_')) {
        throw new ValidationError('System ledger accounts cannot be frozen or closed');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const acc = await tx.account.update({
          where: { id: existing.id },
          data: { status: body.status as AccountStatus },
        });
        await recordAuditLog(
          {
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'ACCOUNT_STATUS_CHANGED',
            resourceType: 'Account',
            resourceId: acc.id,
            requestId: req.requestId,
            metadata: { previousStatus: existing.status, newStatus: body.status, reason: body.reason },
          },
          tx,
        );
        return acc;
      });

      res.status(200).json({ data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);
