import { Router } from 'express';
import { DisputeStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission } from '../../middleware/authMiddleware.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { assertResourceOwnershipOrPermission, hasPermission } from '../auth/rbac.js';

export const disputesRouter = Router();

const createDisputeSchema = z.object({
  transactionId: z.string().uuid(),
  reason: z.string().min(5).max(500),
  evidence: z.record(z.unknown()).optional(),
});

const resolveDisputeSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'RESOLVED_REFUNDED', 'RESOLVED_REJECTED', 'CLOSED']),
  resolutionNotes: z.string().min(3).max(500),
});

disputesRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const canReadAll = hasPermission(req.user!.role, 'DISPUTE_READ_ALL');
    const status = req.query.status as DisputeStatus | undefined;
    const where = {
      ...(canReadAll ? {} : { raisedByUserId: req.user!.id }),
      ...(status ? { status } : {}),
    };

    const items = await prisma.dispute.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        transaction: { select: { id: true, referenceCode: true, amount: true, currency: true, status: true } },
      },
    });
    res.status(200).json({ data: items, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

disputesRouter.post('/', requireAuth, requirePermission('DISPUTE_CREATE'), async (req, res, next) => {
  try {
    const body = createDisputeSchema.parse(req.body);
    const txn = await prisma.ledgerTransaction.findUnique({
      where: { id: body.transactionId },
      include: { entries: { include: { account: true } } },
    });
    if (!txn) throw new NotFoundError('Transaction not found');

    const isOwner =
      txn.initiatedByUserId === req.user!.id ||
      txn.entries.some((e) => e.account.userId === req.user!.id);
    assertResourceOwnershipOrPermission(req.user!, isOwner ? req.user!.id : null);

    const dispute = await prisma.dispute.create({
      data: {
        transactionId: txn.id,
        raisedByUserId: req.user!.id,
        reason: body.reason.trim(),
        evidence: (body.evidence ?? {}) as Prisma.InputJsonValue,
        status: DisputeStatus.OPEN,
      },
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'DISPUTE_OPENED',
      resourceType: 'Dispute',
      resourceId: dispute.id,
      requestId: req.requestId,
      metadata: { transactionId: txn.id },
    });

    res.status(201).json({ data: dispute, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

disputesRouter.patch('/:id', requireAuth, requirePermission('DISPUTE_RESOLVE'), async (req, res, next) => {
  try {
    const body = resolveDisputeSchema.parse(req.body);
    const existing = await prisma.dispute.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw new NotFoundError('Dispute not found');

    const isResolved = body.status !== 'UNDER_REVIEW';
    const updated = await prisma.dispute.update({
      where: { id: existing.id },
      data: {
        status: body.status as DisputeStatus,
        resolutionNotes: body.resolutionNotes.trim(),
        assignedToUserId: req.user!.id,
        ...(isResolved ? { resolvedAt: new Date() } : {}),
      },
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'DISPUTE_UPDATED',
      resourceType: 'Dispute',
      resourceId: updated.id,
      requestId: req.requestId,
      metadata: { status: body.status },
    });

    res.status(200).json({ data: updated, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});
