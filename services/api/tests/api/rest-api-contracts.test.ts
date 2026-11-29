import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { AccountStatus, AccountType, DisputeStatus, UserRole } from '@prisma/client';
import { signAccessToken } from '../../src/modules/auth/auth.crypto.js';

// Mock Prisma so API validation, RBAC, ownership, pagination, CSV export, and error handling
// are tested fast and deterministically even without a running PostgreSQL instance.
const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  account: {
    findMany: vi.fn(),
    count: vi.fn(),
    findUnique: vi.fn(),
  },
  wallet: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  beneficiary: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
  },
  ledgerTransaction: {
    findMany: vi.fn(),
    count: vi.fn(),
    findUnique: vi.fn(),
  },
  ledgerEntry: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  paymentIntent: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  dispute: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
  },
}));

vi.mock('../../src/lib/prisma.js', () => ({ prisma: mockPrisma }));

import { createApp } from '../../src/app.js';

describe('Assessment 02: Financial REST APIs (Validation, Auth, Error Envelope & Contracts)', () => {
  const app = createApp();
  const aliceToken = signAccessToken({
    sub: '11111111-1111-1111-1111-111111111111',
    email: 'alice@fincore.sim',
    role: UserRole.CUSTOMER,
  });
  const analystToken = signAccessToken({
    sub: '22222222-2222-2222-2222-222222222222',
    email: 'analyst@fincore.sim',
    role: UserRole.OPERATIONS_ANALYST,
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('serves /health, /ready, and /metrics with X-Request-Id header', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');
    expect(health.headers['x-request-id']).toBeDefined();

    mockPrisma.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    const ready = await request(app).get('/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.database).toBe('connected');

    const metricsRes = await request(app).get('/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain('fincore_http_requests_total');
  });

  it('enforces authentication and returns safe structured error envelope without stack traces', async () => {
    const res = await request(app).get('/api/v1/accounts');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(res.body.requestId).toBeDefined();
    expect(JSON.stringify(res.body)).not.toContain('at Object.');
  });

  it('validates beneficiary creation, rejects invalid input, and creates verified beneficiary', async () => {
    const invalid = await request(app)
      .post('/api/v1/beneficiaries')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ nickname: 'A', accountNumber: '12' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    mockPrisma.beneficiary.findUnique.mockResolvedValueOnce(null);
    mockPrisma.beneficiary.create.mockResolvedValueOnce({
      id: '33333333-3333-3333-3333-333333333333',
      userId: '11111111-1111-1111-1111-111111111111',
      nickname: 'Bob Wallet',
      recipientName: 'Bob Vance',
      bankName: 'FinCore Sim',
      accountNumber: 'FC-1000-0002',
      routingCode: 'FINCORE-INTERNAL',
      currency: 'USD',
      status: 'VERIFIED',
    });

    const valid = await request(app)
      .post('/api/v1/beneficiaries')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        nickname: 'Bob Wallet',
        recipientName: 'Bob Vance',
        bankName: 'FinCore Sim',
        accountNumber: 'FC-1000-0002',
        routingCode: 'FINCORE-INTERNAL',
        currency: 'USD',
      });
    expect(valid.status).toBe(201);
    expect(valid.body.data.nickname).toBe('Bob Wallet');
  });

  it('rejects transfers missing Idempotency-Key or invalid amounts', async () => {
    const missingKey = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        fromAccountId: '44444444-4444-4444-4444-444444444444',
        toAccountNumber: 'FC-1000-0002',
        amount: '50.00',
        currency: 'USD',
      });
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.error.code).toBe('VALIDATION_ERROR');

    const badAmount = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .set('Idempotency-Key', 'idem-12345')
      .send({
        fromAccountId: '44444444-4444-4444-4444-444444444444',
        toAccountNumber: 'FC-1000-0002',
        amount: '-10.00',
        currency: 'USD',
      });
    expect(badAmount.status).toBe(400);
  });

  it('enforces resource-level ownership on account details and supports statement CSV export', async () => {
    mockPrisma.account.findUnique.mockResolvedValueOnce({
      id: '55555555-5555-5555-5555-555555555555',
      userId: '99999999-9999-9999-9999-999999999999', // Another user!
      accountNumber: 'FC-9999-0001',
      accountType: AccountType.CUSTOMER_CHECKING,
      currency: 'USD',
      status: AccountStatus.ACTIVE,
      balance: '500.0000',
      availableBalance: '500.0000',
    });

    const forbidden = await request(app)
      .get('/api/v1/accounts/55555555-5555-5555-5555-555555555555')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');

    mockPrisma.account.findUnique.mockResolvedValueOnce({
      id: '44444444-4444-4444-4444-444444444444',
      userId: '11111111-1111-1111-1111-111111111111',
      accountNumber: 'FC-1000-0001',
      currency: 'USD',
      balance: '2500.0000',
    });
    mockPrisma.ledgerEntry.findMany.mockResolvedValueOnce([
      {
        id: 'entry-1',
        createdAt: new Date('2026-11-29T10:00:00Z'),
        direction: 'CREDIT',
        amount: '2500.0000',
        currency: 'USD',
        balanceAfter: '2500.0000',
        description: 'Opening simulated deposit',
        transaction: { referenceCode: 'SEED-001', type: 'DEPOSIT', status: 'SETTLED' },
      },
    ]);
    mockPrisma.ledgerEntry.count.mockResolvedValueOnce(1);

    const csvRes = await request(app)
      .get('/api/v1/statements/44444444-4444-4444-4444-444444444444?format=csv')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('SEED-001');
  });

  it('enforces RBAC on dispute resolution (customer blocked, analyst allowed)', async () => {
    const customerResolve = await request(app)
      .patch('/api/v1/disputes/66666666-6666-6666-6666-666666666666')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ status: 'RESOLVED_REFUNDED', resolutionNotes: 'Self-approve attempt' });
    expect(customerResolve.status).toBe(403);

    mockPrisma.dispute.findUnique.mockResolvedValueOnce({
      id: '66666666-6666-6666-6666-666666666666',
      status: DisputeStatus.OPEN,
    });
    mockPrisma.dispute.update.mockResolvedValueOnce({
      id: '66666666-6666-6666-6666-666666666666',
      status: DisputeStatus.RESOLVED_REFUNDED,
      resolutionNotes: 'Verified provider failure',
    });
    mockPrisma.auditLog.create.mockResolvedValueOnce({});

    const analystResolve = await request(app)
      .patch('/api/v1/disputes/66666666-6666-6666-6666-666666666666')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ status: 'RESOLVED_REFUNDED', resolutionNotes: 'Verified provider failure' });
    expect(analystResolve.status).toBe(200);
    expect(analystResolve.body.data.status).toBe('RESOLVED_REFUNDED');
  });

  it('handles database outage gracefully on /ready (failure path)', async () => {
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const ready = await request(app).get('/ready');
    expect(ready.status).toBe(503);
    expect(ready.body.status).toBe('not_ready');
    expect(ready.body.database).toBe('disconnected');
  });
});
