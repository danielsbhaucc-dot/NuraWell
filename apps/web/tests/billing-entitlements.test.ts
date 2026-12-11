import { describe, expect, it, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('server-only', () => ({}));
import {
  aiSpendLimitResponse,
  chatPlanLimitResponse,
  checkAiSpendEntitlement,
  checkChatEntitlement,
  israelDay,
  israelMonthStart,
  nextIsraelMidnight,
  nextIsraelMonthStart,
  resolveUserPlan,
} from '@/lib/billing/entitlements';
import { parsePlanLimit } from '@/lib/billing/plan-limit';
import { BillingLimitNotice, isPlanLimitError } from '@/components/billing/BillingLimitNotice';

const U = '11111111-1111-4111-8111-111111111111';

type Sub = { id: string; user_id: string; tier: string; plan_code?: string | null; billing_interval: string | null; status: string; provider: string; trial_ends_at: string | null; current_period_end: string | null; cancel_at_period_end: boolean };

/**
 * Fake service-role client: subscriptions/profiles reads, auth.admin.getUserById, and the two RPCs with the same
 * semantics as migration 000276 (counter per (user, day); spend summed since p_month_start).
 */
function fakeAdmin(o: { role?: string | null; plan?: string; subs?: Sub[]; spend?: { at: string; usd: number }[]; appMeta?: Record<string, unknown> | null; failRpc?: boolean; failSubs?: boolean } = {}) {
  const counters = new Map<string, number>();
  const calls: { rpc: string; args: Record<string, unknown> }[] = [];
  const spendSince = (since: string) => (o.spend ?? []).filter((s) => s.at >= since).reduce((a, s) => a + s.usd, 0);
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'order', 'limit']) b[k] = () => b;
    const result = () => {
      if (table === 'subscriptions') return o.failSubs ? { data: null, error: { code: '57014' } } : { data: o.subs ?? [], error: null };
      if (table === 'profiles') return { data: { role: o.role ?? 'user', plan: o.plan ?? 'basic' }, error: null };
      return { data: null, error: null };
    };
    b.maybeSingle = async () => result();
    b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
    return b;
  };
  const admin = {
    calls,
    counters,
    from: (t: string) => builder(t),
    auth: { admin: { getUserById: async () => ({ data: { user: { app_metadata: o.appMeta ?? {} } }, error: null }) } },
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ rpc: name, args });
      if (o.failRpc) return { data: null, error: { code: '08006', message: 'connection' } };
      if (name === 'ai_spend_since_usd') return { data: spendSince(String(args.p_since)), error: null };
      if (name === 'chat_entitlement_consume') {
        const spend = spendSince(String(args.p_month_start));
        const key = `${args.p_user}|${args.p_day}`;
        const used = counters.get(key) ?? 0;
        if (args.p_budget_usd != null && spend >= Number(args.p_budget_usd)) return { data: [{ allowed: false, reason: 'spend_cap', used, spend_usd: spend }], error: null };
        const lim = args.p_daily_limit as number | null;
        if (lim != null && used >= lim) return { data: [{ allowed: false, reason: 'daily_limit', used, spend_usd: spend }], error: null };
        counters.set(key, used + 1);
        return { data: [{ allowed: true, reason: null, used: used + 1, spend_usd: spend }], error: null };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
  };
  return admin;
}

const ON = { mode: 'on' as const, appMetadata: {} };
// 2026-12-11 is winter: Israel = UTC+2.
const AT = (iso: string) => new Date(iso);

afterEach(() => vi.restoreAllMocks());

