import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Every copy of these packages in the lockfile must be at or above the patched version.
// Nightly scan 2026-12-02: GHSA-37g9-w4hg-h9qr (ws, pong flood DoS), GHSA-ghv9-86vm-4v8m (cross-spawn),
// GHSA-7cfw-w2rf-f3jc (fast-xml-parser ReDoS). Nightly 2026-12-04: GHSA-hrxw-jjj6-2g2j + GHSA-qm7q-q8h9-jg8q
// (dompurify SAFE_FOR_TEMPLATES bypass). Older floors kept so a lockfile refresh can't regress them.
const FLOORS: Record<string, string> = {
  ws: '8.23.0',
  'cross-spawn': '7.1.0',
  'fast-xml-parser': '5.12.1',
  joi: '18.3.1',
  dompurify: '3.5.0',
};

const cmp = (a: string, b: string) => {
  const pa = a.split(/[.+-]/).slice(0, 3).map(Number);
  const pb = b.split(/[.+-]/).slice(0, 3).map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};

describe('lockfile security floors', () => {
  const lock = JSON.parse(readFileSync(join(__dirname, '../../../package-lock.json'), 'utf8')) as {
    packages: Record<string, { version?: string }>;
  };
  const installed = (name: string) =>
    Object.entries(lock.packages)
      .filter(([path]) => path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`))
      .map(([path, meta]) => ({ path, version: meta.version ?? '0.0.0' }));

  it('compares versions numerically', () => {
    expect(cmp('8.23.1', '8.23.0')).toBeGreaterThan(0);
    expect(cmp('8.9.0', '8.23.0')).toBeLessThan(0);
    expect(cmp('7.1.0', '7.1.0')).toBe(0);
  });

  it.each(Object.entries(FLOORS))('%s is at or above %s everywhere', (name, floor) => {
    const copies = installed(name);
    expect(copies.length).toBeGreaterThan(0);
    for (const c of copies) expect({ ...c, ok: cmp(c.version, floor) >= 0 }).toMatchObject({ ok: true });
  });
});
