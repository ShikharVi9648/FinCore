import { AccountStatus, AccountType, EntryDirection, Prisma, TransactionStatus, TransactionType } from '@prisma/client';
import { addMoney, compareMoney, formatScaledToMoney, parseMoneyToScaled, subtractMoney } from '../../lib/decimal.js';
import { ConflictError, InsufficientFundsError, NotFoundError, UnprocessableError, ValidationError } from '../../lib/errors.js';

export interface LedgerPostingLeg {
  accountId: string;
  direction: EntryDirection;
  amount: string; // e.g., "100.0000"
  currency: string;
  description: string;
}

export interface PostLedgerTransactionInput {
  referenceCode: string;
  type: TransactionType;
  currency: string;
  amount: string;
  feeAmount?: string;
  description: string;
  idempotencyKey?: string;
  initiatedByUserId?: string;
  parentTransactionId?: string;
  metadata?: Record<string, unknown>;
  legs: LedgerPostingLeg[];
}

export interface AccountSnapshot {
  id: string;
  accountType: AccountType;
  currency: string;
  status: AccountStatus;
  balance: string;
  availableBalance: string;
  version: number;
}

const SYSTEM_UNBOUNDED_ACCOUNTS = new Set<AccountType>([
  AccountType.SYSTEM_TREASURY,
  AccountType.SYSTEM_CLEARING,
]);

/**
 * Pure validator for double-entry ledger postings before touching storage.
 * Ensures:
 *  - >= 2 legs
 *  - all leg amounts > 0
 *  - all leg currencies match transaction currency
 *  - SUM(DEBIT) === SUM(CREDIT)
 */
export function validateLedgerLegs(legs: LedgerPostingLeg[], expectedCurrency: string): void {
  if (legs.length < 2) {
    throw new ValidationError('Double-entry ledger transaction requires at least 2 legs');
  }

  let debitTotal = 0n;
  let creditTotal = 0n;

  for (const leg of legs) {
    if (leg.currency !== expectedCurrency) {
      throw new ValidationError(`Currency mismatch in ledger leg: expected ${expectedCurrency}, got ${leg.currency}`);
    }
    const scaled = parseMoneyToScaled(leg.amount);
    if (scaled <= 0n) {
      throw new ValidationError('Ledger entry amount must be strictly positive');
    }
    if (leg.direction === EntryDirection.DEBIT) {
      debitTotal += scaled;
    } else if (leg.direction === EntryDirection.CREDIT) {
      creditTotal += scaled;
    } else {
      throw new ValidationError(`Invalid ledger direction: ${String(leg.direction)}`);
    }
  }

  if (debitTotal !== creditTotal) {
    throw new UnprocessableError(
      `Unbalanced ledger posting: debits (${formatScaledToMoney(debitTotal)}) != credits (${formatScaledToMoney(creditTotal)})`,
      'UNBALANCED_LEDGER',
    );
  }
}

/**
 * Deterministic account ID ordering avoids AB/BA deadlocks during concurrent transfers.
 */
export function sortAccountIdsForLocking(legs: LedgerPostingLeg[]): string[] {
  return Array.from(new Set(legs.map((l) => l.accountId))).sort();
}

/**
 * Computes resulting balances for locked accounts and validates balance & status invariants.
 */