describe('Israel calendar helpers', () => {
  it('day, next midnight and month boundaries follow Asia/Jerusalem (incl. DST)', () => {
    expect(israelDay(AT('2026-12-11T21:59:00Z'))).toBe('2026-12-11');
    expect(israelDay(AT('2026-12-11T22:01:00Z'))).toBe('2026-12-12'); // after 00:00 in Israel
    expect(nextIsraelMidnight(AT('2026-12-11T10:00:00Z')).toISOString()).toBe('2026-12-11T22:00:00.000Z');
    expect(nextIsraelMidnight(AT('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-07-01T21:00:00.000Z'); // summer UTC+3
    expect(israelMonthStart(AT('2026-12-11T10:00:00Z')).toISOString()).toBe('2026-11-30T22:00:00.000Z');
    expect(nextIsraelMonthStart(AT('2026-12-11T10:00:00Z')).toISOString()).toBe('2026-12-31T22:00:00.000Z');
    expect(israelMonthStart(AT('2026-11-30T22:30:00Z')).toISOString()).toBe('2026-11-30T22:00:00.000Z'); // already Dec 1 in Israel
  });
});

describe('resolveUserPlan', () => {
  it('staff → exempt premium; live plan_code wins; legacy tier premium → basic plan; nothing → free', async () => {
    expect(await resolveUserPlan(fakeAdmin({ role: 'admin' }) as never, U, { appMetadata: {} })).toMatchObject({ planId: 'premium', source: 'staff', exempt: true });
    expect(await resolveUserPlan(fakeAdmin({ role: 'test' }) as never, U, { appMetadata: {} })).toMatchObject({ exempt: true });
    const sub = (p: Partial<Sub>): Sub => ({ id: 's', user_id: U, tier: 'premium', billing_interval: 'monthly', status: 'active', provider: 'none', trial_ends_at: null, current_period_end: null, cancel_at_period_end: false, ...p });
    expect(await resolveUserPlan(fakeAdmin({ subs: [sub({ plan_code: 'phone' })] }) as never, U, { appMetadata: {} })).toMatchObject({ planId: 'premium', source: 'subscription' });
    expect(await resolveUserPlan(fakeAdmin({ subs: [sub({})] }) as never, U, { appMetadata: {} })).toMatchObject({ planId: 'basic' });
    expect(await resolveUserPlan(fakeAdmin({ subs: [sub({ status: 'expired' })] }) as never, U, { appMetadata: {} })).toMatchObject({ planId: 'free', source: 'free' });
  });

  it('parent license: active → plan recorded on the profile; outage → still licensed (fail open); revoked → free', async () => {
    const meta = { pl_lic: 'lic_abcdef123' };
    expect(await resolveUserPlan(fakeAdmin({ plan: 'premium' }) as never, U, { appMetadata: meta, licenseReason: async () => 'active' })).toMatchObject({ planId: 'premium', source: 'license' });
    expect(await resolveUserPlan(fakeAdmin({ plan: 'bogus' }) as never, U, { appMetadata: meta, licenseReason: async () => 'no_status' })).toMatchObject({ planId: 'basic', source: 'license' });
    expect(await resolveUserPlan(fakeAdmin() as never, U, { appMetadata: meta, licenseReason: async () => 'revoked' })).toMatchObject({ planId: 'free' });
    // app_metadata looked up when not given
    expect(await resolveUserPlan(fakeAdmin({ appMeta: meta }) as never, U, { licenseReason: async () => 'active' })).toMatchObject({ source: 'license' });
  });
});

describe('checkChatEntitlement', () => {
  it('off (default): no DB work at all', async () => {
    const admin = fakeAdmin();
    expect(await checkChatEntitlement(admin as never, U, { mode: 'off' })).toEqual({ ok: true, skipped: 'not_enforced' });
    expect(admin.calls).toEqual([]);
  });

  it('free plan: 20 messages per Israeli day, the 21st is refused with reset at next Israeli midnight', async () => {
    const admin = fakeAdmin();
    const now = AT('2026-12-11T10:00:00Z');
    for (let i = 1; i <= 20; i++) expect(await checkChatEntitlement(admin as never, U, { ...ON, now })).toMatchObject({ ok: true, used: i });
    expect(await checkChatEntitlement(admin as never, U, { ...ON, now })).toEqual({ ok: false, reason: 'daily_limit', limit: 20, resetAt: '2026-12-11T22:00:00.000Z', planId: 'free' });
    expect(admin.calls.at(-1)?.args).toMatchObject({ p_day: '2026-12-11', p_daily_limit: 20, p_budget_usd: 1, p_month_start: '2026-11-30T22:00:00.000Z' });
  });

  it('new day in Israel (00:01 IL = 22:01 UTC) resets the counter', async () => {
    const admin = fakeAdmin();
    for (let i = 0; i < 20; i++) await checkChatEntitlement(admin as never, U, { ...ON, now: AT('2026-12-11T21:00:00Z') });
    expect((await checkChatEntitlement(admin as never, U, { ...ON, now: AT('2026-12-11T21:59:00Z') })).ok).toBe(false);
    expect(await checkChatEntitlement(admin as never, U, { ...ON, now: AT('2026-12-11T22:01:00Z') })).toMatchObject({ ok: true, used: 1 });
  });

  it('spend cap: monthly AI cost at the plan budget refuses until the next Israeli month', async () => {
    const sub: Sub = { id: 's', user_id: U, tier: 'premium', plan_code: 'basic', billing_interval: 'monthly', status: 'active', provider: 'none', trial_ends_at: null, current_period_end: null, cancel_at_period_end: false };
    const admin = fakeAdmin({ subs: [sub], spend: [{ at: '2026-12-02T00:00:00.000Z', usd: 6 }, { at: '2026-12-05T00:00:00.000Z', usd: 4 }, { at: '2026-11-20T00:00:00.000Z', usd: 50 }] });
    const v = await checkChatEntitlement(admin as never, U, { ...ON, now: AT('2026-12-11T10:00:00Z') });
    expect(v).toEqual({ ok: false, reason: 'spend_cap', limit: 10, resetAt: '2026-12-31T22:00:00.000Z', planId: 'basic' });
    const under = fakeAdmin({ subs: [sub], spend: [{ at: '2026-12-02T00:00:00.000Z', usd: 9.99 }] });
    expect(await checkChatEntitlement(under as never, U, { ...ON, now: AT('2026-12-11T10:00:00Z') })).toMatchObject({ ok: true, planId: 'basic' });
    expect(under.calls.at(-1)?.args.p_daily_limit).toBeNull(); // paid plan: no daily cap
  });

  it('admin and test accounts are exempt (no counter consumed)', async () => {
    for (const role of ['admin', 'test']) {
      const admin = fakeAdmin({ role, spend: [{ at: '2026-12-02T00:00:00.000Z', usd: 999 }] });
      expect(await checkChatEntitlement(admin as never, U, { ...ON, now: AT('2026-12-11T10:00:00Z') })).toMatchObject({ ok: true, skipped: 'exempt' });
      expect(admin.calls).toEqual([]);
    }
  });

  it('infra errors fail OPEN and are logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await checkChatEntitlement(fakeAdmin({ failRpc: true }) as never, U, ON)).toEqual({ ok: true, skipped: 'error' });
    expect(await checkChatEntitlement(fakeAdmin({ failSubs: true }) as never, U, ON)).toEqual({ ok: true, skipped: 'error' });
    const throwing = { from: () => { throw new Error('boom'); } };
    expect(await checkChatEntitlement(throwing as never, U, ON)).toEqual({ ok: true, skipped: 'error' });
    expect(warn).toHaveBeenCalledWith('[billing/entitlement]', expect.objectContaining({ stage: 'check_failed_open' }));
  });

  it('shadow: counts and logs would-block, never refuses', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const admin = fakeAdmin();
    const now = AT('2026-12-11T10:00:00Z');
    for (let i = 0; i < 20; i++) await checkChatEntitlement(admin as never, U, { mode: 'shadow', appMetadata: {}, now });
    expect(await checkChatEntitlement(admin as never, U, { mode: 'shadow', appMetadata: {}, now })).toMatchObject({ ok: true, skipped: 'shadow' });
    expect(info).toHaveBeenCalledWith('[billing/entitlement]', expect.objectContaining({ stage: 'would_block', reason: 'daily_limit' }));
  });
});

