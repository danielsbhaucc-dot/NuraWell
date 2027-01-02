import { describe, it, expect } from 'vitest';
import { applyPiiDetectors, type PiiKind } from '@/lib/ai/privacy/pii-patterns';
import { editDistance, isCallVerbTypo } from '@/lib/ai/privacy/name-lexicon';

const found = (text: string) => {
  const hits: Array<[string, PiiKind]> = [];
  applyPiiDetectors(text, (v, k) => {
    hits.push([v, k]);
    return `[[${k}]]`;
  });
  return hits;
};
const names = (text: string) => found(text).filter(([, k]) => k === 'PERSON').map(([v]) => v);

describe('names: typos, missing words, English', () => {
  it.each([
    ['קוראים לי דניאל', 'דניאל'],
    ['קואעים לי דניאל', 'דניאל'],
    ['קורים לי תמר', 'תמר'],
    ['קוראם לי אור', 'אור'],
    ['לי דניאל, נעים מאוד', 'דניאל'],
    ['היי. לי שחר', 'שחר'],
    ['שמי דניאל כהן', 'דניאל כהן'],
    ['השם שלי זה מיכל', 'מיכל'],
    ['דיברתי עם יוסי אתמול', 'יוסי'],
    ['אמרתי לדניאל שאני מגיע', 'דניאל'],
    ['אישתי רותם לא מרשה', 'רותם'],
    ['הבוס שלי עופר צעק עליי', 'עופר'],
    ['my name is daniel', 'daniel'],
    ["i'm Sarah and i want to lose weight", 'Sarah'],
    ['im dan', 'dan'],
    ['call me Mike', 'Mike'],
    ['my friend jessica said so', 'jessica'],
  ])('%s → %s', (text, name) => {
    expect(names(text)).toContain(name);
  });

  it.each([
    'ביום שני בערב אני נופל',
    'יש לי חיים עמוסים',
    'אכלתי ארוחה שלמה',
    'עשית לי טובה גדולה',
    'אני טובה בזה',
    'זה מנחם אותי',
    'הוא חנה ליד הבית',
    'אכלתי תמרים ושקדים',
    'אני אדם עקשן',
    'לי אין כוח היום',
    'תגיד לי משהו',
    'יום חמישי בבוקר',
    'קניתי משרה חדשה',
    'השרה דיברה בטלוויזיה',
    'מלאה לגמרי',
    'הלאה',
    "i'm tired and hungry",
    'this is hard',
  ])('no name in: %s', (text) => {
    expect(names(text)).toEqual([]);
  });

  it('call-verb typo check', () => {
    expect(isCallVerbTypo('קואעים')).toBe(true);
    expect(isCallVerbTypo('קוראים')).toBe(true);
    expect(isCallVerbTypo('תגיד')).toBe(false);
    expect(isCallVerbTypo('תקרא')).toBe(false);
    expect(editDistance('abc', 'abd')).toBe(1);
  });
});

describe('addresses without the word "רחוב"', () => {
  it.each([
    ['אני גר בהרצל 12 בתל אביב', 'הרצל 12'],
    ['הכתובת שלי היא ביאליק 4 דירה 3, רמת גן', 'ביאליק 4 דירה 3, רמת גן'],
    ['I live at 12 Oak Street', '12 Oak Street'],
  ])('%s', (text, part) => {
    const a = found(text).filter(([, k]) => k === 'ADDRESS').map(([v]) => v);
    expect(a.join(' ')).toContain(part);
  });

  it.each(['אני גר בתל אביב', 'אני גרה עם 2 שותפות', 'גר פה 3 שנים'])('no address in: %s', (text) => {
    expect(found(text).filter(([, k]) => k === 'ADDRESS')).toEqual([]);
  });
});

describe('outbound guard: a raw identifier left in a payload is masked, not sent', () => {
  it('maskResidual replaces a registered value anywhere in the serialized body', async () => {
    const { createPiiShield } = await import('@/lib/ai/privacy/pii-shield');
    const shield = createPiiShield({ full_name: 'נועה ברקוביץ', phone: '052-1234567' });
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'x' }], metadata: { note: 'נועה ברקוביץ 052-1234567' } });
    expect(() => shield.assertNoRawPii(body)).toThrow();
    const masked = shield.maskResidual(body);
    expect(() => shield.assertNoRawPii(masked)).not.toThrow();
    expect(masked).not.toContain('ברקוביץ');
    expect(() => JSON.parse(masked)).not.toThrow();
  });
});
