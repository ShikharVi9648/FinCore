import { Router } from 'express';
import {
  AccountStatus,
  AccountType,
  EntryDirection,
  PaymentIntentStatus,
  SettlementStatus,
  TransactionType,
} from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { ConflictError, NotFoundError, UnprocessableError, ValidationError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth, requirePermission, requireReauth } from '../../middleware/authMiddleware.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { assertResourceOwnershipOrPermission } from '../auth/rbac.js';
import { postAtomicLedgerTransaction } from '../ledger/ledger.engine.js';

export const paymentsRouter = Router();

const createIntentSchema = z.object({
  walletId: z.string().uuid(),
  amount: z.string().regex(/^\d+(\.\d{1,4})?$/),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
});

const refundSchema = z.object({
  reason: z.string().min(3).max(255),
});

paymentsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const intents = await prisma.paymentIntent.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ data: intents, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

paymentsRouter.post('/', requireAuth, requirePermission('WALLET_WRITE_OWN'), async (req, res, next) => {
  try {
    const body = createIntentSchema.parse(req.body);
    const idempotencyKey = req.header('idempotency-key');
    if (!idempotencyKey) {
      throw new ValidationError('Idempotency-Key header is required');
    }

    const existing = await prisma.paymentIntent.findUnique({ where: { idempotencyKey } });
    if (existing) {
      assertResourceOwnershipOrPermission(req.user!, existing.userId);
      res.setHeader('X-Idempotent-Replay', 'true');
      res.status(200).json({ data: existing, replayed: true, requestId: req.requestId });
      return;
    }

    const wallet = await prisma.wallet.findUnique({ where: { id: body.walletId } });
    if (!wallet) throw new NotFoundError('Wallet not found');
    assertResourceOwnershipOrPermission(req.user!, wallet.userId);

    const intent = await prisma.paymentIntent.create({
      data: {
        userId: req.user!.id,
        walletId: wallet.id,
        provider: 'SANDBOX_PAY',
        providerIntentId: `pi_sim_${uuidv4().replace(/-/g, '').slice(0, 16)}`,
        amount: body.amount,
        currency: body.currency,
        status: PaymentIntentStatus.REQUIRES_CONFIRMATION,
        idempotencyKey,
      },
    });

    res.status(201).json({ data: intent, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

paymentsRouter.post('/:id/confirm', requireAuth, async (req, res, next) => {
  try {
    const intent = await prisma.paymentIntent.findUnique({
      where: { id: String(req.params.id) },
      include: { wallet: true },
    });
    if (!intent) throw new NotFoundError('PaymentIntent not found');
    assertResourceOwnershipOrPermission(req.user!, intent.userId);

    if (intent.status === PaymentIntentStatus.SUCCEEDED) {
      res.status(200).json({ data: intent, replayed: true, requestId: req.requestId });
      return;
    }
    if (intent.status !== PaymentIntentStatus.REQUIRES_CONFIRMATION) {
      throw new UnprocessableError(`Cannot confirm PaymentIntent in state ${intent.status}`);
    }

    const result = await prisma.$transaction(async (tx) => {
      const clearingAcc = await tx.account.findFirst({
        where: { accountType: AccountType.SYSTEM_CLEARING, currency: intent.currency, status: AccountStatus.ACTIVE },
      });
      if (!clearingAcc) {
        throw new UnprocessableError(`System clearing account missing for ${intent.currency}`);
      }

      const ledgerTx = await postAtomicLedgerTransaction(tx, {
        referenceCode: `PAY-${uuidv4().slice(0, 8).toUpperCase()}`,
        type: TransactionType.PAYMENT_INTENT,
        currency: intent.currency,
        amount: intent.amount.toString(),
        description: `Sandbox payment deposit (${intent.providerIntentId})`,
        initiatedByUserId: req.user!.id,
        legs: [
          {
            accountId: clearingAcc.id,
            direction: EntryDirection.DEBIT,
            amount: intent.amount.toString(),
            currency: intent.currency,
            description: `SandboxPay clearing for ${intent.providerIntentId}`,
          },
          {
            accountId: intent.wallet.accountId,
            direction: EntryDirection.CREDIT,
            amount: intent.amount.toString(),
            currency: intent.currency,
            description: `Simulated top-up settled`,
          },
        ],
      });

      await tx.settlement.create({
        data: {
          transactionId: ledgerTx.id,
          provider: intent.provider,
          providerSettlementId: `stl_sim_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
          expectedAmount: intent.amount,
          settledAmount: intent.amount,
          currency: intent.currency,
          status: SettlementStatus.MATCHED,
          reconciledAt: new Date(),
        },
      });

      return tx.paymentIntent.update({
        where: { id: intent.id },
        data: { status: PaymentIntentStatus.SUCCEEDED, transactionId: ledgerTx.id },
      });
    });

    res.status(200).json({ data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

paymentsRouter.post(
  '/:id/refund',
  requireAuth,
  requirePermission('REFUND_EXECUTE'),
  requireReauth('REFUND'),
  async (req, res, next) => {
    try {
      const body = refundSchema.parse(req.body);
      const intent = await prisma.paymentIntent.findUnique({
        where: { id: String(req.params.id) },
        include: { wallet: true },
      });
      if (!intent) throw new NotFoundError('PaymentIntent not found');
      if (intent.status === PaymentIntentStatus.REFUNDED) {
        throw new ConflictError('PaymentIntent already refunded', 'ALREADY_REFUNDED');
      }
      if (intent.status !== PaymentIntentStatus.SUCCEEDED || !intent.transactionId) {
        throw new UnprocessableError('Only SUCCEEDED payment intents can be refunded');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const clearingAcc = await tx.account.findFirst({
          where: { accountType: AccountType.SYSTEM_CLEARING, currency: intent.currency },
        });
        if (!clearingAcc) throw new UnprocessableError('Clearing account missing');

        await postAtomicLedgerTransaction(tx, {
          referenceCode: `RFD-${uuidv4().slice(0, 8).toUpperCase()}`,
          type: TransactionType.REFUND,
          currency: intent.currency,
          amount: intent.amount.toString(),
          description: `Refund for ${intent.providerIntentId}: ${body.reason}`,
          parentTransactionId: intent.transactionId!,
          initiatedByUserId: req.user!.id,
          legs: [
            {
              accountId: intent.wallet.accountId,
              direction: EntryDirection.DEBIT,
              amount: intent.amount.toString(),
              currency: intent.currency,
              description: `Refund debit (${body.reason})`,
            },
            {
              accountId: clearingAcc.id,
              direction: EntryDirection.CREDIT,
              amount: intent.amount.toString(),
              currency: intent.currency,
              description: `Refund returned to SandboxPay clearing`,
            },
          ],
        });

        await recordAuditLog(
          {
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'PAYMENT_REFUNDED',
            resourceType: 'PaymentIntent',
            resourceId: intent.id,
            requestId: req.requestId,
            metadata: { reason: body.reason, amount: intent.amount.toString() },
          },
          tx,
        );

        return tx.paymentIntent.update({
          where: { id: intent.id },
          data: { status: PaymentIntentStatus.REFUNDED },
        });
      });

      res.status(200).json({ data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);
