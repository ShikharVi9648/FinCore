import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { SettlementStatus, WebhookStatus } from '@prisma/client';
import {
  sendSandboxNotification,
  signWebhookPayload,
  verifyWebhookSignature,
} from '../../src/modules/integrations/sandbox-provider.js';

const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  webhookEvent: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  ledgerTransaction: {
    findUnique: vi.fn(),
  },
  settlement: {
    update: vi.fn(),
    findMany: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
}));

vi.mock('../../src/lib/prisma.js', () => ({ prisma: mockPrisma }));

import { createApp } from '../../src/app.js';

describe('Assessment 08: Payment Webhooks, Deduplication, Reconciliation & Sandbox Notifications', () => {
  const app = createApp();
  const secret = 'whsec_test_fincore_sandbox_secret';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('verifies HMAC-SHA256 webhook signatures and rejects expired or tampered payloads', () => {
    const body = JSON.stringify({ eventId: 'evt_1', amount: '100.00' });
    const now = 1_760_000_000;
    const header = signWebhookPayload(body, now, secret);

    expect(verifyWebhookSignature(body, header, secret, now + 10).valid).toBe(true);
    expect(verifyWebhookSignature(`${body} `, header, secret, now + 10).valid).toBe(false);
    expect(verifyWebhookSignature(body, header, secret, now + 600).valid).toBe(false); // expired replay
  });

  it('processes valid signed webhook, reconciles settlement, and deduplicates replay (main success & duplicate path)', async () => {
    const payload = {
      eventId: 'evt_sandbox_001',
      eventType: 'payment.settled',
      providerSettlementId: 'stl_prov_001',
      transactionReference: 'PAY-1234',
      settledAmount: '150.0000',
      currency: 'USD',
    };
    const raw = JSON.stringify(payload);
    const sig = signWebhookPayload(raw, Math.floor(Date.now() / 1000), secret);

    // 1st delivery: processes & updates settlement to MATCHED
    mockPrisma.$transaction.mockImplementationOnce(async (fn) => {
      const tx = {
        webhookEvent: {
          findUnique: vi.fn().mockResolvedValueOnce(null),
          create: vi.fn().mockResolvedValueOnce({ id: 'we-1', status: WebhookStatus.RECEIVED }),
          update: vi.fn().mockResolvedValueOnce({ id: 'we-1', status: WebhookStatus.PROCESSED }),
        },
        ledgerTransaction: {
          findUnique: vi.fn().mockResolvedValueOnce({
            id: 'tx-1',
            settlement: { id: 'stl-1', expectedAmount: '150.0000' },
          }),
        },
        settlement: {
          update: vi.fn().mockResolvedValueOnce({ id: 'stl-1', status: SettlementStatus.MATCHED }),
        },
      };
      return fn(tx);
    });

    const first = await request(app)
      .post('/api/v1/webhooks/sandbox-pay')
      .set('X-Webhook-Signature', sig)
      .send(payload);

    expect(first.status).toBe(200);
    expect(first.body.data.status).toBe('PROCESSED');
    expect(first.body.data.settlementStatus).toBe('MATCHED');

    // 2nd delivery (duplicate replay of evt_sandbox_001): must return DUPLICATE_IGNORED
    mockPrisma.$transaction.mockImplementationOnce(async (fn) => {
      const tx = {
        webhookEvent: {
          findUnique: vi.fn().mockResolvedValueOnce({ id: 'we-1', status: WebhookStatus.PROCESSED }),
        },
      };
      return fn(tx);
    });

    const duplicate = await request(app)
      .post('/api/v1/webhooks/sandbox-pay')
      .set('X-Webhook-Signature', sig)
      .send(payload);

    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.status).toBe('DUPLICATE_IGNORED');
  });

  it('rejects unsigned or forged webhooks with 401', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/sandbox-pay')
      .set('X-Webhook-Signature', 't=1700000000,v1=' + '0'.repeat(64))
      .send({ eventId: 'evt_forged' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('retries transient sandbox notification failures and fails safely after max attempts', async () => {
    let calls = 0;
    const recovered = await sendSandboxNotification(
      { channel: 'EMAIL', recipient: 'alice@fincore.sim', subject: 'Transfer settled', body: 'Done' },
      async () => {
        calls += 1;
        if (calls < 2) throw new Error('Transient 503 from sandbox');
        return 'msg_recovered_2';
      },
      { maxAttempts: 3, timeoutMs: 500 },
    );
    expect(recovered.delivered).toBe(true);
    expect(recovered.attempts).toBe(2);

    await expect(
      sendSandboxNotification(
        { channel: 'SMS', recipient: '+15550100', body: 'Alert' },
        async () => {
          throw new Error('Provider outage');
        },
        { maxAttempts: 2, timeoutMs: 200 },
      ),
    ).rejects.toThrow(/Provider outage/);
  });
});
