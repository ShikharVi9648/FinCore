import { Router } from 'express';
import { Prisma, SettlementStatus, WebhookStatus } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { compareMoney } from '../../lib/decimal.js';
import { UnauthorizedError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission } from '../../middleware/authMiddleware.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { verifyWebhookSignature } from './sandbox-provider.js';

export const webhooksRouter = Router();

const webhookPayloadSchema = z.object({
  eventId: z.string().min(4),
  eventType: z.enum(['payment.settled', 'payment.failed', 'settlement.reported']),
  providerSettlementId: z.string().min(3),
  transactionReference: z.string().min(3),
  settledAmount: z.string().regex(/^\d+(\.\d{1,4})?$/),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
  failureReason: z.string().optional(),
});

webhooksRouter.post('/sandbox-pay', async (req, res, next) => {
  try {
    const rawBody = JSON.stringify(req.body);
    const sigCheck = verifyWebhookSignature(
      rawBody,
      req.header('x-webhook-signature'),
      env.PAYMENT_WEBHOOK_SECRET,
    );

    if (!sigCheck.valid) {
      throw new UnauthorizedError(sigCheck.reason ?? 'Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    const parsed = webhookPayloadSchema.parse(req.body);

    const outcome = await prisma.$transaction(async (tx) => {
      // Deduplicate by unique providerEventId
      const existingEvent = await tx.webhookEvent.findUnique({
        where: { providerEventId: parsed.eventId },
      });

      if (existingEvent) {
        return { duplicate: true, event: existingEvent, settlementStatus: null };
      }

      const event = await tx.webhookEvent.create({
        data: {
          provider: 'SANDBOX_PAY',
          providerEventId: parsed.eventId,
          eventType: parsed.eventType,
          signatureValid: true,
          payload: parsed as unknown as Prisma.InputJsonValue,
          status: WebhookStatus.RECEIVED,
        },
      });

      const txn = await tx.ledgerTransaction.findUnique({
        where: { referenceCode: parsed.transactionReference },
        include: { settlement: true },
      });

      let settlementStatus: SettlementStatus = SettlementStatus.PENDING;

      if (txn?.settlement) {
        if (parsed.eventType === 'payment.failed') {
          settlementStatus = SettlementStatus.FAILED;
        } else if (compareMoney(txn.settlement.expectedAmount.toString(), parsed.settledAmount) === 0) {
          settlementStatus = SettlementStatus.MATCHED;
        } else {
          settlementStatus = SettlementStatus.MISMATCHED;
        }

        await tx.settlement.update({
          where: { id: txn.settlement.id },
          data: {
            providerSettlementId: parsed.providerSettlementId,
            settledAmount: parsed.settledAmount,
            status: settlementStatus,
            failureReason: parsed.failureReason ?? null,
            reconciledAt: new Date(),
          },
        });
      }

      const processed = await tx.webhookEvent.update({
        where: { id: event.id },
        data: { status: WebhookStatus.PROCESSED, processedAt: new Date() },
      });

      return { duplicate: false, event: processed, settlementStatus };
    });

    if (outcome.duplicate) {
      res.status(200).json({
        data: {
          status: 'DUPLICATE_IGNORED',
          providerEventId: parsed.eventId,
        },
        requestId: req.requestId,
      });
      return;
    }

    res.status(200).json({
      data: {
        status: 'PROCESSED',
        providerEventId: parsed.eventId,
        settlementStatus: outcome.settlementStatus,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

webhooksRouter.post('/reconciliation/run', requireAuth, requirePermission('RECONCILE_RUN'), async (req, res, next) => {
  try {
    const settlements = await prisma.settlement.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const summary = {
      totalChecked: settlements.length,
      matched: settlements.filter((s) => s.status === SettlementStatus.MATCHED).length,
      mismatched: settlements.filter((s) => s.status === SettlementStatus.MISMATCHED).length,
      failed: settlements.filter((s) => s.status === SettlementStatus.FAILED).length,
      pending: settlements.filter((s) => s.status === SettlementStatus.PENDING).length,
    };

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'RECONCILIATION_RUN',
      resourceType: 'Settlement',
      requestId: req.requestId,
      metadata: summary,
    });

    res.status(200).json({ data: summary, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});
