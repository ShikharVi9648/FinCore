import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('Assessment 14: Secure Deployment, HTTPS Proxy & Encrypted Backup/Restore Drill', () => {
  it('enforces TLS 1.2/1.3, HTTP->HTTPS redirect, and security headers in Nginx config', () => {
    const nginx = fs.readFileSync(path.join(REPO_ROOT, 'infra/nginx/fincore.conf'), 'utf8');
    expect(nginx).toContain('return 301 https://');
    expect(nginx).toContain('TLSv1.2 TLSv1.3');
    expect(nginx).toContain('Strict-Transport-Security');
    expect(nginx).toContain('X-Frame-Options "DENY"');
  });

  it('executes an end-to-end AES-256 encrypted backup and SHA-256 verified restore drill', () => {
    const tmpDir = '/tmp/fincore-drill-test';
    const passFile = '/tmp/fincore-drill-pass.txt';
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(passFile, 'simulated-drill-passphrase-2026', 'utf8');

    const fixtureSql = path.join(
      REPO_ROOT,
      'services/api/prisma/migrations/0001_init_double_entry_ledger/migration.sql',
    );

    const backupOut = execFileSync(
      'bash',
      [path.join(REPO_ROOT, 'infra/scripts/backup-encrypted.sh'), tmpDir, fixtureSql],
      { env: { ...process.env, BACKUP_PASSPHRASE_FILE: passFile }, encoding: 'utf8' },
    );

    const encMatch = backupOut.match(/BACKUP_CREATED=(.+)/);
    const shaMatch = backupOut.match(/CHECKSUM_FILE=(.+)/);
    expect(encMatch).not.toBeNull();
    expect(shaMatch).not.toBeNull();

    const encFile = encMatch![1].trim();
    const shaFile = shaMatch![1].trim();

    const restoreOut = execFileSync(
      'bash',
      [path.join(REPO_ROOT, 'infra/scripts/restore-drill.sh'), encFile, shaFile],
      { env: { ...process.env, BACKUP_PASSPHRASE_FILE: passFile }, encoding: 'utf8' },
    );

    expect(restoreOut).toContain('OK');
    expect(restoreOut).toContain('PASS: Restore drill completed successfully');

    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(passFile, { force: true });
  });
});
