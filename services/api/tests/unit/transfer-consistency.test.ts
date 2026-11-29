import { describe, expect, it } from 'vitest';
import { TransactionStatus } from '@prisma/client';
import { compareMoney } from '../../src/lib/decimal.js';
import {
  assertValidTransactionTransition,
  TransferConsistencyCoordinator,
} from '../../src/modules/transfers/consistency.engine.js';

describe('Assessment 07: Transfer Consistency Engine (Atomicity, Idempotency & Concurrency)', () => {
  it('enforces explicit transaction state transitions and blocks illegal transitions', () => {
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.PENDING, TransactionStatus.AUTHORIZED),
    ).not.toThrow();
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.AUTHORIZED, TransactionStatus.SETTLED),
    ).not.toThrow();
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.SETTLED, TransactionStatus.REVERSED),
    ).not.toThrow();

    // Illegal transitions
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.FAILED, TransactionStatus.SETTLED),
    ).toThrow(/Illegal transaction state transition/);
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.REVERSED, TransactionStatus.SETTLED),
    ).toThrow(/Illegal transaction state transition/);
  });

  it('prevents double-spend across 5 concurrent transfers exceeding balance (only 1 succeeds)', async () => {
    const coord = new TransferConsistencyCoordinator([
      { id: 'acc-alice', balance: '100.0000', availableBalance: '100.0000', version: 1 },
      { id: 'acc-bob', balance: '0.0000', availableBalance: '0.0000', version: 1 },
    ]);

    // Launch 5 parallel $75.00 transfers from Alice ($100 balance) -> Bob
    const attempts = Array.from({ length: 5 }, (_, idx) =>
      coord.transferAtomic({
        txId: `tx-${idx}`,
        fromAccountId: 'acc-alice',
        toAccountId: 'acc-bob',
        amount: '75.0000',
        idempotencyKey: `concurrent-key-${idx}`,
      }),
    );

    const settled = await Promise.allSettled(attempts);
    const successes = settled.filter((r) => r.status === 'fulfilled');
    const failures = settled.filter((r) => r.status === 'rejected');

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(4);
    expect(coord.getAccount('acc-alice').balance).toBe('25.0000');
    expect(coord.getAccount('acc-bob').balance).toBe('75.0000');
    expect(compareMoney(coord.getAccount('acc-alice').balance, '0.0000')).toBeGreaterThanOrEqual(0);
    expect(coord.ledgerEntries).toHaveLength(2);
  });

  it('deduplicates concurrent retries with the same Idempotency-Key and rejects mismatched payloads', async () => {
    const coord = new TransferConsistencyCoordinator([
      { id: 'acc-alice', balance: '200.0000', availableBalance: '200.0000', version: 1 },
      { id: 'acc-bob', balance: '0.0000', availableBalance: '0.0000', version: 1 },
    ]);

    const [first, second] = await Promise.all([
      coord.transferAtomic({
        txId: 'tx-idem-1',
        fromAccountId: 'acc-alice',
        toAccountId: 'acc-bob',
        amount: '40.0000',
        idempotencyKey: 'same-key-999',
      }),
      coord.transferAtomic({
        txId: 'tx-idem-2',
        fromAccountId: 'acc-alice',
        toAccountId: 'acc-bob',
        amount: '40.0000',
        idempotencyKey: 'same-key-999',
      }),
    ]);

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.txId).toBe('tx-idem-1');
    expect(coord.getAccount('acc-alice').balance).toBe('160.0000');
    expect(coord.getAccount('acc-bob').balance).toBe('40.0000');

    // Reusing the same idempotency key with a different amount must throw 409 CONFLICT
    await expect(
      coord.transferAtomic({
        txId: 'tx-idem-3',
        fromAccountId: 'acc-alice',
        toAccountId: 'acc-bob',
        amount: '99.0000',
        idempotencyKey: 'same-key-999',
      }),
    ).rejects.toThrow(/Idempotency key reused/i);
  });
});
