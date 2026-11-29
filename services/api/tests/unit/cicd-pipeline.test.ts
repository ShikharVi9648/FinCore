import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('Assessment 11: Secure Financial CI/CD Pipeline Verification', () => {
  it('defines secret scanning, dependency audit, image scanning, and provenance attestation in ci-security.yml', () => {
    const ci = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci-security.yml'), 'utf8');
    expect(ci).toContain('gitleaks/gitleaks-action');
    expect(ci).toContain('pip-audit');
    expect(ci).toContain('npm audit');
    expect(ci).toContain('aquasecurity/trivy-action');
    expect(ci).toContain('actions/attest-build-provenance');
  });

  it('defines staging validation, production approval gate, and automated rollback in cd-deploy.yml', () => {
    const cd = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/cd-deploy.yml'), 'utf8');
    expect(cd).toContain('deploy-staging:');
    expect(cd).toContain('name: staging');
    expect(cd).toContain('needs: [deploy-staging]');
    expect(cd).toContain('name: production');
    expect(cd).toContain('if: failure()');
    expect(cd).toContain('Rollback');
  });
});