export function computeUpdatedAccountBalances(
  accountsById: Map<string, AccountSnapshot>,
  legs: LedgerPostingLeg[],
): {
  updatedAccounts: Map<string, AccountSnapshot>;
  legBalancesAfter: string[];
} {
  const working = new Map<string, AccountSnapshot>();
  for (const [id, acc] of accountsById.entries()) {
    working.set(id, { ...acc });
  }

  const legBalancesAfter: string[] = [];

  for (const leg of legs) {
    const acc = working.get(leg.accountId);
    if (!acc) {
      throw new NotFoundError(`Account ${leg.accountId} not found`);
    }
    if (acc.status !== AccountStatus.ACTIVE) {
      throw new ConflictError(`Account ${leg.accountId} is ${acc.status} and cannot post entries`, 'ACCOUNT_NOT_ACTIVE');
    }
    if (acc.currency !== leg.currency) {
      throw new ValidationError(`Account currency ${acc.currency} does not match entry currency ${leg.currency}`);
    }

    let nextBalance: string;
    let nextAvailable: string;

    if (leg.direction === EntryDirection.DEBIT) {
      // For liability/customer wallet accounts, a DEBIT reduces funds;
      // check available balance unless it is an unbounded system treasury/clearing account.
      if (!SYSTEM_UNBOUNDED_ACCOUNTS.has(acc.accountType)) {
        if (compareMoney(acc.availableBalance, leg.amount) < 0) {
          throw new InsufficientFundsError(`Account ${acc.id} has insufficient available balance`);
        }
      }
      nextBalance = subtractMoney(acc.balance, leg.amount);
      nextAvailable = subtractMoney(acc.availableBalance, leg.amount);
    } else {
      nextBalance = addMoney(acc.balance, leg.amount);
      nextAvailable = addMoney(acc.availableBalance, leg.amount);
    }

    acc.balance = nextBalance;
    acc.availableBalance = nextAvailable;
    acc.version += 1;
    legBalancesAfter.push(nextBalance);
  }

  return { updatedAccounts: working, legBalancesAfter };
}

/**
 * Posts an atomic double-entry transaction using Prisma's interactive transaction
 * and PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) in sorted account ID order.
 */
export async function postAtomicLedgerTransaction(
  tx: Prisma.TransactionClient,
  input: PostLedgerTransactionInput,
) {
  validateLedgerLegs(input.legs, input.currency);
  const lockedIds = sortAccountIdsForLocking(input.legs);

  // Lock accounts in deterministic order to prevent concurrent deadlocks
  const lockedRows = await tx.$queryRaw<
    Array<{
      id: string;
      account_type: AccountType;
      currency: string;
      status: AccountStatus;
      balance: Prisma.Decimal;
      available_balance: Prisma.Decimal;
      version: number;
    }>
  >`
    SELECT id, account_type, currency, status, balance::text AS balance, available_balance::text AS available_balance, version
    FROM accounts
    WHERE id = ANY(${lockedIds}::uuid[])
    ORDER BY id ASC
    FOR UPDATE
  `;

  if (lockedRows.length !== lockedIds.length) {
    throw new NotFoundError('One or more ledger accounts were not found');
  }

  const accountsMap = new Map<string, AccountSnapshot>();
  for (const row of lockedRows) {
    accountsMap.set(row.id, {
      id: row.id,
      accountType: row.account_type,
      currency: row.currency,
      status: row.status,
      balance: String(row.balance),
      availableBalance: String(row.available_balance),
      version: row.version,
    });
  }

  const { updatedAccounts, legBalancesAfter } = computeUpdatedAccountBalances(accountsMap, input.legs);

  const ledgerTx = await tx.ledgerTransaction.create({
    data: {
      referenceCode: input.referenceCode,
      type: input.type,
      status: TransactionStatus.SETTLED,
      currency: input.currency,
      amount: input.amount,
      feeAmount: input.feeAmount ?? '0.0000',
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      initiatedByUserId: input.initiatedByUserId,
      parentTransactionId: input.parentTransactionId,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      settledAt: new Date(),
    },
  });

  await tx.ledgerEntry.createMany({
    data: input.legs.map((leg, idx) => ({
      transactionId: ledgerTx.id,
      accountId: leg.accountId,
      direction: leg.direction,
      amount: leg.amount,
      currency: leg.currency,
      balanceAfter: legBalancesAfter[idx],
      entryIndex: idx,
      description: leg.description,
    })),
  });

  for (const updated of updatedAccounts.values()) {
    await tx.account.update({
      where: { id: updated.id },
      data: {
        balance: updated.balance,
        availableBalance: updated.availableBalance,
        version: updated.version,
      },
    });
  }

  return ledgerTx;
}
