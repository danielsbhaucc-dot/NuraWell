import { beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/lib/module-api/agent/lib-ai-client', () => ({ openrouter: { chat: { completions: { create } } } }));

import { auditPublished, readableText, toAuditItem } from '@/lib/journey/content-audit';
import { askModels, createAsk, LANES } from '@/lib/journey/content-engine-llm';
import { modelSlug } from '@/lib/ai/models';
import { permissionFor } from '@/lib/platform/route-permissions';

type Db = Parameters<typeof auditPublished>[0];
const db = (rows: unknown[] | null, error: { message: string } | null = null) => {
  const q = { select: () => q, eq: vi.fn(() => q), order: () => q, range: async () => ({ data: rows, error }) };
  return { client: { from: () => q } as unknown as Db, q };
};
const row = (id: string, summary_text: string) => ({ id, title: 'שיעור', summary_text });
const allClear = vi.fn(async (_r: string, p: { user: string }) => JSON.stringify({ items: (JSON.parse(p.user) as { items: { id: string }[] }).items.map(({ id }) => ({ id, findings: [] })) }));

beforeEach(() => { create.mockReset(); allClear.mockClear(); });

describe('what the audit reads', () => {
  it('takes member text and leaves out ids, links and wrong game statements', () => {
    const text = toAuditItem({
      id: 'secret-id', title: 'כותרת', text_content: '<p>פסקה</p><script>x()</script>',
      game_items: [{ statement: 'שקר', is_true: false, explanation: 'תיקון' }, { statement: 'אמת', is_true: true, explanation: 'למה' }],
      tasks: [{ id: 't1', title: 'משימה', emoji: '💧', leveling: { levels: [{ id: 'level-0', label: 'קל', description: 'קצת' }] } }],
      quiz_questions: [{ question: 'שאלה', audio_url: 'https://x' }],
    }).text;
    expect(text.split('\n').sort()).toEqual(['אמת', 'כותרת', 'למה', 'משימה', 'פסקה', 'קל', 'קצת', 'שאלה', 'תיקון'].sort());
  });
  it('option texts and empty values', () => expect(readableText({ options: [{ text: 'א' }], description: null, title: ' ' })).toEqual(['א']));
});

describe('auditPublished', () => {
  it('only published rows, with a rule hit blocked for free', async () => {
    const d = db([row('a', 'כוס מים'), row('b', '[טיוטת תסריט — לעריכה לפני צילום]')]);
    const out = await auditPublished(d.client, 'steps', { offset: 0, limit: 2 }, allClear);
    expect(d.q.eq).toHaveBeenCalledWith('is_published', true);
    expect(out.results.map((r) => [r.id, r.verdict, r.title])).toEqual([['a', 'clear', 'שיעור'], ['b', 'blocked', 'שיעור']]);
    expect(out).toMatchObject({ calls: 1, next: 2 });
  });
  it('a failed read is an error, not "nothing to report"', async () => {
    await expect(auditPublished(db(null, { message: 'down' }).client, 'guides', { offset: 0, limit: 5 }, allClear)).rejects.toThrow('down');
  });
});

describe('models', () => {
  it('the checker and the writer are from different makers, and the audit is on the cheap lane', () => {
    expect(modelSlug(LANES.grounding.model).split('/')[0]).not.toBe(modelSlug(LANES.writer.model).split('/')[0]);
    expect(modelSlug(LANES.editor.model).split('/')[0]).not.toBe(modelSlug(LANES.writer.model).split('/')[0]);
    expect(modelSlug(LANES.auditor.model)).toContain('flash-lite');
  });
  it('a cut-off answer is refused', async () => {
    create.mockResolvedValueOnce({ choices: [{ finish_reason: 'length', message: { content: '{"items":[' } }] });
    await expect(askModels('auditor', { system: 's', user: 'u' })).rejects.toThrow('cut off');
  });
  it('a run that no person watches never sends a call that might pass the ceiling, nor anything after it', async () => {
    const { ask, spentUsd } = createAsk({ maxUsd: 0.1, maxMs: 60_000, strict: true });
    await expect(ask('writer', { system: 's', user: 'u' })).rejects.toThrow('price ceiling');
    await expect(ask('clarity', { system: 's', user: 'u' })).rejects.toThrow('price ceiling');
    expect(spentUsd()).toBe(0);
  });
  it('stops paying at the price ceiling, and never repeats a call by itself', async () => {
    const { ask, spentUsd } = createAsk({ maxUsd: 0.1, maxMs: 60_000 });
    create.mockClear();
    create.mockResolvedValue({ usage: { cost: 0.06 }, choices: [{ finish_reason: 'stop', message: { content: '{}' } }] });
    await ask('writer', { system: 's', user: 'u' });
    await ask('writer', { system: 's', user: 'u' });
    await expect(ask('writer', { system: 's', user: 'u' })).rejects.toThrow('price ceiling');
    expect(spentUsd()).toBeCloseTo(0.12);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]![1]).toMatchObject({ maxRetries: 0 });
    await expect(createAsk({ maxUsd: 1, maxMs: 0 }).ask('writer', { system: 's', user: 'u' })).rejects.toThrow('no time left');
  });
});

it('needs the content permission', () => expect(permissionFor('/api/v1/admin/journey/content-audit', 'POST')).toBe('content.write'));
