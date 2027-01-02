import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@platform/content-engine';
import { aiFeatureLabel } from '@/lib/admin/cost-model';
import { meteredFetch, withAiUsage, withDefaultAiFeature } from '@/lib/ai/usage-meter';

// Next sets this global at runtime; the meter reads it when it loads.
vi.hoisted(() => Object.assign(globalThis, { AsyncLocalStorage: process.getBuiltinModule('node:async_hooks').AsyncLocalStorage }));

const ROOT = join(__dirname, '..');
function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) ? [path] : [];
  });
}
const files = [...sources('lib'), ...sources('app')].map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));

/** Names passed to the meter as plain strings. */
function recordedNames(): string[] {
  const patterns = [
    /withDefaultAiFeature\(\s*'([^']+)'/g,
    /withAiUser\([^,]+,\s*'([^']+)'/g,
    /(?:withAiUsage|enterAiUsage|meteredFetch)\([^)]*?feature: '([^']+)'/g,
    /_FEATURE = '([^']+)'/g,
  ];
  return [...new Set(files.flatMap(({ text }) => patterns.flatMap((p) => [...text.matchAll(p)].map((m) => m[1] ?? ''))))];
}

describe('AI spending names', () => {
  it('has a Hebrew name for every action the code records', () => {
    const names = recordedNames();
    expect(names.length).toBeGreaterThan(30);
    expect(names.filter((n) => !/[א-ת]/.test(aiFeatureLabel(n)))).toEqual([]);
  });

  it('names every role of the lesson engine', () => {
    const roles = Object.keys({ researcher: 1, writer: 1, grounding: 1, second: 1, clarity: 1, editor: 1, judge: 1, auditor: 1 } satisfies Record<Role, 1>);
    expect(roles.filter((r) => !/[א-ת]/.test(aiFeatureLabel(`content-engine:${r}`)))).toEqual([]);
  });

  it('shows an unknown name as recorded, and calls without a name as such', () => {
    expect(aiFeatureLabel('brand_new_feature')).toBe('brand_new_feature');
    expect(aiFeatureLabel('untagged:lib/x.ts')).toBe('פעולה שנרשמה בלי שם');
  });
});

describe('default name of a shared AI helper', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Runs one metered call and returns the row it wrote. */
  async function recordedBy(run: (call: () => Promise<Response>) => Promise<Response>) {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
    const rows: { feature: string }[] = [];
    vi.stubGlobal('fetch', (url: string, init: { body: string }) => {
      if (String(url).includes('/ai_usage_events')) rows.push(JSON.parse(init.body));
      return Promise.resolve(Response.json({}));
    });
    const metered = meteredFetch(() => Promise.resolve(Response.json({ model: 'm', usage: { cost: 0.01 } })));
    await run(() => metered('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'm', messages: [] }) }));
    vi.unstubAllEnvs();
    return rows.map((r) => r.feature);
  }

  it('names the call when nobody above did', async () => {
    expect(await recordedBy((call) => withDefaultAiFeature('sos_support', call))).toEqual(['sos_support']);
  });

  it('keeps the name the caller already gave', async () => {
    expect(await recordedBy((call) => withAiUsage({ feature: 'journey_agent' }, () => withDefaultAiFeature('step_ai_fill', call)))).toEqual(['journey_agent']);
  });
});
