import { describe, expect, it } from 'vitest';
import { AccountStatus, AccountType, EntryDirection, TransactionStatus } from '@prisma/client';
import { addMoney, compareMoney, formatMoneyDisplay, parseMoneyToScaled, subtractMoney } from '../../src/lib/decimal.js';
import { computeUpdatedAccountBalances, validateLedgerLegs } from '../../src/modules/ledger/ledger.engine.js';
import { calculateTransferFee } from '../../src/modules/transfers/transfers.service.js';
import { assertValidTransactionTransition, TransferConsistencyCoordinator } from '../../src/modules/transfers/consistency.engine.js';
import { signWebhookPayload, verifyWebhookSignature } from '../../src/modules/integrations/sandbox-provider.js';

describe('Assessment 12: Comprehensive Ledger & Payment Adversarial Suite', () => {
  it('1. Insufficient funds (including active hold reducing availableBalance)', () => {
    const accounts = new Map([
      ['acc-a', { id: 'acc-a', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '500.0000', availableBalance: '100.0000', version: 1 }],
      ['acc-b', { id: 'acc-b', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '0.0000', availableBalance: '0.0000', version: 1 }],
    ]);
    expect(() =>
      computeUpdatedAccountBalances(accounts, [
        { accountId: 'acc-a', direction: EntryDirection.DEBIT, amount: '150.0000', currency: 'USD', description: 'Exceeds available' },
        { accountId: 'acc-b', direction: EntryDirection.CREDIT, amount: '150.0000', currency: 'USD', description: 'Credit' },
      ]),
    ).toThrow(/insufficient available balance/i);
  });

  it('2. Duplicate requests (idempotent replay & payload mismatch conflict)', async () => {
    const coord = new TransferConsistencyCoordinator([
      { id: 'acc-a', balance: '300.0000', availableBalance: '300.0000', version: 1 },
      { id: 'acc-b', balance: '0.0000', availableBalance: '0.0000', version: 1 },
    ]);

    const first = await coord.transferAtomic({
      txId: 'tx-1',
      fromAccountId: 'acc-a',
      toAccountId: 'acc-b',
      amount: '100.0000',
      idempotencyKey: 'idem-dup-001',
    });
    const replay = await coord.transferAtomic({
      txId: 'tx-2',
      fromAccountId: 'acc-a',
      toAccountId: 'acc-b',
      amount: '100.0000',
      idempotencyKey: 'idem-dup-001',
    });

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(coord.getAccount('acc-a').balance).toBe('200.0000');

    await expect(
      coord.transferAtomic({
        txId: 'tx-3',
        fromAccountId: 'acc-a',
        toAccountId: 'acc-b',
        amount: '101.0000',
        idempotencyKey: 'idem-dup-001',
      }),
    ).rejects.toThrow(/Idempotency/i);
  });

  it('3. Concurrent transfers never overdraft and preserve total system value', async () => {
    const coord = new TransferConsistencyCoordinator([
      { id: 'acc-a', balance: '250.0000', availableBalance: '250.0000', version: 1 },
      { id: 'acc-b', balance: '50.0000', availableBalance: '50.0000', version: 1 },
    ]);

    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        coord.transferAtomic({
          txId: `c-${i}`,
          fromAccountId: 'acc-a',
          toAccountId: 'acc-b',
          amount: '100.0000',
          idempotencyKey: `ckey-${i}`,
        }),
      ),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(4);
    const totalAfter = addMoney(coord.getAccount('acc-a').balance, coord.getAccount('acc-b').balance);
    expect(totalAfter).toBe('300.0000');
  });

  it('4. Reversals emit compensating entries and restore exact balances', () => {
    const accounts = new Map([
      ['acc-a', { id: 'acc-a', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '500.0000', availableBalance: '500.0000', version: 1 }],
      ['acc-b', { id: 'acc-b', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '100.0000', availableBalance: '100.0000', version: 1 }],
    ]);

    const forward = computeUpdatedAccountBalances(accounts, [
      { accountId: 'acc-a', direction: EntryDirection.DEBIT, amount: '80.0000', currency: 'USD', description: 'Send' },
      { accountId: 'acc-b', direction: EntryDirection.CREDIT, amount: '80.0000', currency: 'USD', description: 'Recv' },
    ]);
    expect(forward.updatedAccounts.get('acc-a')?.balance).toBe('420.0000');
    expect(forward.updatedAccounts.get('acc-b')?.balance).toBe('180.0000');

    const reversed = computeUpdatedAccountBalances(forward.updatedAccounts, [
      { accountId: 'acc-a', direction: EntryDirection.CREDIT, amount: '80.0000', currency: 'USD', description: 'Reversal credit' },
      { accountId: 'acc-b', direction: EntryDirection.DEBIT, amount: '80.0000', currency: 'USD', description: 'Reversal debit' },
    ]);
    expect(reversed.updatedAccounts.get('acc-a')?.balance).toBe('500.0000');
    expect(reversed.updatedAccounts.get('acc-b')?.balance).toBe('100.0000');

    expect(() =>
      assertValidTransactionTransition(TransactionStatus.REVERSED, TransactionStatus.REVERSED),
    ).toThrow(/Illegal transaction state transition/);
  });

  it('5. Webhook replay signature & timestamp window validation', () => {
    const body = JSON.stringify({ eventId: 'evt_replay_1', settledAmount: '50.00' });
    const now = 1_760_000_000;
    const sig = signWebhookPayload(body, now, 'whsec_test_secret');
    expect(verifyWebhookSignature(body, sig, 'whsec_test_secret', now + 60).valid).toBe(true);
    expect(verifyWebhookSignature(body, sig, 'whsec_test_secret', now + 301).valid).toBe(false);
  });

  it('6. Rounding boundaries and sub-cent precision', () => {
    expect(calculateTransferFee('49.9999')).toBe('0.0000');
    expect(calculateTransferFee('50.0000')).toBe('0.2500');
    expect(calculateTransferFee('101.0000')).toBe('0.5050');
    expect(formatMoneyDisplay('0.5050')).toBe('0.50'); // half-even
    expect(formatMoneyDisplay('0.5150')).toBe('0.52'); // half-even
    expect(subtractMoney('1.0000', '0.9999')).toBe('0.0001');
  });

  it('7. Failed settlement state transition cannot move to SETTLED', () => {
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.PENDING, TransactionStatus.FAILED),
    ).not.toThrow();
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.FAILED, TransactionStatus.SETTLED),
    ).toThrow(/Illegal transaction state transition/);
  });

  it('8. Ledger balance invariant: SUM(DEBIT) === SUM(CREDIT) across multi-transaction sequence', async () => {
    const coord = new TransferConsistencyCoordinator([
      { id: 'acc-a', balance: '1000.0000', availableBalance: '1000.0000', version: 1 },
      { id: 'acc-b', balance: '200.0000', availableBalance: '200.0000', version: 1 },
      { id: 'acc-c', balance: '0.0000', availableBalance: '0.0000', version: 1 },
    ]);

    await coord.transferAtomic({ txId: 't1', fromAccountId: 'acc-a', toAccountId: 'acc-b', amount: '125.5000', idempotencyKey: 'k1' });
    await coord.transferAtomic({ txId: 't2', fromAccountId: 'acc-b', toAccountId: 'acc-c', amount: '75.2500', idempotencyKey: 'k2' });
    await coord.transferAtomic({ txId: 't3', fromAccountId: 'acc-a', toAccountId: 'acc-c', amount: '300.0000', idempotencyKey: 'k3' });

    let totalDebits = 0n;
    let totalCredits = 0n;
    for (const entry of coord.ledgerEntries) {
      if (entry.direction === 'DEBIT') totalDebits += parseMoneyToScaled(entry.amount);
      else totalCredits += parseMoneyToScaled(entry.amount);
    }

    expect(totalDebits).toBe(totalCredits);
    expect(compareMoney(
      addMoney(addMoney(coord.getAccount('acc-a').balance, coord.getAccount('acc-b').balance), coord.getAccount('acc-c').balance),
      '1200.0000',
    )).toBe(0);

    // Also validate direct leg validator rejects any imbalance
    expect(() =>
      validateLedgerLegs(
        [
          { accountId: 'acc-a', direction: EntryDirection.DEBIT, amount: '10.0000', currency: 'USD', description: 'D' },
          { accountId: 'acc-b', direction: EntryDirection.CREDIT, amount: '9.0000', currency: 'USD', description: 'C' },
        ],
        'USD',
      ),
    ).toThrow(/Unbalanced ledger posting/);
  });
});
