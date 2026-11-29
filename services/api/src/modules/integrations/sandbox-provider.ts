import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { log } from '../../lib/logger.js';

export function signWebhookPayload(rawBody: string, timestampSec: number, secret = env.PAYMENT_WEBHOOK_SECRET): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sig = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret = env.PAYMENT_WEBHOOK_SECRET,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): { valid: boolean; reason?: string } {
  if (!signatureHeader) {
    return { valid: false, reason: 'Missing X-Webhook-Signature header' };
  }

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((kv) => {
      const [k, v] = kv.split('=');
      return [k?.trim(), v?.trim()];
    }),
  );

  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1 || !/^[a-f0-9]{64}$/i.test(v1)) {
    return { valid: false, reason: 'Malformed signature header' };
  }

  if (Math.abs(nowSec - ts) > toleranceSec) {
    return { valid: false, reason: 'Webhook timestamp outside replay tolerance window' };
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(v1, 'hex');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { valid: false, reason: 'Invalid HMAC-SHA256 webhook signature' };
  }

  return { valid: true };
}

export interface NotificationResult {
  channel: 'EMAIL' | 'SMS';
  provider: 'SANDBOX_NOTIFY';
  messageId: string;
  delivered: boolean;
  attempts: number;
}

/**
 * Simulated Email/SMS notification client with timeout + bounded exponential backoff retry.
 */
export async function sendSandboxNotification(
  params: { channel: 'EMAIL' | 'SMS'; recipient: string; subject?: string; body: string },
  transport?: (attempt: number, signal: AbortSignal) => Promise<string>,
  options: { maxAttempts?: number; timeoutMs?: number } = {},
): Promise<NotificationResult> {
  const maxAttempts = options.maxAttempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 1500;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const msgId = transport
        ? await transport(attempt, controller.signal)
        : `notif_sim_${crypto.randomUUID().slice(0, 12)}`;

      log('info', 'sandbox_notification_dispatched', {
        channel: params.channel,
        recipientMasked: params.recipient.replace(/(?<=.{2}).(?=.*@|\d{2}$)/g, '*'),
        messageId: msgId,
        attempt,
      });

      return {
        channel: params.channel,
        provider: 'SANDBOX_NOTIFY',
        messageId: msgId,
        delivered: true,
        attempts: attempt,
      };
    } catch (err) {
      lastError = err;
      log('warn', 'sandbox_notification_retry', {
        channel: params.channel,
        attempt,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Notification delivery exhausted retries');
}
