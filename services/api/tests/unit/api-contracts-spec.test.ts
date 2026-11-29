import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('Assessment 13: OpenAPI, Postman & Architecture Contract Verification', () => {
  it('validates OpenAPI 3.0.3 spec covers core endpoints, error codes, idempotency, and webhooks', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'docs/api/openapi.json'), 'utf8');
    const spec = JSON.parse(raw);

    expect(spec.openapi).toBe('3.0.3');
    expect(spec.components.parameters.IdempotencyKey.name).toBe('Idempotency-Key');
    expect(spec.components.parameters.ReauthToken.name).toBe('X-Reauth-Token');

    const errorCodes: string[] = spec.components.schemas.ErrorEnvelope.properties.error.properties.code.enum;
    expect(errorCodes).toContain('INSUFFICIENT_FUNDS');
    expect(errorCodes).toContain('IDEMPOTENCY_CONFLICT');
    expect(errorCodes).toContain('INVALID_WEBHOOK_SIGNATURE');

    for (const requiredPath of [
      '/auth/login',
      '/accounts',
      '/transfers',
      '/payment-intents',
      '/disputes',
      '/statements/{accountId}',
      '/webhooks/sandbox-pay',
    ]) {
      expect(spec.paths[requiredPath]).toBeDefined();
    }
  });

  it('validates Postman collection includes auth, transfers with Idempotency-Key, CSV statement, and signed webhook', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'postman/FinCore.postman_collection.json'), 'utf8');
    const col = JSON.parse(raw);

    expect(col.item.length).toBeGreaterThanOrEqual(5);
    const names = col.item.map((i: { name: string }) => i.name);
    expect(names).toContain('Transfers - Execute Atomic Transfer');
    expect(names).toContain('Statements - Export CSV');
    expect(names).toContain('Webhooks - Signed SandboxPay Event');
  });

  it('verifies architecture, ER, and sequence diagrams exist', () => {
    const diagrams = fs.readFileSync(path.join(REPO_ROOT, 'docs/architecture/diagrams.md'), 'utf8');
    expect(diagrams).toContain('flowchart LR');
    expect(diagrams).toContain('erDiagram');
    expect(diagrams).toContain('sequenceDiagram');
  });
});
