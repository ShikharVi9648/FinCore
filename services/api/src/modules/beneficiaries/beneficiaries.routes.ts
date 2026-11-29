import { Router } from 'express';
import { z } from 'zod';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission } from '../../middleware/authMiddleware.js';
import { assertResourceOwnershipOrPermission } from '../auth/rbac.js';

export const beneficiariesRouter = Router();

const createBeneficiarySchema = z.object({
  nickname: z.string().min(2).max(60),
  recipientName: z.string().min(2).max(120),
  bankName: z.string().min(2).max(120),
  accountNumber: z.string().min(4).max(34),
  routingCode: z.string().min(3).max(20),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
});

beneficiariesRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const items = await prisma.beneficiary.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ data: items, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

beneficiariesRouter.post('/', requireAuth, requirePermission('WALLET_WRITE_OWN'), async (req, res, next) => {
  try {
    const body = createBeneficiarySchema.parse(req.body);
    const duplicate = await prisma.beneficiary.findUnique({
      where: {
        userId_accountNumber_routingCode: {
          userId: req.user!.id,
          accountNumber: body.accountNumber.trim(),
          routingCode: body.routingCode.trim(),
        },
      },
    });
    if (duplicate) {
      throw new ConflictError('Beneficiary already exists for this account and routing code');
    }

    const created = await prisma.beneficiary.create({
      data: {
        userId: req.user!.id,
        nickname: body.nickname.trim(),
        recipientName: body.recipientName.trim(),
        bankName: body.bankName.trim(),
        accountNumber: body.accountNumber.trim(),
        routingCode: body.routingCode.trim(),
        currency: body.currency,
      },
    });

    res.status(201).json({ data: created, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

beneficiariesRouter.delete('/:id', requireAuth, requirePermission('WALLET_WRITE_OWN'), async (req, res, next) => {
  try {
    const existing = await prisma.beneficiary.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw new NotFoundError('Beneficiary not found');
    assertResourceOwnershipOrPermission(req.user!, existing.userId);

    await prisma.beneficiary.delete({ where: { id: existing.id } });
    res.status(200).json({ data: { deleted: true, id: existing.id }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});
