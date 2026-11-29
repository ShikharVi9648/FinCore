import { describe, expect, it } from 'vitest';
import { AccountStatus, AccountType, EntryDirection } from '@prisma/client';
import {
  addMoney,
  compareMoney,
  formatMoneyDisplay,
  parseMoneyToScaled,
  subtractMoney,
} from '../../src/lib/decimal.js';
import {
  AccountSnapshot,
  computeUpdatedAccountBalances,
  sortAccountIdsForLocking,
  validateLedgerLegs,
} from '../../src/modules/ledger/ledger.engine.js';

describe('Assessment 03: Double-Entry Ledger & Fixed-Point Decimal Invariants', () => {
  it('avoids IEEE-754 floating-point drift using scaled BigInt arithmetic', () => {
    expect(addMoney('0.1', '0.2')).toBe('0.3000');
    expect(subtractMoney('1000.0000', '0.0001')).toBe('999.9999');
    expect(formatMoneyDisplay('12.3450')).toBe('12.34'); // half-even rounding
    expect(formatMoneyDisplay('12.3550')).toBe('12.36'); // half-even rounding
    expect(parseMoneyToScaled('999999999999.9999')).toBe(9999999999999999n);
  });

  it('validates a balanced 3-leg transfer with fee split (main success path)', () => {
    const legs = [
      { accountId: 'acc-alice', direction: EntryDirection.DEBIT, amount: '101.5000', currency: 'USD', description: 'Transfer + fee' },
      { accountId: 'acc-bob', direction: EntryDirection.CREDIT, amount: '100.0000', currency: 'USD', description: 'Principal received' },
      { accountId: 'acc-fee', direction: EntryDirection.CREDIT, amount: '1.5000', currency: 'USD', description: 'Platform fee' },
    ];
    expect(() => validateLedgerLegs(legs, 'USD')).not.toThrow();

    const accounts = new Map<string, AccountSnapshot>([
      ['acc-alice', { id: 'acc-alice', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '500.0000', availableBalance: '500.0000', version: 1 }],
      ['acc-bob', { id: 'acc-bob', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '50.0000', availableBalance: '50.0000', version: 1 }],
      ['acc-fee', { id: 'acc-fee', accountType: AccountType.SYSTEM_FEE, currency: 'USD', status: AccountStatus.ACTIVE, balance: '0.0000', availableBalance: '0.0000', version: 1 }],
    ]);

    const { updatedAccounts, legBalancesAfter } = computeUpdatedAccountBalances(accounts, legs);
    expect(updatedAccounts.get('acc-alice')?.balance).toBe('398.5000');
    expect(updatedAccounts.get('acc-bob')?.balance).toBe('150.0000');
    expect(updatedAccounts.get('acc-fee')?.balance).toBe('1.5000');
    expect(legBalancesAfter).toEqual(['398.5000', '150.0000', '1.5000']);
  });

  it('rejects unbalanced ledger entries, single-leg entries, zero/negative amounts, and currency mismatches', () => {
    expect(() =>
      validateLedgerLegs(
        [{ accountId: 'acc-1', direction: EntryDirection.DEBIT, amount: '10.0000', currency: 'USD', description: 'Single' }],
        'USD',
      ),
    ).toThrow(/at least 2 legs/);

    expect(() =>
      validateLedgerLegs(
        [
          { accountId: 'acc-1', direction: EntryDirection.DEBIT, amount: '10.0000', currency: 'USD', description: 'Debit' },
          { accountId: 'acc-2', direction: EntryDirection.CREDIT, amount: '9.9999', currency: 'USD', description: 'Credit' },
        ],
        'USD',
      ),
    ).toThrow(/Unbalanced ledger posting/);

    expect(() =>
      validateLedgerLegs(
        [
          { accountId: 'acc-1', direction: EntryDirection.DEBIT, amount: '0.0000', currency: 'USD', description: 'Zero' },
          { accountId: 'acc-2', direction: EntryDirection.CREDIT, amount: '0.0000', currency: 'USD', description: 'Zero' },
        ],
        'USD',
      ),
    ).toThrow(/strictly positive/);

    expect(() =>
      validateLedgerLegs(
        [
          { accountId: 'acc-1', direction: EntryDirection.DEBIT, amount: '10.0000', currency: 'EUR', description: 'Mismatch' },
          { accountId: 'acc-2', direction: EntryDirection.CREDIT, amount: '10.0000', currency: 'USD', description: 'Credit' },
        ],
        'USD',
      ),
    ).toThrow(/Currency mismatch/);
  });

  it('enforces boundary rules: insufficient available balance and frozen account rejection', () => {
    const accounts = new Map<string, AccountSnapshot>([
      ['acc-alice', { id: 'acc-alice', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.ACTIVE, balance: '100.0000', availableBalance: '25.0000', version: 1 }],
      ['acc-bob', { id: 'acc-bob', accountType: AccountType.CUSTOMER_CHECKING, currency: 'USD', status: AccountStatus.FROZEN, balance: '50.0000', availableBalance: '50.0000', version: 1 }],
    ]);

    // Hold reduces availableBalance to 25.0000 while balance is 100.0000 -> 50.0000 transfer must fail
    expect(() =>
      computeUpdatedAccountBalances(accounts, [
        { accountId: 'acc-alice', direction: EntryDirection.DEBIT, amount: '50.0000', currency: 'USD', description: 'Over available' },
        { accountId: 'acc-bob', direction: EntryDirection.CREDIT, amount: '50.0000', currency: 'USD', description: 'Credit' },
      ]),
    ).toThrow(/insufficient available balance/i);

    // Within available balance, but destination is FROZEN -> must fail without mutating input map
    expect(() =>
      computeUpdatedAccountBalances(accounts, [
        { accountId: 'acc-alice', direction: EntryDirection.DEBIT, amount: '10.0000', currency: 'USD', description: 'Debit' },
        { accountId: 'acc-bob', direction: EntryDirection.CREDIT, amount: '10.0000', currency: 'USD', description: 'Frozen target' },
      ]),
    ).toThrow(/FROZEN/);

    expect(compareMoney(accounts.get('acc-alice')!.balance, '100.0000')).toBe(0);
  });

  it('sorts account IDs deterministically to prevent deadlocks across concurrent reverse transfers', () => {
    const abOrder = sortAccountIdsForLocking([
      { accountId: 'uuid-z', direction: EntryDirection.DEBIT, amount: '10.00', currency: 'USD', description: 'A->B' },
      { accountId: 'uuid-a', direction: EntryDirection.CREDIT, amount: '10.00', currency: 'USD', description: 'A->B' },
    ]);
    const baOrder = sortAccountIdsForLocking([
      { accountId: 'uuid-a', direction: EntryDirection.DEBIT, amount: '10.00', currency: 'USD', description: 'B->A' },
      { accountId: 'uuid-z', direction: EntryDirection.CREDIT, amount: '10.00', currency: 'USD', description: 'B->A' },
    ]);
    expect(abOrder).toEqual(['uuid-a', 'uuid-z']);
    expect(baOrder).toEqual(['uuid-a', 'uuid-z']);
  });
});
