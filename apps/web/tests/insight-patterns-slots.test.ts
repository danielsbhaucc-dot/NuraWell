import { describe, expect, it } from 'vitest';
import { detectPatternCandidates, isSlipMessage, type BehaviourEvent } from '../lib/ai/insights/patterns/detect';
import { formatBehaviorPatterns } from '../lib/ai/insights/get-mentor-context';

// Mondays in Dec 2026: 7, 14 (Israel time, UTC+2). 21:00 local = 19:00Z.
const ev = (iso: string, kind: BehaviourEvent['kind']): BehaviourEvent => ({ at: iso, kind });

describe('patterns: weekday × time of day', () => {
  it('finds "Monday evenings" and lets it replace the plain Monday candidate', () => {
    const events = [
      ev('2026-12-07T19:00:00Z', 'slip'),
      ev('2026-12-07T19:30:00Z', 'missed'),
      ev('2026-12-14T19:10:00Z', 'slip'),
      ev('2026-12-10T08:00:00Z', 'missed'),
    ];
    const candidates = detectPatternCandidates(events);
    const slot = candidates.find((x) => x.kind === 'hard_slot');
    expect(slot?.key).toBe('hard_slot_1_evening');
    expect(slot?.summaryHe).toContain('שני');
    expect(slot?.summaryHe).toContain('בערב');
    expect(slot?.evidenceDates).toEqual(['2026-12-07', '2026-12-14']);
    expect(candidates.some((x) => x.key === 'hard_weekday_1')).toBe(false);
  });

  it('needs two different dates: one bad Monday is not a pattern', () => {
    const candidates = detectPatternCandidates([ev('2026-12-07T19:00:00Z', 'slip'), ev('2026-12-07T20:00:00Z', 'missed')]);
    expect(candidates.some((x) => x.kind === 'hard_slot')).toBe(false);
  });
});

describe('patterns: slips reported in chat', () => {
  it('reads first-person slips, not questions about them', () => {
    expect(isSlipMessage('נפלתי שוב אתמול בערב, אכלתי את כל השוקולד')).toBe(true);
    expect(isSlipMessage('דילגתי על האימון')).toBe(true);
    expect(isSlipMessage('מה עושים אם נפלתי?')).toBe(false);
    expect(isSlipMessage('היה יום טוב')).toBe(false);
  });
});

describe('patterns: what Almog sees', () => {
  const row = {
    insight_text: 'ב-7.12 ו-14.12, ימי שני בערב, נפילה באכילה',
    metadata: {
      weekday: 1,
      daypart: 'evening',
      reasons: ['יום עבודה עד מאוחר (7.12)', 'דילג על צהריים (14.12)'],
      lead_up: 'מגיע הביתה רעב אחרי 20:00',
      tip: 'להכין ארוחת ערב מראש ביום ראשון',
      plan_title: 'הכנה לערב שני',
    },
  };
  it('on Monday morning: reasons, what happens before, and "the evening is still ahead"', () => {
    const block = formatBehaviorPatterns([row], new Date('2026-12-21T07:00:00Z')); // Monday 09:00 Israel
    expect(block).toContain('יום עבודה עד מאוחר (7.12)');
    expect(block).toContain('מגיע הביתה רעב');
    expect(block).toContain('הערב עוד לפנינו');
    expect(block).toContain('בוא נהיה חכמים');
    expect(block).not.toMatch(/\[[^\]]*\]/);
  });
  it('the day before: offer the small plan', () => {
    const block = formatBehaviorPatterns([row], new Date('2026-12-20T16:00:00Z')); // Sunday
    expect(block).toContain('מחר שני');
    expect(block).toContain('הכנה לערב שני');
  });
});
