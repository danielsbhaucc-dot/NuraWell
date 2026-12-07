import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Guard against the Oct 2026 Hobby-quota incident: ~280 retained deployments (mostly automatic
// feature-branch previews) filled the 10 GB Function Storage quota. Keep previews opt-in.
const root = path.resolve(__dirname, '../../..');
const script = path.join(root, 'scripts/vercel-ignore-build.sh');
const exitCode = (env: Record<string, string>) => {
  try {
    execFileSync('bash', [script], { env: { PATH: process.env.PATH ?? '', ...env }, cwd: root, stdio: 'ignore' });
    return 0;
  } catch (e) {
    return (e as { status?: number }).status ?? -1;
  }
};

describe('vercel cost guard', () => {
  it('git auto-deploys only main (all other branches, including ones with slashes, are off)', () => {
    const cfg = JSON.parse(readFileSync(path.join(root, 'apps/web/vercel.json'), 'utf8'));
    expect(cfg.git.deploymentEnabled.main).toBe(true);
    expect(cfg.git.deploymentEnabled['**']).toBe(false);
    expect(cfg.ignoreCommand).toContain('vercel-ignore-build.sh');
  });

  it('skips automatic previews of feature branches', () => {
    expect(exitCode({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'feat/something' })).toBe(0);
    expect(exitCode({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'dependabot/npm/x' })).toBe(0);
  });

  it('crons stay daily or rarer (each extra run costs Active CPU)', () => {
    const cfg = JSON.parse(readFileSync(path.join(root, 'apps/web/vercel.json'), 'utf8'));
    for (const c of cfg.crons ?? []) {
      const [min, hour] = String(c.schedule).split(/\s+/);
      expect(min, c.path).toMatch(/^\d+$/);
      expect(hour, c.path).toMatch(/^\d+$/);
    }
  });
});

// A push can carry several commits: the production skip decision must look at everything since the
// last successful production deployment (VERCEL_GIT_PREVIOUS_SHA), not only at HEAD^..HEAD.
describe('vercel production skip covers every commit since the last deployment', () => {
  let dir = '';
  const sha: Record<string, string> = {};
  const gitEnv = {
    PATH: process.env.PATH ?? '',
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
    GIT_CONFIG_NOSYSTEM: '1',
    HOME: os.tmpdir(),
  };
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, env: gitEnv, encoding: 'utf8' }).trim();
  const commit = (name: string, file: string) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), `${name}\n`);
    git('add', '-A');
    git('commit', '-q', '-m', name);
    sha[name] = git('rev-parse', 'HEAD');
  };
  const prodExit = (previous?: string) => {
    const env: Record<string, string> = { PATH: process.env.PATH ?? '', VERCEL_ENV: 'production' };
    if (previous !== undefined) env.VERCEL_GIT_PREVIOUS_SHA = previous;
    try {
      execFileSync('bash', [path.join(dir, 'scripts/vercel-ignore-build.sh')], { env, cwd: dir, stdio: 'ignore' });
      return 0;
    } catch (e) {
      return (e as { status?: number }).status ?? -1;
    }
  };

  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'vercel-ignore-'));
    git('init', '-q');
    mkdirSync(path.join(dir, 'scripts'));
    writeFileSync(path.join(dir, 'scripts/vercel-ignore-build.sh'), readFileSync(script));
    commit('deployed', 'apps/web/lib/a.ts');
    commit('runtime-fix', 'apps/web/lib/legal/security-docs.generated.ts');
    commit('tests-only', 'apps/web/tests/x.test.ts');
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('builds when an earlier commit in the push changed runtime code', () => {
    expect(prodExit(sha.deployed)).toBe(1);
  });

  it('still skips when nothing runtime changed since the last deployment', () => {
    expect(prodExit(sha['runtime-fix'])).toBe(0);
  });

  it('builds (fail safe) when the previous deployment SHA is not in the clone', () => {
    expect(prodExit('0123456789abcdef0123456789abcdef01234567')).toBe(1);
  });

  it('falls back to HEAD^ when Vercel gives no previous SHA', () => {
    expect(prodExit()).toBe(0);
    expect(prodExit('')).toBe(0);
  });
});
