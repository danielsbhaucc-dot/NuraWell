/**
 * המשפט של אלמוג בראש הבית. צד לקוח, מיידי, בלי AI: נקבע לפי מה שקרה היום בפועל
 * (כמה בוצע, כמה נשאר, רצף, שעה). עובדה אחת ומשפט אחד, בלי מחמאות מוכנות.
 */

import { partOfDayInIsrael, type PartOfDay } from './momentum-psychology';

export type GreetingTaskState = 'loading' | 'fresh' | 'pending' | 'done';

export type AlmogGreeting = { text: string; chatPrefill: string; chatLabel: string };

const FRESH: Record<PartOfDay, string> = {
  morning: 'בוקר חדש. מה הדבר האחד שיעשה לך טוב היום?',
  noon: 'אמצע היום. איך הולך עד עכשיו?',
  evening: 'איך היה היום? משפט אחד מספיק לי.',
  night: 'שעה מאוחרת. מה עוד מסתובב בראש?',
};

const NOT_STARTED: Record<PartOfDay, string> = {
  morning: 'כל היום לפניך. מתחילים מאחת, והשאר אחר כך.',
  noon: 'יש עוד חצי יום. אחת קטנה עכשיו כבר משנה אותו.',
  evening: 'עוד אפשר לסגור אחת לפני שהיום נגמר.',
  night: 'כבר מאוחר. מה שלא קרה היום יחכה למחר.',
};

/** טקסט פתיחה לצ'אט כשמדווחים על משימה ספציפית. */
export function buildTaskDoneChatPrefill(title: string, slotLabel?: string | null): string {
  const t = title.trim();
  if (!t) return 'סיימתי משימה';
  if (slotLabel && slotLabel !== 'once') {
    return `סיימתי את «${t}» (${slotLabel})`;
  }
  return `סיימתי את «${t}»`;
}

export function buildAlmogGreeting(p: {
  taskState: GreetingTaskState;
  pendingCount?: number;
  doneCount?: number;
  /** הרצף הארוך ביותר בתוכנית */
  topStreak?: number;
  now?: Date;
}): AlmogGreeting {
  const { taskState, pendingCount = 0, doneCount = 0, topStreak = 0 } = p;
  const part = partOfDayInIsrael(p.now ?? new Date());
  const streak = topStreak >= 3;
  const done = doneCount === 1 ? 'אחת כבר מאחוריך' : `${doneCount} כבר מאחוריך`;

  if (taskState === 'loading') return { text: '', chatPrefill: '', chatLabel: '' };
  if (taskState === 'done') {
    return {
      text: streak ? `הכול סגור להיום, וזה כבר ${topStreak} ימים ברצף.` : 'הכול סגור להיום. מפה אפשר רק לנוח.',
      chatPrefill: 'סגרתי את כל המשימות להיום',
      chatLabel: 'לספר לאלמוג איך היה',
    };
  }
  if (taskState === 'pending') {
    const text =
      doneCount > 0
        ? pendingCount === 1 ? `${done}. נשארה רק עוד אחת.` : `${done}. עוד ${pendingCount}, בקצב שלך.`
        : streak && part !== 'night' ? `כבר ${topStreak} ימים ברצף. היום ממשיכים אותו.` : NOT_STARTED[part];
    return { text, chatPrefill: 'רוצה לעדכן אותך איך הולך לי היום: ', chatLabel: 'לעדכן את אלמוג' };
  }
  return { text: FRESH[part], chatPrefill: '', chatLabel: 'לענות לאלמוג' };
}
