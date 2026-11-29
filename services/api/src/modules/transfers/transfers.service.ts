import {
  AccountStatus,
  AccountType,
  EntryDirection,
  Prisma,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { addMoney, compareMoney, formatScaledToMoney, parseMoneyToScaled } from '../../lib/decimal.js';
import { ConflictError, NotFoundError, UnprocessableError, ValidationError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { sha256Hex } from '../auth/auth.crypto.js';
import { assertResourceOwnershipOrPermission } from '../auth/rbac.js';
import { postAtomicLedgerTransaction } from '../ledger/ledger.engine.js';

export interface CreateTransferInput {
  fromAccountId: string;
  toAccountId?: string;
  toAccountNumber?: string;
  amount: string;
  currency: string;
  description: string;
  idempotencyKey: string;
}

/**
 * Computes simulated transfer fee: 0.50% (50 bps) with a $0.25 minimum for transfers >= $50,
 * or $0.0000 for internal transfers below $50. Uses BigInt scaled arithmetic (no float).
 */
export function calculateTransferFee(amount: string): string {
  const scaled = parseMoneyToScaled(amount);
  if (scaled < parseMoneyToScaled('50.0000')) {
    return '0.0000';
  }
  // 0.5% = 5 / 1000
  const feeScaled = (scaled * 5n + 500n) / 1000n;
  const minFee = parseMoneyToScaled('0.2500');
  return formatScaledToMoney(feeScaled < minFee ? minFee : feeScaled);
}

export async function executeTransfer(
  actor: { id: string; role: import('@prisma/client').UserRole },
  input: CreateTransferInput,
  requestId: string,
) {
  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 4) {
    throw new ValidationError('Idempotency-Key header is required for transfers');
  }
  if (parseMoneyToScaled(input.amount) <= 0n) {
    throw new ValidationError('Transfer amount must be positive');
  }

  const endpoint = 'POST /api/v1/transfers';
  const requestHash = sha256Hex(JSON.stringify({
    fromAccountId: input.fromAccountId,
    toAccountId: input.toAccountId ?? null,
    toAccountNumber: input.toAccountNumber ?? null,
    amount: input.amount,
    currency: input.currency,
  }));

  return prisma.$transaction(async (tx) => {
    const existingIdem = await tx.idempotencyRecord.findUnique({
      where: {
        userId_endpoint_idempotencyKey: {
          userId: actor.id,
          endpoint,
          idempotencyKey: input.idempotencyKey,
        },
      },
    });

    if (existingIdem) {
      if (existingIdem.requestHash !== requestHash) {
        throw new ConflictError(
          'Idempotency-Key cannot be reused with a different transfer payload',
          'IDEMPOTENCY_CONFLICT',
        );
      }
      return {
        replayed: true,
        status: existingIdem.responseStatus,
        transaction: existingIdem.responseBody,
      };
    }

    const sourceAccount = await tx.account.findUnique({
      where: { id: input.fromAccountId },
      include: { wallets: true },
    });
    if (!sourceAccount) throw new NotFoundError('Source account not found');
    assertResourceOwnershipOrPermission(actor, sourceAccount.userId);

    const destAccount = input.toAccountId
      ? await tx.account.findUnique({ where: { id: input.toAccountId } })
      : input.toAccountNumber
        ? await tx.account.findUnique({ where: { accountNumber: input.toAccountNumber } })
        : null;

    if (!destAccount) throw new NotFoundError('Destination account not found');
    if (sourceAccount.id === destAccount.id) {
      throw new ValidationError('Cannot transfer funds to the same account');
    }
    if (sourceAccount.currency !== input.currency || destAccount.currency !== input.currency) {
      throw new ValidationError('Currency mismatch between source/destination accounts');
    }

    // Check wallet daily transfer limit if wallet exists
    const primaryWallet = sourceAccount.wallets[0];
    if (primaryWallet && compareMoney(input.amount, primaryWallet.dailyTransferLimit.toString()) > 0) {
      throw new UnprocessableError(
        `Transfer exceeds wallet limit of ${primaryWallet.dailyTransferLimit.toString()} ${input.currency}`,
        'DAILY_LIMIT_EXCEEDED',
      );
    }

    const feeAmount = calculateTransferFee(input.amount);
    const totalDebit = addMoney(input.amount, feeAmount);

    const legs = [
      {
        accountId: sourceAccount.id,
        direction: EntryDirection.DEBIT,
        amount: totalDebit,
        currency: input.currency,
        description: `Transfer to ${destAccount.accountNumber}`,
      },
      {
        accountId: destAccount.id,
        direction: EntryDirection.CREDIT,
        amount: input.amount,
        currency: input.currency,
        description: `Transfer from ${sourceAccount.accountNumber}`,
      },
    ];

    if (parseMoneyToScaled(feeAmount) > 0n) {
      const feeAccount = await tx.account.findFirst({
        where: { accountType: AccountType.SYSTEM_FEE, currency: input.currency, status: AccountStatus.ACTIVE },
      });
      if (!feeAccount) {
        throw new UnprocessableError(`System fee account missing for currency ${input.currency}`);
      }
      legs.push({
        accountId: feeAccount.id,
        direction: EntryDirection.CREDIT,
        amount: feeAmount,
        currency: input.currency,
        description: `Transfer fee (${feeAmount} ${input.currency})`,
      });
    }

    const referenceCode = `TXN-${uuidv4().slice(0, 8).toUpperCase()}`;
    const ledgerTx = await postAtomicLedgerTransaction(tx, {
      referenceCode,
      type: TransactionType.TRANSFER,
      currency: input.currency,
      amount: input.amount,
      feeAmount,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      initiatedByUserId: actor.id,
      metadata: {
        fromAccountId: sourceAccount.id,
        toAccountId: destAccount.id,
      },
      legs,
    });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'TRANSFER_SETTLED',
        resourceType: 'LedgerTransaction',
        resourceId: ledgerTx.id,
        requestId,
        metadata: { referenceCode, amount: input.amount, feeAmount, currency: input.currency },
      },
      tx,
    );

    const fullTx = await tx.ledgerTransaction.findUnique({
      where: { id: ledgerTx.id },
      include: { entries: true },
    });

    await tx.idempotencyRecord.create({
      data: {
        idempotencyKey: input.idempotencyKey,
        userId: actor.id,
        endpoint,
        requestHash,
        responseStatus: 201,
        responseBody: fullTx as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    return {
      replayed: false,
      status: 201,
      transaction: fullTx,
    };
  });
}

export async function reverseTransaction(
  actor: { id: string; role: import('@prisma/client').UserRole },
  transactionId: string,
  reason: string,
  requestId: string,
) {
  return prisma.$transaction(async (tx) => {
    const original = await tx.ledgerTransaction.findUnique({
      where: { id: transactionId },
      include: { entries: true },
    });

    if (!original) throw new NotFoundError('Transaction not found');
    if (original.status === TransactionStatus.REVERSED) {
      throw new ConflictError('Transaction has already been reversed', 'ALREADY_REVERSED');
    }
    if (original.status !== TransactionStatus.SETTLED) {
      throw new UnprocessableError(
        `Only SETTLED transactions can be reversed (current status: ${original.status})`,
        'INVALID_STATE_TRANSITION',
      );
    }

    // Invert every entry of the original transaction
    const reversalLegs = original.entries.map((entry) => ({
      accountId: entry.accountId,
      direction: entry.direction === EntryDirection.DEBIT ? EntryDirection.CREDIT : EntryDirection.DEBIT,
      amount: entry.amount.toString(),
      currency: entry.currency,
      description: `Reversal of ${original.referenceCode}: ${reason}`,
    }));

    const reversalTx = await postAtomicLedgerTransaction(tx, {
      referenceCode: `REV-${original.referenceCode}`,
      type: TransactionType.REVERSAL,
      currency: original.currency,
      amount: original.amount.toString(),
      feeAmount: '0.0000',
      description: `Reversal for ${original.referenceCode}: ${reason}`,
      parentTransactionId: original.id,
      initiatedByUserId: actor.id,
      metadata: { reason, reversedTransactionId: original.id },
      legs: reversalLegs,
    });

    await tx.ledgerTransaction.update({
      where: { id: original.id },
      data: { status: TransactionStatus.REVERSED, reversedAt: new Date() },
    });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'TRANSACTION_REVERSED',
        resourceType: 'LedgerTransaction',
        resourceId: original.id,
        requestId,
        metadata: { reversalTransactionId: reversalTx.id, reason },
      },
      tx,
    );

    return reversalTx;
  });
}
