import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ send: vi.fn(), chats: ['1'] as string[], token: 't' as string | null }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/ceo/telegram', () => ({ createTelegramChannel: () => ({ send: h.send }), resolveBotToken: async () => h.token }));
vi.mock('@/lib/ceo/settings', () => ({ readGideonSettings: async () => ({}), digestRecipients: () => h.chats }));

import { modelUpdatesMessage, notifyModelUpdates } from '@/lib/ceo/dev-forward-notify';
import { PrefInput } from '@/lib/ceo/prefs';
import { report } from '../../../scripts/model-updates.mjs';

const row = (key: string, from: string, to: string, fromPrice: number[], toPrice: number[]) => ({ key, from, to, fromPrice: fromPrice.map((x) => x / 1e6), toPrice: toPrice.map((x) => x / 1e6) });
const NOTHING = { updates: [], pricier: [], manual: [], retiring: [] };
const FULL = {
  updates: [row('chat', 'openai/gpt-5.6-terra', 'openai/gpt-6.1-terra', [2, 12], [1, 5]), row('spar', 'x-ai/grok-4.5', 'x-ai/grok-4.7', [2, 6], [2, 6])],
  pricier: [row('a', 'x/y-1', 'x/y-2', [1, 1], [3, 3]), row('b', 'x/y-1', 'x/y-2', [1, 1], [3, 3])],
  manual: [row('claude', 'anthropic/claude-sonnet-5', 'anthropic/claude-sonnet-5.5', [2, 10], [2, 10])],
  retiring: [{ key: 'old', slug: 'openai/gpt-5', date: '2027-02-09' }],
};
const body = (r: unknown = FULL) => report(r as never);
const ISSUE_URL = 'https://github.com/o/r/issues/9';
const issue = (o: Record<string, unknown> = {}) => ({ title: 'עדכון מודלי AI', body: body(), html_url: ISSUE_URL, user: { login: 'github-actions[bot]' }, ...o });
const github = (list: unknown[], status = 200) => vi.fn(async () => new Response(JSON.stringify(list), { status })) as unknown as typeof fetch;

type Row = { id: number; event: string; tool: string };
function fakeDb(rows: Row[] = [], failRead = false) {
  const from = () => {
    const eq: [keyof Row, unknown][] = [];
    let patch: Partial<Row> | null = null;
    let added: Row | null = null;
    const run = () => {
      if (failRead) return { data: null, error: { message: 'down' } };
      const hit = rows.filter((r) => eq.every(([k, v]) => r[k] === v));
      if (patch) hit.forEach((r) => Object.assign(r, patch));
      return { data: hit.slice(0, 1), error: null };
    };
    const c = {
      select: () => c, order: () => c, limit: () => c,
      eq: (k: keyof Row, v: unknown) => { eq.push([k, v]); return c; },
      update: (p: Partial<Row>) => { patch = p; return c; },
      insert: (p: Omit<Row, 'id'>) => { added = { id: rows.length + 1, ...p }; rows.push(added); return c; },
      single: async () => ({ data: added, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
    };
    return c;
  };
  return { rows, client: { from } as never };
}
const MORNING = new Date('2027-01-03T06:30:00Z'); // Sunday 08:30 in Israel

describe('weekly model report → Telegram text', () => {
  it('reads the real report: every section, one line per change, both links', () => {
    const m = modelUpdatesMessage(body(), ISSUE_URL)!;
    expect(m.text).toContain('- `openai/gpt-6.1-terra` במקום `openai/gpt-5.6-terra`. מחיר: $1.00 / $5.00, היום $2.00 / $12.00');
    expect(m.text).toContain('`x-ai/grok-4.7` במקום `x-ai/grok-4.5`. מחיר: $2.00 / $6.00 (ללא שינוי)');
    expect(m.text.match(/x\/y-2/g)).toHaveLength(1);
    expect(m.text.indexOf('claude-sonnet-5.5')).toBeGreaterThan(m.text.indexOf('דורשות קודם התאמה בקוד'));
    expect(m.text).toContain('- `openai/gpt-5`: עד 9.2.2027');
    expect(m.buttons.flat().map((b) => b.url)).toEqual([expect.stringContaining('/compare/main...auto/model-updates'), ISSUE_URL]);
  });
  it('offers no update link when nothing is ready, and says nothing when there is no news', () => {
    expect(modelUpdatesMessage(body({ ...NOTHING, manual: FULL.manual }), ISSUE_URL)!.buttons).toHaveLength(1);
    expect(modelUpdatesMessage(body(NOTHING), ISSUE_URL)).toBeNull();
    expect(modelUpdatesMessage('## באותו מחיר\n\nלחצו כאן https://evil.example', ISSUE_URL)).toBeNull();
  });
});

describe('notifyModelUpdates', () => {
  beforeEach(() => {
    h.send.mockReset().mockResolvedValue(undefined);
    h.chats = ['1'];
    h.token = 't';
  });

  it('sends a report once, as a mutable topic that respects quiet time', async () => {
    const db = fakeDb();
    expect(await notifyModelUpdates(db.client, MORNING, { fetch: github([issue()]) })).toBe(1);
    expect(h.send).toHaveBeenCalledWith('1', expect.stringContaining('gpt-6.1-terra'), expect.any(Array), { kind: 'report', topic: 'model_updates' });
    expect(await notifyModelUpdates(db.client, MORNING, { fetch: github([issue()]) })).toBe(0);
    expect(h.send).toHaveBeenCalledTimes(1);
  });
  it('sends again when the report changed', async () => {
    const db = fakeDb();
    await notifyModelUpdates(db.client, MORNING, { fetch: github([issue()]) });
    expect(await notifyModelUpdates(db.client, MORNING, { fetch: github([issue({ body: body({ ...NOTHING, updates: FULL.updates }) })]) })).toBe(1);
  });
  it('tries again next hour when Telegram failed', async () => {
    const db = fakeDb();
    h.send.mockRejectedValueOnce(new Error('telegram down'));
    expect(await notifyModelUpdates(db.client, MORNING, { fetch: github([issue()]) })).toBe(0);
    expect(await notifyModelUpdates(db.client, MORNING, { fetch: github([issue()]) })).toBe(1);
  });
  it('trusts only the issue our own workflow wrote', async () => {
    const others = [issue({ user: { login: 'someone' } }), issue({ title: 'אחר' }), issue({ pull_request: {} }), issue({ user: null })];
    expect(await notifyModelUpdates(fakeDb().client, MORNING, { fetch: github(others) })).toBe(0);
    expect(h.send).not.toHaveBeenCalled();
  });
  it('stays quiet at night, without Telegram, when GitHub fails, or when it cannot record the message', async () => {
    const gh = github([issue()]);
    expect(await notifyModelUpdates(fakeDb().client, new Date('2027-01-03T20:00:00Z'), { fetch: gh })).toBe(0);
    h.token = null;
    expect(await notifyModelUpdates(fakeDb().client, MORNING, { fetch: gh })).toBe(0);
    expect(gh).not.toHaveBeenCalled();
    h.token = 't';
    expect(await notifyModelUpdates(fakeDb().client, MORNING, { fetch: github([], 403) })).toBe(0);
    expect(await notifyModelUpdates(fakeDb([], true).client, MORNING, { fetch: gh })).toBe(0);
    expect(h.send).not.toHaveBeenCalled();
  });
  it('can be muted like the other automatic messages', () => {
    expect(PrefInput.safeParse({ kind: 'mute_topic', label: 'בלי מודלים', topics: ['model_updates'] }).success).toBe(true);
  });
});