describe('route helpers (402 plan_limit)', () => {
  const user = { id: U, app_metadata: {} };
  const body = (text: string) => ({ messages: [{ role: 'user', parts: [{ type: 'text', text }] }] });

  it('chat: 402 JSON with reason, limit, reset_at, upgrade_url and a Hebrew message; null while allowed; factory not called when off', async () => {
    const admin = fakeAdmin();
    const now = AT('2026-12-11T10:00:00Z');
    for (let i = 0; i < 20; i++) expect(await chatPlanLimitResponse(admin as never, user, body('שלום'), { mode: 'on', now })).toBeNull();
    const res = (await chatPlanLimitResponse(admin as never, user, body('שלום'), { mode: 'on', now }))!;
    expect(res.status).toBe(402);
    const j = await res.json();
    expect(j).toMatchObject({ error: 'plan_limit', reason: 'daily_limit', limit: 20, reset_at: '2026-12-11T22:00:00.000Z', upgrade_url: '/pricing' });
    expect(j.message).toMatch(/[֐-׿]/);
    const factory = vi.fn();
    expect(await chatPlanLimitResponse(factory as never, user, body('x'), { mode: 'off' })).toBeNull();
    expect(factory).not.toHaveBeenCalled();
  });

  it('chat: a message with crisis signals is never refused', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const admin = fakeAdmin();
    const now = AT('2026-12-11T10:00:00Z');
    for (let i = 0; i < 20; i++) await chatPlanLimitResponse(admin as never, user, body('שלום'), { mode: 'on', now });
    expect(await chatPlanLimitResponse(admin as never, user, body('אני רוצה למות'), { mode: 'on', now })).toBeNull();
    expect(await chatPlanLimitResponse(admin as never, user, body('עוד שאלה'), { mode: 'on', now })).not.toBeNull();
  });

  it('other AI routes: spend cap only, no message counted', async () => {
    const admin = fakeAdmin({ spend: [{ at: '2026-12-02T00:00:00.000Z', usd: 1 }] });
    expect(await checkAiSpendEntitlement(admin as never, U, { ...ON, now: AT('2026-12-11T10:00:00Z') })).toMatchObject({ ok: false, reason: 'spend_cap', limit: 1 });
    const res = (await aiSpendLimitResponse(admin as never, user, { mode: 'on', now: AT('2026-12-11T10:00:00Z') }))!;
    expect(res.status).toBe(402);
    expect(admin.counters.size).toBe(0);
    expect(await aiSpendLimitResponse(fakeAdmin() as never, user, { mode: 'on', now: AT('2026-12-11T10:00:00Z') })).toBeNull();
  });
});

