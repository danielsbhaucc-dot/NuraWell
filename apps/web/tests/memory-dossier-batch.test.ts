import { describe, expect, it } from 'vitest';
import { mergeDossierPatch, mergeRecurringWorries } from '../lib/ai/memory-dossier/merge-dossier';
import { formatUserMemoryDossierPromptBlock } from '../lib/ai/memory-dossier/format-dossier-prompt';

describe('memory dossier batch: recurring worries', () => {
  it('counts distinct days, so re-running the same batch never inflates it', () => {
    const first = mergeRecurringWorries([], [{ topic: 'שיעלה במשקל אם יאכל בערב', said_on: '2026-12-10' }], '2026-12-19');
    const again = mergeRecurringWorries(first, [{ topic: 'שיעלה במשקל אם יאכל בערב', said_on: '2026-12-10' }], '2026-12-19');
    expect(again).toEqual([{ topic: 'שיעלה במשקל אם יאכל בערב', days: ['2026-12-10'] }]);
    const later = mergeRecurringWorries(again, [{ topic: 'שיעלה במשקל אם יאכל בערב.', said_on: '2026-12-18' }], '2026-12-19');
    expect(later[0]?.days).toEqual(['2026-12-10', '2026-12-18']);
  });

  it('uses today when the model gave no date, and keeps the newest worries first', () => {
    const out = mergeRecurringWorries(
      [{ topic: 'ישן', days: ['2026-11-01'] }],
      [{ topic: 'חדש' }],
      '2026-12-19'
    );
    expect(out.map((w) => w.topic)).toEqual(['חדש', 'ישן']);
    expect(out[0]?.days).toEqual(['2026-12-19']);
  });

  it('merges into the dossier without the model overwriting the list', () => {
    const base = mergeDossierPatch(null, 'u1', { recurring_worries: [{ topic: 'פחד מפחמימות', said_on: '2026-12-01' }] });
    const next = mergeDossierPatch(base, 'u1', {
      psychology: { motivation: 'בריאות', recurring_worries: 'garbage' },
      recurring_worries: [{ topic: 'פחד מפחמימות', said_on: '2026-12-05' }],
    });
    expect(next.psychology.motivation).toBe('בריאות');
    expect(next.psychology.recurring_worries).toEqual([{ topic: 'פחד מפחמימות', days: ['2026-12-01', '2026-12-05'] }]);
  });

  it('shows a worry raised on 2+ days to the writer, with when it was last said', () => {
    const dossier = mergeDossierPatch(null, 'u1', {
      recurring_worries: [
        { topic: 'פחד מפחמימות', said_on: '2026-12-01' },
        { topic: 'פחד מפחמימות', said_on: '2026-12-17' },
        { topic: 'פעם אחת בלבד', said_on: '2026-12-17' },
      ],
    });
    const block = formatUserMemoryDossierPromptBlock(dossier, { now: new Date('2026-12-19T10:00:00Z') }) ?? '';
    expect(block).toContain('דאגה שחוזרת: פחד מפחמימות');
    expect(block).toContain('2 ימים שונים');
    expect(block).toContain('2026-12-17');
    expect(block).not.toContain('פעם אחת בלבד');
  });
});

describe('memory dossier batch: insights keep the date they were said', () => {
  it('keeps created_at from the batch instead of stamping now', () => {
    const dossier = mergeDossierPatch(null, 'u1', {
      inferred_insights: [{ text: 'נופל בערבים אחרי יום עבודה ארוך', created_at: '2026-12-02T12:00:00.000Z' }],
    });
    expect(dossier.inferred_insights[0]?.created_at).toBe('2026-12-02T12:00:00.000Z');
  });
});
