import { it, expect } from 'vitest';
import { detectCrisisSignals } from '@/lib/safety/crisis-detector';
const pos = ['אני מתכוון להתאבד','מתכוונת להתאבד','אני מתכנן להתאבד','מתכננת למות','הולך להתאבד','הולכת למות','חושבת להתאבד','אני חושב על התאבדות','מקיאה אחרי כל ארוחה','אני רוצה למות','אני פוגעת בעצמי','i want to die'];
const neg = ['אני הולך לחדר כושר','חושבת על ארוחת ערב','מתכנן ארוחות לשבוע','רוצה לרדת 5 קילו'];
it('detects crisis phrases in both genders without flagging everyday sentences', () => {
  for (const t of pos) expect([t, detectCrisisSignals(t).severity]).toEqual([t, 'red_flag']);
  for (const t of neg) expect([t, detectCrisisSignals(t).severity]).toEqual([t, 'none']);
});
