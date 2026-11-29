import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('Assessment 09: Container Security & Multi-Environment Compose Validation', () => {
  const dockerfiles = [
    'services/api/Dockerfile',
    'apps/web/Dockerfile',
    'services/analytics/Dockerfile',
  ];

  it('enforces non-root USER and HEALTHCHECK in every service Dockerfile', () => {
    for (const rel of dockerfiles) {
      const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      expect(content).toMatch(/^USER\s+(?!root)\S+/m);
      expect(content).toMatch(/^HEALTHCHECK\s+/m);
      expect(content).not.toMatch(/JWT_ACCESS_SECRET\s*=\s*['"]?[a-zA-Z0-9]{10,}/);
    }
  });

  it('enforces internal private network, persistent volumes, and secret injection in docker-compose.yml', () => {
    const compose = fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8');
    expect(compose).toContain('fincore_private:');
    expect(compose).toContain('internal: true');
    expect(compose).toContain('pgdata:');
    expect(compose).toContain('redisdata:');
    expect(compose).toContain('${JWT_ACCESS_SECRET:?');
    expect(compose).toContain('${DATABASE_URL:?');
    expect(compose).toContain('condition: service_healthy');
  });

  it('strips public database/redis ports in staging and production overrides', () => {
    const staging = fs.readFileSync(path.join(REPO_ROOT, 'infra/compose/docker-compose.staging.yml'), 'utf8');
    const prod = fs.readFileSync(path.join(REPO_ROOT, 'infra/compose/docker-compose.prod.yml'), 'utf8');

    expect(staging).toContain('ports: !reset []');
    expect(prod).toContain('ports: !reset []');
    expect(prod).toContain('443:443');
    expect(prod).toContain('proxy:');
  });
});
