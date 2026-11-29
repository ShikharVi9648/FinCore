import { Router } from 'express';
import { z } from 'zod';
import { NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission } from '../../middleware/authMiddleware.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { assertResourceOwnershipOrPermission } from '../auth/rbac.js';

export const walletsRouter = Router();

const createWalletSchema = z.object({
  accountId: z.string().uuid(),
  label: z.string().min(2).max(80),
  dailyTransferLimit: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
});

const updateLimitSchema = z.object({
  dailyTransferLimit: z.string().regex(/^\d+(\.\d{1,4})?$/),
  label: z.string().min(2).max(80).optional(),
});

walletsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const wallets = await prisma.wallet.findMany({
      where: { userId: req.user!.id },
      include: { account: true },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
    });
    res.status(200).json({ data: wallets, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

walletsRouter.post('/', requireAuth, requirePermission('WALLET_WRITE_OWN'), async (req, res, next) => {
  try {
    const body = createWalletSchema.parse(req.body);
    const account = await prisma.account.findUnique({ where: { id: body.accountId } });
    if (!account) throw new NotFoundError('Account not found');
    assertResourceOwnershipOrPermission(req.user!, account.userId);

    const wallet = await prisma.wallet.create({
      data: {
        userId: req.user!.id,
        accountId: account.id,
        label: body.label.trim(),
        currency: account.currency,
        dailyTransferLimit: body.dailyTransferLimit ?? '10000.0000',
      },
      include: { account: true },
    });

    res.status(201).json({ data: wallet, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

walletsRouter.patch('/:id', requireAuth, requirePermission('WALLET_WRITE_OWN'), async (req, res, next) => {
  try {
    const body = updateLimitSchema.parse(req.body);
    const existing = await prisma.wallet.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw new NotFoundError('Wallet not found');
    assertResourceOwnershipOrPermission(req.user!, existing.userId);

    const updated = await prisma.wallet.update({
      where: { id: existing.id },
      data: {
        dailyTransferLimit: body.dailyTransferLimit,
        ...(body.label ? { label: body.label.trim() } : {}),
      },
      include: { account: true },
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'WALLET_UPDATED',
      resourceType: 'Wallet',
      resourceId: updated.id,
      requestId: req.requestId,
      metadata: { dailyTransferLimit: body.dailyTransferLimit },
    });

    res.status(200).json({ data: updated, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});
