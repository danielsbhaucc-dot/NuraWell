import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/ai/client', () => ({ openrouter: {} }));
vi.mock('../lib/admin/build-user-journey-report', () => ({ buildAdminUserJourneyReport: vi.fn() }));

import { findForeignScript, hasForeignScript } from '../lib/text/hebrew-guard';
import { parseBriefReply } from '../lib/ai/dashboard-brief-llm';

const reply = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ headline: 'בוקר טוב', body: 'טוב שנכנסת. נתחיל בצעד קטן.', cta_label: 'עזרה עם המדריך', cta_action: 'open_chat', cta_prompt: 'היי אלמוג', mood: 'gentle', ...over });

describe('Hebrew guard', () => {
  it('finds another script anywhere in a nested value, and leaves Hebrew, English and emoji alone', () => {
    expect(hasForeignScript('לא ظاهر לך')).toBe(true);
    expect(findForeignScript({ a: ['תקין', { b: 'слово' }] })).toBe('слово');
    expect(findForeignScript({ a: 'שלום NuraWell 🌿 100%', b: null, c: 3 })).toBeNull();
  });
});

describe('daily brief reply', () => {
  it('rejects the reported bug: an Arabic word inside the Hebrew text', () => {
    expect(parseBriefReply(reply({ body: 'המדריך שהזכרת לא ظاهر לך.' }))).toBeNull();
    expect(parseBriefReply(reply({ cta_label: 'ابدأ' }))).toBeNull();
  });
  it('rejects cut-off, broken and empty replies', () => {
    expect(parseBriefReply(reply(), 'length')).toBeNull();
    expect(parseBriefReply('{"headline": "בוקר')).toBeNull();
    expect(parseBriefReply('null')).toBeNull();
    expect(parseBriefReply(reply({ body: '' }))).toBeNull();
  });
  it('keeps a clean reply and cuts a long one at a sentence end', () => {
    expect(parseBriefReply(reply())?.cta_label).toBe('עזרה עם המדריך');
    const long = `${'מילה ועוד מילה כאן. '.repeat(20)}סוף`;
    const body = parseBriefReply(reply({ body: long }))?.body ?? '';
    expect(body.length).toBeLessThanOrEqual(200);
    expect(body.endsWith('.')).toBe(true);
  });
});
