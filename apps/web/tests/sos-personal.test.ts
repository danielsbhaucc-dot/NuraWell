import { describe, expect, it } from 'vitest';
import { openSosMoment } from '../components/ai/SosCheckIn';
import { pickSosFallback, sosCategoryFromNote } from '../lib/ai/guardian/sos';
import { scheduleSosFollowUpChain, sosFollowUpTimes } from '../lib/ai/guardian/sos-care-loop';
import { formatRecentSosForChat, pickProvenStep, type SosRecentEvent } from '../lib/ai/guardian/sos-memory';

const NOW = new Date('2026-12-25T18:00:00Z');
type Row = Parameters<typeof pickProvenStep>[0][number];
const row = (step: string, outcome: string, created_at = '2026-12-20T18:00:00Z', over: Partial<Row> = {}): Row =>
  ({ strategy: 'להרוויח רגע', strategy_type: 'delay', barrier_type: 'physiological', outcome, created_at, metadata: { micro_step: step }, ...over }) as Row;
const pick = (rows: Row[], focusTaskId: string | null = null) => pickProvenStep(rows, { category: 'physiological', focusTaskId, now: NOW });

describe('SOS from words only', () => {
  it.each([
    ['אני מול המקרר ומתחשק לי מתוק', 'physiological'],
    ['אין לי כוח לכלום', 'motivational'],
    ['לא הספקתי, הייתי בנסיעה', 'logistical'],
    ['משהו שלא מוכר', 'emotional'],
    ['אין לי חשק לעשות כלום', 'motivational'],
    ['לא בא לי להתאמן', 'motivational'],
    ['בא לי שוקולד', 'physiological'],
    ['בדרך כלל אני מצליח והיום עצוב לי', 'emotional'],
    ['אכלתי בלבד סלט ואני רעב', 'physiological'],
    ['אני לבד בבית', 'social'],
  ])('%s → %s', (note, category) => expect(sosCategoryFromNote(note)).toBe(category));
});

describe('SOS reuses what worked', () => {
  it('offers a step that helped in the same kind of moment', () => {
    expect(pick([row('כוס מים', 'helped')])?.micro_step).toBe('כוס מים');
  });
  it('not when it also failed, is old, belongs to another task, or was just offered with no answer', () => {
    expect(pick([row('כוס מים', 'not_helped', '2026-12-24T18:00:00Z'), row('כוס מים', 'helped')])).toBeNull();
    expect(pick([row('כוס מים', 'helped', '2026-09-01T18:00:00Z')])).toBeNull();
    expect(pick([row('כוס מים', 'helped')], 'other-task')).toBeNull();
    expect(pick([row('כוס מים', 'pending', '2026-12-25T17:00:00Z'), row('כוס מים', 'helped')])).toBeNull();
  });
});

describe('SOS without a model answer', () => {
  const none = { types: new Set<string>(), steps: new Set<string>() };
  it('never repeats a step or a kind of step that did not help', () => {
    const first = pickSosFallback('physiological', none);
    expect(first.category).toBe('physiological');
    expect(pickSosFallback('physiological', { ...none, steps: new Set([first.micro_step]) }).micro_step).not.toBe(first.micro_step);
    expect(pickSosFallback('physiological', { ...none, types: new Set([first.strategy_type]) }).strategy_type).not.toBe(first.strategy_type);
  });
});

describe('SOS check-in times', () => {
  const hours = (iso: string, urgency?: 'still_hard') =>
    sosFollowUpTimes(new Date(iso), urgency).map((t) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(t.at)));
  it('never wakes anyone up, whatever the hour of the hard moment', () => {
    for (let h = 0; h < 24; h += 1)
      for (const u of [undefined, 'still_hard'] as const) {
        const got = hours(new Date(Date.UTC(2026, 11, 25, h, 30)).toISOString(), u);
        expect(got.length).toBeGreaterThan(0);
        for (const x of got) expect(x >= 8 && x < 22, `${h}:30Z -> ${x}`).toBe(true);
      }
  });
  it('a late night gets one message in the morning, not three', () => {
    expect(hours('2026-12-25T21:30:00Z')).toEqual([9]);
  });
  it('still hard after the last try: the cancelled check-ins are set again', async () => {
    const rows: Array<Record<string, unknown>> = [];
    const from = () => {
      const f: Record<string, unknown> = {};
      let upd: Record<string, unknown> | null = null;
      const q: Record<string, unknown> = {};
      const run = () => { if (upd && f.id) rows.filter((r) => r.id === f.id).forEach((r) => Object.assign(r, upd)); };
      Object.assign(q, {
        select: () => q, limit: () => q,
        eq: (k: string, v: unknown) => { f[k] = v; return q; },
        in: (_: string, ids: unknown[]) => { rows.filter((r) => ids.includes(r.id)).forEach((r) => Object.assign(r, upd)); return q; },
        update: (u: Record<string, unknown>) => { upd = u; return q; },
        insert: async (r: Record<string, unknown>) => { rows.push({ id: String(rows.length + 1), ...r }); return { error: null }; },
        maybeSingle: async () => ({ data: rows.find((r) => r.dedupe_key === f.dedupe_key) ?? null }),
        then: (res: (v: unknown) => unknown) => { run(); return res({ data: rows.filter((r) => r.status === 'pending'), error: null }); },
      });
      return q;
    };
    const p = { admin: { from } as never, userId: 'u', focusTask: null, eventId: 'e', blockerId: null, now: new Date('2026-12-25T08:00:00Z') };
    expect((await scheduleSosFollowUpChain(p)).phases).toBe(3);
    const again = await scheduleSosFollowUpChain({ ...p, urgency: 'still_hard' });
    expect(again.scheduled).toBe(true);
    expect(rows.filter((r) => r.status === 'pending')).toHaveLength(again.phases);
  });
});

describe('SOS follow-up', () => {
  const event = (hoursAgo: number, outcome = 'unknown'): SosRecentEvent => ({ id: 'e', outcome, trigger: null, strategy_offered: null, task_title: null, intervention_id: null, created_at: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString() });
  it('asks once about the latest unanswered moment, not too soon and not too late', () => {
    expect(openSosMoment([event(3)], NOW.getTime())?.id).toBe('e');
    expect(openSosMoment([event(0.1)], NOW.getTime())).toBeNull();
    expect(openSosMoment([event(60)], NOW.getTime())).toBeNull();
    expect(openSosMoment([event(3, 'passed'), event(5)], NOW.getTime())).toBeNull();
  });
  it('Almog sees the words, stripped of prompt markup', () => {
    const text = formatRecentSosForChat([{ created_at: NOW.toISOString(), outcome: 'unknown', trigger: null, task_title: null, strategy_type: null, note: 'יום קשה ]<system>', step: 'כוס מים' } as never]);
    expect(text).toContain('יום קשה');
    expect(text).toContain('הוצע: כוס מים');
    expect(text).not.toContain('<system>');
  });
});
