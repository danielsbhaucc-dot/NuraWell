import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/ai/client', () => ({
  AI_MODELS: { background_groq: 'openai/gpt-oss-20b', background_groq_strong: 'openai/gpt-oss-120b', empathy: 'openai/gpt-5-mini' },
  deepseek: {}, groq: {}, openrouter: {},
}));
vi.mock('@/lib/api/rate-limit', () => ({ consumeRateLimit: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/lib/ceo/actions', async (orig) => ({ ...(await orig<typeof import('@/lib/ceo/actions')>()), decideAction: vi.fn() }));

import { complete } from '@/lib/ceo/llm';
import { runCeoTurn, TURN_TIMEOUT_TEXT } from '@/lib/ceo/agent';
import { buildDigest, digestTextProblem, numbersOnly, sendDigest } from '@/lib/ceo/digest';
import { handleTelegramUpdate, TURN_FAILED_TEXT } from '@/lib/ceo/webhook';
import { DEFAULT_GIDEON_SETTINGS, GideonSettingsInput, readGideonSettings } from '@/lib/ceo/settings';
import { PrefInput } from '@/lib/ceo/prefs';
import { issuesHe } from '@/lib/ceo/zod-he';
import { defaultPrefLabel, flushResultText, prefFormProblem } from '@/lib/ceo/pref-form';
import { flushOutbox } from '@/lib/ceo/outbound';
import { decideAction } from '@/lib/ceo/actions';
import { decideFromOps } from '@/lib/ceo/ops-decide';

type Res = { data: unknown; error: { message: string } | null };
/** Chainable Supabase stand-in: every query on a table resolves to `tables[name]` (or empty). */
function db(tables: Record<string, Res> = {}, rpc: Record<string, Res> = {}) {
  const log: { table: string; op: string; payload: unknown }[] = [];
  const from = (table: string) => {
    const res = tables[table] ?? { data: [], error: null };
    const one = { ...res, data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data };
    const b: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'neq', 'in', 'is', 'gt', 'gte', 'lt', 'order', 'limit']) b[k] = () => b;
    for (const op of ['insert', 'update', 'upsert', 'delete']) b[op] = (payload: unknown) => (log.push({ table, op, payload }), b);
    b.single = b.maybeSingle = async () => one;
    b.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(res).then(ok, no);
    return b;
  };
  return { db: { from, rpc: (n: string) => Promise.resolve(rpc[n] ?? { data: null, error: null }) } as unknown as SupabaseClient, log };
}
const METRICS = { ceo_metrics: { data: { users_new: 3, active: 12, errors: 2 }, error: null } };
const answer = (content: string, finish_reason?: string) => vi.fn(async () => ({ message: { role: 'assistant', content }, finish_reason }));
const channel = () => ({ name: 'telegram', send: vi.fn(async (..._a: unknown[]) => {}), ack: vi.fn(async () => {}) });

beforeEach(() => {
  process.env.CEO_TELEGRAM_ALLOWED_CHAT_IDS = '42';
  delete process.env.DEEPSEEK_API_KEY;
});

describe('model calls', () => {
  const messages = [{ role: 'user' as const, content: 'x' }];
  it('caps every call, retry included, and returns finish_reason', async () => {
    const create = vi.fn(async (..._a: unknown[]) => ({ choices: [{ message: { role: 'assistant', content: 'a' }, finish_reason: 'length' }] }));
    const r = await complete({ messages, timeoutMs: 1234, clients: { openrouter: { chat: { completions: { create } } } as never } });
    const opts = create.mock.calls[0][1] as { timeout: number; signal: AbortSignal };
    expect(opts.timeout).toBeLessThanOrEqual(1234);
    expect(opts.signal).toBeInstanceOf(AbortSignal);
    expect(r.finish_reason).toBe('length');
  });
  it('an answer without choices is a clear error', async () => {
    const create = vi.fn(async () => ({ choices: [] }));
    await expect(complete({ messages, clients: { openrouter: { chat: { completions: { create } } } as never } })).rejects.toThrow('no message');
  });
});

describe('Gideon turn', () => {
  it('model failure: Daniel still gets an answer, and the error is still reported by the route', async () => {
    const ch = channel();
    const runTurn = vi.fn(async () => { throw new Error('timeout'); });
    await expect(handleTelegramUpdate(db().db, ch as never, { message: { from: { id: 42 }, chat: { id: 42, type: 'private' }, text: 'מה המצב?' } }, { runTurn })).rejects.toThrow('timeout');
    expect(ch.send).toHaveBeenCalledWith('42', TURN_FAILED_TEXT, undefined, { kind: 'reply' });
  });
  it('stops at the total deadline instead of starting another round', async () => {
    const llm = answer('x');
    const r = await runCeoTurn(db().db, 'telegram:42', 'מה המצב?', { complete: llm as never, budgetMs: 1000 });
    expect(llm).not.toHaveBeenCalled();
    expect(r.text).toBe(TURN_TIMEOUT_TEXT);
  });
  it('each round gets a time limit', async () => {
    const llm = answer('הכול רגיל');
    await runCeoTurn(db().db, 'telegram:42', 'מה המצב?', { complete: llm as never });
    expect((llm.mock.calls[0] as unknown as [{ timeoutMs: number }])[0].timeoutMs).toBeGreaterThan(0);
  });
});

describe('digest', () => {
  it('spots unusable text', () => {
    expect(digestTextProblem('', 'stop')).toBe('empty');
    expect(digestTextProblem('חצי משפ', 'length')).toBe('cut_off');
    expect(digestTextProblem('זה ظاهر כאן', 'stop')).toBe('foreign_script');
    expect(digestTextProblem('יום שקט')).toBeNull();
  });
  it('falls back to the SQL numbers', async () => {
    for (const llm of [answer(''), answer('חצי', 'length'), answer('יום привет'), vi.fn(async () => { throw new Error('down'); })]) {
      const text = await buildDigest(db({}, METRICS).db, 'daily', { complete: llm as never });
      expect(text).toContain('משתמשים פעילים: 12');
      expect(text).not.toMatch(/привет|חצי/);
    }
    expect(numbersOnly(null)).toContain('לא הוכן');
  });
  it('a failed digest does not swallow the cost alert', async () => {
    const ch = channel();
    const d = db({}, {
      ceo_metrics: { data: null, error: { message: 'boom' } },
      cost_anomalies: { data: [{ component: 'chat', culprit: 'x', yesterday_usd: 3, baseline_usd: 1, ratio: 3 }], error: null },
    });
    const r = await sendDigest(d.db, ch as never, 'daily', { complete: answer('x') as never, extract: async () => null });
    const texts = ch.send.mock.calls.map((c) => String(c[1]));
    expect(texts.some((t) => t.includes('לא הוכן הפעם בגלל תקלה'))).toBe(true);
    expect(texts.some((t) => t.includes('חריגת עלות'))).toBe(true);
    expect(r).toMatchObject({ failed: ['digest'] });
  });
});

describe('settings', () => {
  const down = db({ gideon_settings: { data: null, error: { message: 'connection reset' } } }).db;
  it('a failed read never reaches the settings screen as defaults', async () => {
    await expect(readGideonSettings(down, { strict: true })).rejects.toThrow('connection reset');
    expect(await readGideonSettings(down)).toEqual(DEFAULT_GIDEON_SETTINGS); // cron keeps working
  });
  it('validation errors are Hebrew', () => {
    const r = GideonSettingsInput.safeParse({ ...DEFAULT_GIDEON_SETTINGS, digest_hour: 99 });
    expect(issuesHe(r.error!, { digest_hour: 'שעת העדכון' })).toBe('שעת העדכון: ערך לא תקין');
    const p = PrefInput.safeParse({ kind: 'note', label: '', note: 'x' });
    expect(issuesHe(p.error!)).toBe('התיאור קצר מדי (לפחות 2 תווים)');
  });
});

describe('preferences form', () => {
  const f = { from: '22:00', to: '07:00', until: '2026-12-30T08:00', note: 'א'.repeat(300), topics: ['cost'] };
  it('builds a valid description for every kind', () => {
    for (const kind of ['quiet_hours', 'quiet_until', 'mute_topic', 'note'] as const) {
      const label = defaultPrefLabel(kind, f, { cost: 'התראות עלות' });
      expect(PrefInput.shape.label.safeParse(label).success).toBe(true);
    }
    expect(defaultPrefLabel('mute_topic', f, { cost: 'התראות עלות' })).toBe('לא לשלוח: התראות עלות');
  });
  it('names what is missing', () => {
    expect(prefFormProblem('mute_topic', { ...f, topics: [] })).toMatch(/סוג הודעה/);
    expect(prefFormProblem('quiet_until', { ...f, until: '' })).toMatch(/תאריך/);
    expect(prefFormProblem('quiet_hours', f)).toBeNull();
  });
});

describe('"send now"', () => {
  const row = { id: 1, chat_id: '42', kind: 'digest', topic: null, text: 'x', buttons: null, created_at: '2026-12-29T10:00:00Z' };
  it('counts messages that went back to the queue', async () => {
    // the fake returns the row for both claims (fresh + stale)
    const r = await flushOutbox(db({ gideon_outbox: { data: [row], error: null } }).db, async () => { throw new Error('tg down'); }, { force: true });
    expect(r.sent).toBe(0);
    expect(r.failed).toBe(r.messages);
    expect(flushResultText(r)).toMatchObject({ ok: false });
  });
  it('says so when the queue can not be read', async () => {
    const r = await flushOutbox(db({ gideon_outbox: { data: null, error: { message: 'x' } } }).db, async () => {}, { force: true });
    expect(flushResultText(r).ok).toBe(false);
  });
  it('success and partial', () => {
    expect(flushResultText({ sent: 1, messages: 2 })).toEqual({ ok: true, text: '2 הודעות נשלחו לטלגרם.' });
    expect(flushResultText({ sent: 1, messages: 3, failed: 1 })).toMatchObject({ ok: false, text: expect.stringContaining('2 מתוך 3') });
    expect(flushResultText({ sent: 0, messages: 0 }).text).toMatch(/אין הודעות/);
  });
});

describe('approval from the ops page', () => {
  const decide = vi.mocked(decideAction);
  const URL_ONCE = 'https://app.example/demo/one-time-token';
  it('returns the one-time text to the screen and writes it nowhere', async () => {
    decide.mockResolvedValueOnce({ ok: true, text: `✅ בוצע: קישור\n${URL_ONCE}`, celebrate: true });
    const d = db();
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const r = await decideFromOps(d.db, 'a1', true, { chat: '42', sendButton: vi.fn() });
    expect(r).toEqual({ tone: 'success', text: `✅ בוצע: קישור\n${URL_ONCE}` });
    expect(JSON.stringify([d.log, spies.map((s) => s.mock.calls)])).not.toContain('one-time-token');
    spies.forEach((s) => s.mockRestore());
  });
  it('Face ID: says it went to Telegram, or that it did not', async () => {
    const step = { ok: false, text: '🔐 פעולה רגישה. אשר עם Face ID:', stepupUrl: 'https://x/gideon/app?t=secret' };
    const sendButton = vi.fn(async () => {});
    decide.mockResolvedValue(step);
    expect(await decideFromOps(db().db, 'a1', true, { chat: '42', sendButton })).toMatchObject({ tone: 'info', text: expect.stringContaining('נשלח לטלגרם') });
    expect(sendButton).toHaveBeenCalledWith('42', expect.any(String), step.stepupUrl);
    const failed = await decideFromOps(db().db, 'a1', true, { chat: '42', sendButton: async () => { throw new Error('tg'); } });
    expect(failed.tone).toBe('danger');
    expect(failed.text).not.toContain('secret');
    expect(await decideFromOps(db().db, 'a1', true, { chat: undefined, sendButton })).toMatchObject({ tone: 'danger' });
    decide.mockReset();
  });
  it('a refused action is shown as an error', async () => {
    decide.mockResolvedValueOnce({ ok: false, text: 'הפעולה כבר טופלה או שפג תוקפה.' });
    expect(await decideFromOps(db().db, 'a1', true, { chat: '42', sendButton: vi.fn() })).toEqual({ tone: 'danger', text: 'הפעולה כבר טופלה או שפג תוקפה.' });
  });
});
