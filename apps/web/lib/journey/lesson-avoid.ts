import type { Avoid } from '@platform/content-engine';

/** Words about medicines a person takes. They appear only in "ask a doctor first", so they are not a lesson about the subject. */
const MEDICINE = /(?:נוטל|מזריק|מקבל|מטופל|מטופלים|טיפול)\S{0,3}\s+ב?אינסולין|תרופ\S{1,4}\s+(?:להורדת|לאיזון|שמורידות|נגד|ל)\s?(?:את\s+)?(?:רמ\S{1,3}\s+)?ה?סוכר(?:\s+ב?דם)?/g;
const SUGAR = /גלוקוז|גליקמי|אינסולין|סוכר\s+ב?ה?דם|(?:רמת|רמות|ערכי|מדד|עלייה|עליית|קפיצה|קפיצת|קפיצות|ירידה|ירידת|נפילה|נפילת|נפילות|איזון|מאזן|מאזנת|לאזן|מייצב|מייצבת|לייצב)\s+(?:של\s+|את\s+)?[בה]?ה?סוכר(?![\u0590-\u05FF])|סוכר\s+(?:עולה|קופץ|יורד|צונח|מתאזן|מתייצב)|glucose|glyc[ae]*mi|insulin|blood sugar/i;

const sugar = (text: string) => (SUGAR.test(text.replace(MEDICINE, ' ')) ? 'לא עוסקים בסוכר בדם. מוחקים את האמירה ולא מחליפים אותה במילים אחרות. בהפניה לרופא כותבים רק "סוכרת"' : null);

/**
 * The owner's decision (29 December 2026): lessons say nothing about blood sugar, also when a good source says it.
 * Asking people with diabetes to see a doctor first is still allowed, and so is the sugar in a cup of coffee.
 */
export const LESSON_AVOID: Avoid = {
  about: 'סוכר בדם, גלוקוז ואינסולין',
  english: 'blood sugar, glucose, insulin',
  find: sugar,
};

/**
 * The owner's second decision the same day: no "good for your heart", also from an official page. So a lesson says how to do the habit, and not why it is healthy.
 * These words are caught by code; two models look for every other wording. An illness named only to send someone to a doctor is allowed.
 */
const BENEFIT = /בריאות\s+(?:של\s+)?ה?לב(?![\u0590-\u05FF])|לב\s+(?:בריא|חזק)|(?:טוב|טובה|מחזק|מחזקת|לחזק|עוזר|עוזרת|לעזור|תורם|תורמת|לתרום|מועיל|מועילה|להועיל)\s+(?:את\s+ה|ל)לב(?![\u0590-\u05FF])|(?:טוב|טובה|תורם|תורמת|לתרום|מועיל|מועילה|להועיל|יתרונות|תועלת)\s+ל?ה?בריאות|(?:מוריד|מורידה|להוריד|מפחית|מפחיתה|להפחית|מאזן|מאזנת|לאזן)\s+(?:את\s+)?(?:ה?סיכון|ל?לחץ\s+ה?דם|ה?כולסטרול)/;
export const LESSON_TEXT_AVOID: Avoid = {
  about: 'סוכר בדם, בריאות הלב, לחץ דם, כולסטרול ותועלת לבריאות',
  english: 'blood sugar, heart health, blood pressure, cholesterol, health benefits',
  benefits: true,
  find: (text) => sugar(text) ?? (BENEFIT.test(text) ? 'לא כותבים שההרגל טוב ללב או לבריאות. מוחקים, וכותבים רק מה עושים ואיך' : null),
};
