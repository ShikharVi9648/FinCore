import { Router } from 'express';
import { TransactionStatus, TransactionType } from '@prisma/client';
import { z } from 'zod';
import { NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission, requireReauth } from '../../middleware/authMiddleware.js';
import { hasPermission } from '../auth/rbac.js';
import { executeTransfer, reverseTransaction } from './transfers.service.js';

export const transfersRouter = Router();

const createTransferSchema = z
  .object({
    fromAccountId: z.string().uuid(),
    toAccountId: z.string().uuid().optional(),
    toAccountNumber: z.string().min(4).max(34).optional(),
    amount: z.string().regex(/^\d+(\.\d{1,4})?$/),
    currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
    description: z.string().min(2).max(255).default('Peer transfer'),
  })
  .refine((d) => Boolean(d.toAccountId || d.toAccountNumber), {
    message: 'Either toAccountId or toAccountNumber is required',
  });

const reverseSchema = z.object({
  reason: z.string().min(3).max(255),
});

transfersRouter.post('/', requireAuth, requirePermission('TRANSFER_CREATE'), async (req, res, next) => {
  try {
    const body = createTransferSchema.parse(req.body);
    const idempotencyKey = req.header('idempotency-key') ?? '';
    const result = await executeTransfer(
      req.user!,
      { ...body, idempotencyKey },
      req.requestId,
    );

    if (result.replayed) {
      res.setHeader('X-Idempotent-Replay', 'true');
    }
    res.status(result.status).json({
      data: result.transaction,
      replayed: result.replayed,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

transfersRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const skip = (page - 1) * limit;

    const status = req.query.status as TransactionStatus | undefined;
    const type = req.query.type as TransactionType | undefined;

    const canViewAll = hasPermission(req.user!.role, 'OPS_REPORT_READ') && req.query.scope === 'all';

    const where = {
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
      ...(canViewAll
        ? {}
        : {
            OR: [
              { initiatedByUserId: req.user!.id },
              { entries: { some: { account: { userId: req.user!.id } } } },
            ],
          }),
    };

    const [items, total] = await Promise.all([
      prisma.ledgerTransaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          entries: {
            include: { account: { select: { id: true, accountNumber: true, accountType: true } } },
          },
        },
      }),
      prisma.ledgerTransaction.count({ where }),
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

transfersRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const txn = await prisma.ledgerTransaction.findUnique({
      where: { id: String(req.params.id) },
      include: {
        entries: { include: { account: { select: { id: true, userId: true, accountNumber: true } } } },
        settlement: true,
        disputes: true,
      },
    });
    if (!txn) throw new NotFoundError('Transaction not found');

    const isOwner =
      txn.initiatedByUserId === req.user!.id ||
      txn.entries.some((e) => e.account.userId === req.user!.id);

    if (!isOwner && !hasPermission(req.user!.role, 'OPS_REPORT_READ')) {
      throw new NotFoundError('Transaction not found');
    }

    res.status(200).json({ data: txn, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

transfersRouter.post(
  '/:id/reverse',
  requireAuth,
  requirePermission('REVERSAL_EXECUTE'),
  requireReauth('REVERSAL'),
  async (req, res, next) => {
    try {
      const body = reverseSchema.parse(req.body);
      const reversal = await reverseTransaction(req.user!, String(req.params.id), body.reason, req.requestId);
      res.status(201).json({ data: reversal, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);