describe('BillingLimitNotice (chat widget)', () => {
  const payload = JSON.stringify({ error: 'plan_limit', reason: 'daily_limit', limit: 20, reset_at: '2026-12-11T22:00:00.000Z', upgrade_url: '/pricing', message: '<b>ignored</b>' });

  it('parses the transport error (Error(message = response body)) and renders a Hebrew notice + upgrade link', () => {
    const err = new Error(payload);
    expect(isPlanLimitError(err)).toBe(true);
    const html = renderToStaticMarkup(createElement(BillingLimitNotice, { error: err }));
    expect(html).toContain('data-testid="billing-limit-notice"');
    expect(html).toContain('href="/pricing"');
    expect(html).toContain('נגמרו ההודעות להיום');
    expect(html).toContain('20');
    expect(html).not.toContain('ignored'); // message is rebuilt locally, never taken from the payload
    expect(html).not.toMatch(/#fff\b|#ffffff|bg-white|text-white/i);
  });

  it('renders nothing for other errors', () => {
    expect(isPlanLimitError(new Error('session_closed'))).toBe(false);
    expect(parsePlanLimit('{"error":"rate_limited"}')).toBeNull();
    expect(renderToStaticMarkup(createElement(BillingLimitNotice, { error: new Error('boom') }))).toBe('');
    expect(renderToStaticMarkup(createElement(BillingLimitNotice, { error: null }))).toBe('');
  });

  it('spend cap copy', () => {
    const html = renderToStaticMarkup(createElement(BillingLimitNotice, { error: { error: 'plan_limit', reason: 'spend_cap', limit: 10, reset_at: '2026-12-31T22:00:00.000Z' } }));
    expect(html).toContain('הגענו לתקרת השימוש החודשית');
  });
});
