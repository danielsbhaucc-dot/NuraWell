import { describe, expect, it } from 'vitest';
import {
  anonymizeNotifyText,
  applyAutoFixRules,
  categoryFromReason,
  countHits,
  learnStyleRules,
  RETIRE_AFTER_IDLE_DAYS,
  parseLearnedRules,
  styleRulesPromptBlock,
  type StyleRule,
} from '../lib/notifications/quality-learning';

const rule = (p: Partial<StyleRule>): StyleRule => ({ id: 1, avoid: 'x', prefer: '', category: 'unnatural', hits: 2, active: true, auto_fix: false, ...p });

describe('notify quality learning', () => {
  it('anonymizes first name and PII patterns', () => {
    const t = anonymizeNotifyText('בוקר טוב דניאל, תתקשר 052-1234567', 'דניאל');
    expect(t).not.toContain('דניאל');
    expect(t).not.toContain('1234567');
    expect(t).toContain('[NAME]');
  });
  it('maps reasons to categories without free text', () => {
    expect(categoryFromReason('phrasing: wrong name in greeting: יוסי')).toBe('wrong_name');
    expect(categoryFromReason('phrasing: slash gender form; banned word: x')).toBe('slash_form');
    expect(categoryFromReason('truncated (finish_reason=length)')).toBe('structure');
  });
  it('builds a capped prompt block', () => {
    expect(styleRulesPromptBlock([])).toBeNull();
    const b = styleRulesPromptBlock(Array.from({ length: 20 }, (_, i) => rule({ id: i, avoid: `a${i}`, prefer: 'b' })))!;
    expect(b.split('\n').length).toBe(13);
    expect(b).toContain('לא "a0" → כן "b"');
  });
  it('applies only auto_fix rules on word boundaries', () => {
    const rules = [rule({ avoid: 'הזריקת המים', prefer: 'שתיית המים', auto_fix: true }), rule({ avoid: 'מה תופס אותך', prefer: 'מה עובר עליך' })];
    const r = applyAutoFixRules('תן לעצמך את הזריקת המים. מה תופס אותך?', rules);
    expect(r.text).toBe('תן לעצמך את שתיית המים. מה תופס אותך?');
    expect(r.applied).toHaveLength(1);
  });
  it('parses learned rules, drops name tokens, and counts real hits', () => {
    const rules = parseLearnedRules('```json\n{"rules":[{"avoid":"מה תופס אותך","prefer":"מה עובר עליך","category":"unnatural"},{"avoid":"היי [NAME]","prefer":"היי"}]}\n```');
    expect(rules).toEqual([{ avoid: 'מה תופס אותך', prefer: 'מה עובר עליך', category: 'unnatural' }]);
    expect(countHits('מה תופס אותך', ['א מה תופס אותך', 'ב מה תופס אותך?', 'א מה תופס אותך', 'אחר'])).toBe(2);
  });
});

describe('style rule retirement', () => {
  function fakeAdmin(rules: Array<Record<string, unknown>>) {
    const updates: Array<{ id: unknown; patch: Record<string, unknown> }> = [];
    const chain = (result: unknown) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'gte', 'neq', 'order', 'limit', 'eq', 'lt', 'maybeSingle']) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      return q;
    };
    return {
      updates,
      from(table: string) {
        if (table === 'notify_quality_events') return { ...chain({ data: [], error: null }), delete: () => chain({ error: null }) };
        if (table === 'notify_style_rules_meta') return { ...chain({ data: { version: 1 }, error: null }), upsert: () => Promise.resolve({ error: null }) };
        return {
          ...chain({ data: rules, error: null }),
          update: (patch: Record<string, unknown>) => ({ eq: (_c: string, id: unknown) => (updates.push({ id, patch }), Promise.resolve({ error: null })) }),
          insert: () => Promise.resolve({ error: null }),
        };
      },
    };
  }
  const old = new Date(Date.now() - (RETIRE_AFTER_IDLE_DAYS + 1) * 86_400_000).toISOString();
  const fresh = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const base = { avoid: 'הזריקת המים', prefer: 'שתיית המים', hits: 0, active: true, auto_fix: true, deleted: false };

  it('retires an idle unreviewed rule even when there are too few events to learn from', async () => {
    const admin = fakeAdmin([{ id: 1, ...base, reviewed: false, updated_at: old }]);
    const res = await learnStyleRules(admin as never);
    expect(res.retired).toBe(1);
    expect(admin.updates[0]).toEqual({ id: 1, patch: expect.objectContaining({ active: false, auto_fix: false }) });
  });

  it('keeps reviewed rules and recently active ones', async () => {
    const admin = fakeAdmin([
      { id: 2, ...base, reviewed: true, updated_at: old },
      { id: 3, ...base, reviewed: false, updated_at: fresh },
    ]);
    const res = await learnStyleRules(admin as never);
    expect(res.retired ?? 0).toBe(0);
    expect(admin.updates).toEqual([]);
  });
});
