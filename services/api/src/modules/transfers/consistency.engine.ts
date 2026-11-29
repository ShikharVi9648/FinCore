import { TransactionStatus } from '@prisma/client';
import { addMoney, compareMoney, subtractMoney } from '../../lib/decimal.js';
import { ConflictError, InsufficientFundsError, UnprocessableError } from '../../lib/errors.js';

export const ALLOWED_TX_TRANSITIONS: Record<TransactionStatus, ReadonlySet<TransactionStatus>> = {
  PENDING: new Set([TransactionStatus.AUTHORIZED, TransactionStatus.SETTLED, TransactionStatus.FAILED]),
  AUTHORIZED: new Set([TransactionStatus.SETTLED, TransactionStatus.FAILED]),
  SETTLED: new Set([TransactionStatus.REVERSED]),
  FAILED: new Set(),
  REVERSED: new Set(),
};

export function assertValidTransactionTransition(
  current: TransactionStatus,
  next: TransactionStatus,
): void {
  if (!ALLOWED_TX_TRANSITIONS[current]?.has(next)) {
    throw new UnprocessableError(
      `Illegal transaction state transition from ${current} to ${next}`,
      'INVALID_STATE_TRANSITION',
    );
  }
}

export interface InMemoryAccountState {
  id: string;
  balance: string;
  availableBalance: string;
  version: number;
}

/**
 * Concurrency-safe in-memory coordinator modeling FinCore's PostgreSQL
 * row-level lock (`SELECT ... FOR UPDATE` in sorted account ID order) +
 * Idempotency-Key deduplication for deterministic unit & concurrency testing.
 */
export class TransferConsistencyCoordinator {
  private readonly accounts = new Map<string, InMemoryAccountState>();
  private readonly idempotencyStore = new Map<string, { requestHash: string; txId: string; amount: string }>();
  private readonly locks = new Map<string, Promise<void>>();
  public readonly ledgerEntries: Array<{ txId: string; accountId: string; direction: 'DEBIT' | 'CREDIT'; amount: string }> = [];

  constructor(initialAccounts: InMemoryAccountState[]) {
    for (const acc of initialAccounts) {
      this.accounts.set(acc.id, { ...acc });
    }
  }

  getAccount(id: string): InMemoryAccountState {
    const acc = this.accounts.get(id);
    if (!acc) throw new Error(`Account ${id} not found`);
    return { ...acc };
  }

  private async acquireAccountLocks(accountIds: string[]): Promise<() => void> {
    const sorted = Array.from(new Set(accountIds)).sort();
    const releases: Array<() => void> = [];

    for (const id of sorted) {
      while (this.locks.has(id)) {
        await this.locks.get(id);
      }
      let releaseFn!: () => void;
      const promise = new Promise<void>((resolve) => {
        releaseFn = resolve;
      });
      this.locks.set(id, promise);
      releases.push(() => {
        this.locks.delete(id);
        releaseFn();
      });
    }

    return () => {
      for (const rel of releases.reverse()) rel();
    };
  }

  async transferAtomic(params: {
    txId: string;
    fromAccountId: string;
    toAccountId: string;
    amount: string;
    idempotencyKey: string;
  }): Promise<{ replayed: boolean; txId: string }> {
    const requestHash = `${params.fromAccountId}:${params.toAccountId}:${params.amount}`;
    const release = await this.acquireAccountLocks([params.fromAccountId, params.toAccountId]);

    try {
      const existing = this.idempotencyStore.get(params.idempotencyKey);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictError('Idempotency key reused with modified payload', 'IDEMPOTENCY_CONFLICT');
        }
        return { replayed: true, txId: existing.txId };
      }

      const from = this.accounts.get(params.fromAccountId);
      const to = this.accounts.get(params.toAccountId);
      if (!from || !to) throw new Error('Account missing');

      // Simulate async I/O inside transaction to expose race conditions if locking failed
      await Promise.resolve();

      if (compareMoney(from.availableBalance, params.amount) < 0) {
        throw new InsufficientFundsError('Insufficient funds for concurrent transfer');
      }

      from.balance = subtractMoney(from.balance, params.amount);
      from.availableBalance = subtractMoney(from.availableBalance, params.amount);
      from.version += 1;

      to.balance = addMoney(to.balance, params.amount);
      to.availableBalance = addMoney(to.availableBalance, params.amount);
      to.version += 1;

      this.ledgerEntries.push(
        { txId: params.txId, accountId: from.id, direction: 'DEBIT', amount: params.amount },
        { txId: params.txId, accountId: to.id, direction: 'CREDIT', amount: params.amount },
      );

      this.idempotencyStore.set(params.idempotencyKey, {
        requestHash,
        txId: params.txId,
        amount: params.amount,
      });

      return { replayed: false, txId: params.txId };
    } finally {
      release();
    }
  }
}
