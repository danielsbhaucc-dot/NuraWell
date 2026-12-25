import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANDING_V2_HTML } from '../app/landing-v2/landing-html';

describe('landing-v2 public page', () => {
  it('contains no internal placeholder markers', () => {
    expect(LANDING_V2_HTML).not.toMatch(/\[להשלמה|\[לאמת/);
    expect(LANDING_V2_HTML).not.toMatch(/class="ph"/);
  });
  it('is marked noindex', () => {
    expect(LANDING_V2_HTML).toContain('name="robots" content="noindex, nofollow"');
  });
  it('is packed from the current sources', () => {
    const r = spawnSync(process.execPath, [join(__dirname, '../../../scripts/landing-v2-pack.mjs'), '--check'], { encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
  it('has no long dashes or emoji in the page', () => {
    expect(LANDING_V2_HTML).not.toMatch(/[\u2013\u2014\u2728\u{1F300}-\u{1FAFF}]/u);
  });
});
