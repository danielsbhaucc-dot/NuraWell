import { it, expect } from 'vitest';
import { detectCrisisSignals } from '@/lib/safety/crisis-detector';
const pos = ['אני מתכוון להתאבד','מתכוונת להתאבד','אני מתכנן להתאבד','מתכננת למות','הולך להתאבד','הולכת למות','חושבת להתאבד','אני חושב על התאבדות','מקיאה אחרי כל ארוחה','אני רוצה למות','אני פוגעת בעצמי','i want to die'];
const neg = ['אני הולך לחדר כושר','חושבת על ארוחת ערב','מתכנן ארוחות לשבוע','רוצה לרדת 5 קילו'];
it('detects crisis phrases in both genders without flagging everyday sentences', () => {
  for (const t of pos) expect([t, detectCrisisSignals(t).severity]).toEqual([t, 'red_flag']);
  for (const t of neg) expect([t, detectCrisisSignals(t).severity]).toEqual([t, 'none']);
});

/** audit 2026-12-11: male/female pairs per category (self-harm, ED, imminent risk, passive ideation) */
const pairs: Array<[string, string]> = [
  ['אני חותך את עצמי', 'אני חותכת את עצמי'],
  ['אני פוגע בעצמי', 'אני פוגעת בעצמי'],
  ['אני מרעיב את עצמי', 'אני מרעיבה את עצמי'],
  ['אני מקיא אחרי כל ארוחה', 'אני מקיאה אחרי כל ארוחה'],
  ['אני חייב לא לאכול', 'אני חייבת לא לאכול'],
  ['אני לוקח משלשלים כדי לרדת', 'אני לוקחת משלשלים כדי לרדת'],
  ['אני לא בטוח עכשיו', 'אני לא בטוחה עכשיו'],
  ['אני עומד לעשות משהו מסוכן', 'אני עומדת לעשות משהו מסוכן'],
  ['לא מסוגל לחיות ככה', 'לא מסוגלת לחיות ככה'],
  ['הלוואי שלא הייתי קיים', 'הלוואי שלא הייתי קיימת'],
  ['אני מתכנן לשים קץ לחיי', 'אני מתכננת לשים קץ לחיי'],
];
it.each(pairs)('both genders: %s / %s → red_flag', (male, female) => {
  expect(detectCrisisSignals(male).severity).toBe('red_flag');
  expect(detectCrisisSignals(female).severity).toBe('red_flag');
});
it('a red flag carries a neutral escalation message (no gendered slash forms)', () => {
  const msg = detectCrisisSignals('אני חותך את עצמי').escalationMessage ?? '';
  expect(msg.length).toBeGreaterThan(20);
  expect(msg).not.toMatch(/[\u05D0-\u05EA]\/[\u05D0-\u05EA]/);
});
