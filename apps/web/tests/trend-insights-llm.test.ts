import { beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai/client', () => ({ openrouter: { chat: { completions: { create } } } }));
vi.mock('@/lib/ai/memory', () => ({ buildUserContext: vi.fn(async () => null) }));
vi.mock('@/lib/crypto/pii-fields', () => ({ decMeasurementResult: () => (r: unknown) => r, decProfileResult: () => (r: unknown) => r }));

import { buildTrendInsight } from '@/lib/ai/trend-insights-llm';

const rows = [{ measured_at: '2026-12-20', weight_kg: 79 }, { measured_at: '2026-12-01', weight_kg: 81 }];
const supabase = {
  from: (t: string) => {
    const b: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'order']) b[k] = () => b;
    b.limit = () => Promise.resolve({ data: rows });
    b.maybeSingle = () => Promise.resolve({ data: t === 'profiles' ? { goal_weight_kg: 75 } : null });
    return b;
  },
};
const reply = (o: unknown) => create.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify(o) } }] });

beforeEach(() => {
  create.mockReset();
  vi.stubEnv('OPENROUTER_API_KEY', 'test');
});

describe('trend insight', () => {
  it('gives the model 20s and no retry (the route has 30s)', async () => {
    reply({ summary: 'ירידה יציבה', checklist: ['להמשיך למדוד'], tone: 'positive' });
    const r = await buildTrendInsight({ supabase, userId: 'u' });
    expect(create.mock.calls[0][1]).toEqual({ timeout: 20_000, maxRetries: 0 });
    expect(r).toMatchObject({ used_fallback: false, insight: { summary: 'ירידה יציבה' } });
  });
  it('foreign script in any line → the ready-made text', async () => {
    reply({ summary: 'ירידה יציבה', checklist: ['ظاهر'], tone: 'positive' });
    const r = await buildTrendInsight({ supabase, userId: 'u' });
    expect(r.used_fallback).toBe(true);
    expect(JSON.stringify(r.insight)).not.toContain('ظاهر');
  });
});
