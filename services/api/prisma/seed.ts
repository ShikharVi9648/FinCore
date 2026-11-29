import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { AccountType, BeneficiaryStatus, EntryDirection, PrismaClient, TransactionType, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { postAtomicLedgerTransaction } from '../src/modules/ledger/ledger.engine.js';

for (const candidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
  }
}

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding FinCore simulated database...');

  const passwordHash = await bcrypt.hash('FinCore!Sim2026', 10);

  // 1. Seed system accounts (treasury, fee, clearing, merchant settlement)
  const systemAccounts = [
    { accountNumber: 'SYS-TREASURY-USD', accountType: AccountType.SYSTEM_TREASURY, currency: 'USD' },
    { accountNumber: 'SYS-FEE-USD', accountType: AccountType.SYSTEM_FEE, currency: 'USD' },
    { accountNumber: 'SYS-CLEARING-USD', accountType: AccountType.SYSTEM_CLEARING, currency: 'USD' },
    { accountNumber: 'SYS-MERCHANT-USD', accountType: AccountType.MERCHANT_SETTLEMENT, currency: 'USD' },
  ];

  const accountByNumber = new Map<string, string>();
  for (const sys of systemAccounts) {
    const acc = await prisma.account.upsert({
      where: { accountNumber: sys.accountNumber },
      update: {},
      create: {
        accountNumber: sys.accountNumber,
        accountType: sys.accountType,
        currency: sys.currency,
        balance: '0.0000',
        availableBalance: '0.0000',
      },
    });
    accountByNumber.set(sys.accountNumber, acc.id);
  }

  // 2. Seed users across all 5 FinCore roles
  const usersSeed = [
    { email: 'alice@fincore.sim', fullName: 'Alice Mercer', role: UserRole.CUSTOMER, mfaEnabled: true },
    { email: 'bob@fincore.sim', fullName: 'Bob Vance', role: UserRole.CUSTOMER, mfaEnabled: false },
    { email: 'support@fincore.sim', fullName: 'Sam Support', role: UserRole.SUPPORT_AGENT, mfaEnabled: true },
    { email: 'analyst@fincore.sim', fullName: 'Olivia Analyst', role: UserRole.OPERATIONS_ANALYST, mfaEnabled: true },
    { email: 'finance@fincore.sim', fullName: 'Frank Finance', role: UserRole.FINANCE_ADMIN, mfaEnabled: true },
    { email: 'admin@fincore.sim', fullName: 'Ada Admin', role: UserRole.PLATFORM_ADMIN, mfaEnabled: true },
  ];

  const userByEmail = new Map<string, string>();
  for (const u of usersSeed) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        email: u.email,
        passwordHash,
        fullName: u.fullName,
        role: u.role,
        mfaEnabled: u.mfaEnabled,
        mfaSecret: u.mfaEnabled ? 'SIMULATED_TOTP_SECRET_JBSWY3DPEHPK3PXP' : null,
      },
    });
    userByEmail.set(u.email, user.id);
  }

  // 3. Seed customer checking accounts & wallets + initial simulated funding via double-entry
  const customerConfigs = [
    { email: 'alice@fincore.sim', accountNumber: 'FC-1000-0001', label: 'Alice Primary USD Wallet', seedAmount: '2500.0000' },
    { email: 'bob@fincore.sim', accountNumber: 'FC-1000-0002', label: 'Bob Primary USD Wallet', seedAmount: '1000.0000' },
  ];

  const treasuryId = accountByNumber.get('SYS-TREASURY-USD')!;

  for (const cfg of customerConfigs) {
    const userId = userByEmail.get(cfg.email)!;
    const existing = await prisma.account.findUnique({ where: { accountNumber: cfg.accountNumber } });
    if (!existing) {
      await prisma.$transaction(async (tx) => {
        const account = await tx.account.create({
          data: {
            userId,
            accountNumber: cfg.accountNumber,
            accountType: AccountType.CUSTOMER_CHECKING,
            currency: 'USD',
            balance: '0.0000',
            availableBalance: '0.0000',
          },
        });
        await tx.wallet.create({
          data: {
            userId,
            accountId: account.id,
            label: cfg.label,
            currency: 'USD',
            isPrimary: true,
            dailyTransferLimit: '10000.0000',
          },
        });
        await postAtomicLedgerTransaction(tx, {
          referenceCode: `SEED-${cfg.accountNumber}`,
          type: TransactionType.DEPOSIT,
          currency: 'USD',
          amount: cfg.seedAmount,
          description: `Simulated opening balance for ${cfg.email}`,
          idempotencyKey: `seed-deposit-${cfg.accountNumber}`,
          initiatedByUserId: userId,
          legs: [
            {
              accountId: treasuryId,
              direction: EntryDirection.DEBIT,
              amount: cfg.seedAmount,
              currency: 'USD',
              description: `Treasury funding for ${cfg.accountNumber}`,
            },
            {
              accountId: account.id,
              direction: EntryDirection.CREDIT,
              amount: cfg.seedAmount,
              currency: 'USD',
              description: `Opening simulated deposit`,
            },
          ],
        });
      });
    }
  }

  // 4. Seed verified beneficiary for Alice
  const aliceId = userByEmail.get('alice@fincore.sim')!;
  await prisma.beneficiary.upsert({
    where: {
      userId_accountNumber_routingCode: {
        userId: aliceId,
        accountNumber: 'FC-1000-0002',
        routingCode: 'FINCORE-INTERNAL',
      },
    },
    update: {},
    create: {
      userId: aliceId,
      nickname: 'Bob Wallet',
      recipientName: 'Bob Vance',
      bankName: 'FinCore Simulated Bank',
      accountNumber: 'FC-1000-0002',
      routingCode: 'FINCORE-INTERNAL',
      currency: 'USD',
      status: BeneficiaryStatus.VERIFIED,
    },
  });

  console.log('FinCore seed complete.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
