import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/demo-access/claim', () => ({ revokeDemoSessionsForLink: vi.fn(async () => {}), killDeadDemoAuthSessions: vi.fn(async () => {}) }));

import { patchTester, pauseAllTesters, readThread, type TesterRow } from '@/lib/ai-testers/service';

const tester = (id: string, over: Partial<TesterRow> = {}) =>
  ({ id, name: `סוכן ${id}`, user_id: `u-${id}`, link_id: `l-${id}`, status: 'active', monthly_budget_usd: 3, ends_at: '2999-01-01T00:00:00Z', ...over }) as TesterRow;

/** Rows per table; `fail(table, op, id)` makes that query return a DB error. */
function fake(tables: Record<string, Record<string, unknown>[]>, fail: (table: string, op: string, id?: unknown) => boolean = () => false) {
  const writes: { table: string; id: unknown; payload: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    let op = 'select';
    let payload: Record<string, unknown> = {};
    const eq: Record<string, unknown> = {};
    const run = () => {
      const id = eq.id ?? eq.link_id ?? eq.tester_id;
      if (fail(table, op, id)) return { data: null, error: { message: 'db down' } };
      if (op === 'update') writes.push({ table, id, payload });
      return { data: (tables[table] ?? []).filter((r) => Object.entries(eq).every(([k, v]) => r[k] === undefined || r[k] === v)), error: null };
    };
    const b: Record<string, unknown> = {};
    for (const k of ['select', 'is', 'order', 'limit']) b[k] = () => b;
    b.eq = (k: string, v: unknown) => ((eq[k] = v), b);
    b.update = (p: Record<string, unknown>) => ((op = 'update'), (payload = p), b);
    b.maybeSingle = async () => {
      const r = run();
      return { ...r, data: r.data?.[0] ?? null };
    };
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok);
    return b;
  };
  return { admin: { from } as unknown as SupabaseClient, writes };
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

describe('stopping a tester never looks done when it is not', () => {
  it('pause: a DB error on any step is returned, and the status stays active so it can be retried', async () => {
    for (const table of ['demo_access_links', 'demo_access_sessions', 'ai_testers']) {
      const f = fake({}, (t, op) => t === table && op === 'update');
      const r = await patchTester(f.admin, tester('a'), { action: 'pause' }, 'x');
      expect(r).toMatchObject({ ok: false, status: 500, error: expect.stringContaining('לא הושלמה') });
      expect(f.writes.some((w) => w.table === 'ai_testers')).toBe(false);
    }
  });
  it('pause: success', async () => {
    const f = fake({});
    expect(await patchTester(f.admin, tester('a'), { action: 'pause' }, 'x')).toEqual({ ok: true });
    expect(f.writes.at(-1)).toMatchObject({ table: 'ai_testers', payload: { status: 'paused' } });
  });
  it('end: fails when the link is still open', async () => {
    const open = fake({ demo_access_links: [{ id: 'l-a', revoked_at: null }] });
    expect(await patchTester(open.admin, tester('a'), { action: 'end' }, 'x')).toMatchObject({ ok: false, status: 500 });
    expect(open.writes).toEqual([]);
    const closed = fake({ demo_access_links: [{ id: 'l-a', revoked_at: '2026-12-29T10:00:00Z' }] });
    expect(await patchTester(closed.admin, tester('a'), { action: 'end' }, 'x')).toEqual({ ok: true });
  });
  it('pause all: one failure does not stop the others, and is named', async () => {
    const rows = [tester('a'), tester('b'), tester('c')] as unknown as Record<string, unknown>[];
    const f = fake({ ai_testers: rows }, (t, op, id) => t === 'demo_access_links' && op === 'update' && id === 'l-b');
    expect(await pauseAllTesters(f.admin)).toEqual({ paused: 2, failed: ['סוכן b'] });
  });
  it('pause all: throws when the list can not be read (not "0 paused")', async () => {
    await expect(pauseAllTesters(fake({}, () => true).admin)).rejects.toThrow('db down');
  });
  it('thread: an error is not an empty conversation', async () => {
    await expect(readThread(fake({}, () => true).admin, 'a')).rejects.toThrow('db down');
  });
  it('an ended and expired tester can be extended', async () => {
    const f = fake({});
    const r = await patchTester(f.admin, tester('a', { status: 'ended', ends_at: '2020-01-01T00:00:00Z' }), { action: 'update', extend_days: 5 }, 'x');
    expect(r).toEqual({ ok: true });
    expect(Date.parse(String(f.writes[0].payload.ends_at))).toBeGreaterThan(Date.now());
  });
});
