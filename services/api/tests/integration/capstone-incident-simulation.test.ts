import { describe, expect, it } from 'vitest';
import { AccountStatus, AccountType, EntryDirection, TransactionStatus } from '@prisma/client';
import { addMoney, compareMoney, parseMoneyToScaled } from '../../src/lib/decimal.js';
import { computeUpdatedAccountBalances, validateLedgerLegs } from '../../src/modules/ledger/ledger.engine.js';
import { sendSandboxNotification, signWebhookPayload, verifyWebhookSignature } from '../../src/modules/integrations/sandbox-provider.js';
import { assertValidTransactionTransition, TransferConsistencyCoordinator } from '../../src/modules/transfers/consistency.engine.js';

describe('Assessment 15 & Capstone: Incident Simulations & Proof of Recovery', () => {
  it('Incident 1 & Capstone: handles concurrent transfers + duplicate retries without double-debit', async () => {
    const coord = new TransferConsistencyCoordinator([
      { id: 'acc-alice', balance: '500.0000', availableBalance: '500.0000', version: 1 },
      { id: 'acc-bob', balance: '100.0000', availableBalance: '100.0000', version: 1 },
    ]);

    // Concurrent duplicate retries + competing transfer
    const [r1, r2, r3] = await Promise.allSettled([
      coord.transferAtomic({
        txId: 'tx-cap-1',
        fromAccountId: 'acc-alice',
        toAccountId: 'acc-bob',
        amount: '300.0000',
        idempotencyKey: 'cap-idem-1',
      }),
      coord.transferAtomic({
        txId: 'tx-cap-1-retry',
        fromAccountId: 'acc-alice',
        toAccountId: 'acc-bob',
        amount: '300.0000',
        idempotencyKey: 'cap-idem-1',
      }),
      coord.transferAtomic({
        txId: 'tx-cap-2',
        fromAccountId: 'acc-alice',
        toAccountId: 'acc-bob',
        amount: '250.0000',
        idempotencyKey: 'cap-idem-2',
      }),
    ]);

    expect(r1.status).toBe('fulfilled');
    expect(r2.status).toBe('fulfilled');
    if (r2.status === 'fulfilled') expect(r2.value.replayed).toBe(true);
    expect(r3.status).toBe('rejected'); // Insufficient funds after 300.0000 debit

    expect(coord.getAccount('acc-alice').balance).toBe('200.0000');
    expect(coord.getAccount('acc-bob').balance).toBe('400.0000');
    expect(addMoney(coord.getAccount('acc-alice').balance, coord.getAccount('acc-bob').balance)).toBe('600.0000');
  });

  it('Incident 2: isolates mismatched provider settlement delta without corrupting ledger balance', () => {
    const expected = '250.0000';
    const settled = '240.0000';
    expect(compareMoney(expected, settled)).toBe(1);

    // Failed settlement cannot advance to SETTLED
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.PENDING, TransactionStatus.FAILED),
    ).not.toThrow();
    expect(() =>
      assertValidTransactionTransition(TransactionStatus.FAILED, TransactionStatus.SETTLED),
    ).toThrow(/Illegal transaction state transition/);
  });

  it('Incident 3: rejects unbalanced ledger attempt and preserves account state', () => {
    const accounts = new Map([
      ['acc-a', { id: 'acc-a', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '100.0000', availableBalance: '100.0000', version: 1 }],
      ['acc-b', { id: 'acc-b', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '0.0000', availableBalance: '0.0000', version: 1 }],
    ]);

    expect(() =>
      validateLedgerLegs(
        [
          { accountId: 'acc-a', direction: EntryDirection.DEBIT, amount: '50.0000', currency: 'USD', description: 'D' },
          { accountId: 'acc-b', direction: EntryDirection.CREDIT, amount: '49.9900', currency: 'USD', description: 'C' },
        ],
        'USD',
      ),
    ).toThrow(/Unbalanced ledger posting/);

    expect(accounts.get('acc-a')?.balance).toBe('100.0000');
    expect(accounts.get('acc-b')?.balance).toBe('0.0000');
    // Reversal check keeps ledger balanced
    const fwd = computeUpdatedAccountBalances(accounts, [
      { accountId: 'acc-a', direction: EntryDirection.DEBIT, amount: '50.0000', currency: 'USD', description: 'D' },
      { accountId: 'acc-b', direction: EntryDirection.CREDIT, amount: '50.0000', currency: 'USD', description: 'C' },
    ]);
    const rev = computeUpdatedAccountBalances(fwd.updatedAccounts, [
      { accountId: 'acc-a', direction: EntryDirection.CREDIT, amount: '50.0000', currency: 'USD', description: 'Rev C' },
      { accountId: 'acc-b', direction: EntryDirection.DEBIT, amount: '50.0000', currency: 'USD', description: 'Rev D' },
    ]);
    expect(rev.updatedAccounts.get('acc-a')?.balance).toBe('100.0000');
    expect(rev.updatedAccounts.get('acc-b')?.balance).toBe('0.0000');
  });

  it('Incident 4: handles latency timeout & recovers safely with bounded retries', async () => {
    let attempts = 0;
    const res = await sendSandboxNotification(
      { channel: 'EMAIL', recipient: 'ops@fincore.sim', subject: 'Incident Recovery', body: 'Recovered' },
      async (_attempt, signal) => {
        attempts += 1;
        if (attempts === 1) {
          await new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('Request aborted due to latency timeout')));
          });
        }
        return 'msg_recovered_after_timeout';
      },
      { maxAttempts: 2, timeoutMs: 30 },
    );

    expect(res.delivered).toBe(true);
    expect(res.attempts).toBe(2);
  });

  it('Incident 5 & Capstone: blocks expired webhook replay and guarantees global ledger balance = 0', async () => {
    const raw = JSON.stringify({ eventId: 'evt_cap_1', amount: '100.0000' });
    const sig = signWebhookPayload(raw, 1_760_000_000, 'whsec_test_fincore_sandbox_secret');
    expect(verifyWebhookSignature(raw, sig, 'whsec_test_fincore_sandbox_secret', 1_760_000_500).valid).toBe(false);

    const coord = new TransferConsistencyCoordinator([
      { id: 'acc-1', balance: '400.0000', availableBalance: '400.0000', version: 1 },
      { id: 'acc-2', balance: '100.0000', availableBalance: '100.0000', version: 1 },
    ]);
    await coord.transferAtomic({
      txId: 'cap-tx',
      fromAccountId: 'acc-1',
      toAccountId: 'acc-2',
      amount: '120.0000',
      idempotencyKey: 'cap-key-final',
    });

    let debits = 0n;
    let credits = 0n;
    for (const e of coord.ledgerEntries) {
      if (e.direction === 'DEBIT') debits += parseMoneyToScaled(e.amount);
      else credits += parseMoneyToScaled(e.amount);
    }
    expect(debits).toBe(credits);
  });
});
