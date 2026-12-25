import { normalizeHebrewDashes } from '../../text/hebrew-dashes';
import { sanitizeWriterOutput } from '../sanitize-writer-output';
import {
  FRICTION_META,
  normalizeFrictionCategory,
  normalizeStrategyType,
  type FrictionCategory,
  type StrategyType,
} from '@/lib/module-api/reminders/lib-ai-almog-commitments-friction';
import type { GeneratedPivotResult } from '@/lib/module-api/reminders/lib-ai-almog-commitments-intervention-engine';

/** 2s cut off most real answers and everyone got the same template; the dialog shows a breathing pause meanwhile */
export const SOS_LLM_TIMEOUT_MS = 4500;
export const SOS_DAILY_SOFT_LIMIT = 6;
export const SOS_TIMEZONE = 'Asia/Jerusalem';

export type SosTrigger = FrictionCategory;

export type SosIntervention = {
  message: string;
  label: string;
  micro_step: string;
  strategy_type: StrategyType;
  category: FrictionCategory;
  used_fallback: boolean;
};

const FALLBACKS: Record<FrictionCategory, SosIntervention> = {
  emotional: {
    category: 'emotional',
    used_fallback: true,
    strategy_type: 'emotional_regulation',
    label: 'דקת נשימה',
    message: 'יופי שלחצת. זה רגע קשה, לא כישלון. אני פה איתך.',
    micro_step: 'בוא ניקח 3 נשימות איטיות, ואז נתרחק מהמקום לדקה אחת בלבד. בלי החלטות גדולות עכשיו.',
  },
  physiological: {
    category: 'physiological',
    used_fallback: true,
    strategy_type: 'physiological_adjustment',
    label: 'בדיקת גוף',
    message: 'טוב שעצרת רגע. הגוף לפעמים צועק, ואנחנו נענה לו בעדינות.',
    micro_step: 'בוא נשתה מים ונשאל בשקט: רעב, עייפות או לחץ? רק לזהות, לא לשפוט.',
  },
  logistical: {
    category: 'logistical',
    used_fallback: true,
    strategy_type: 'environment_design',
    label: 'שינוי מקום',
    message: 'מעולה שתפסת את זה בזמן. נקל על הרגע במקום להילחם בו.',
    micro_step: 'בוא נזוז לחדר אחר ל-60 שניות ונשים משהו קטן בינך לבין האוטומט.',
  },
  cognitive: {
    category: 'cognitive',
    used_fallback: true,
    strategy_type: 'micro_habit',
    label: 'צעד קטן',
    message: 'זה בסדר שזה מרגיש גדול. כרגע צריך רק צעד אחד קטן.',
    micro_step: 'בוא נבחר פעולה אחת של דקה: נשימה, מים, או הודעה לאדם קרוב. רק אחת.',
  },
  social: {
    category: 'social',
    used_fallback: true,
    strategy_type: 'social_accountability',
    label: 'לא לבד',
    message: 'זה רגע שקל להישאר בו לבד, וטוב שביקשת עזרה.',
    micro_step: 'בוא נשלח למישהו קרוב הודעה קצרה: "קצת קשה לי עכשיו, תהיה איתי רגע?".',
  },
  knowledge: {
    category: 'knowledge',
    used_fallback: true,
    strategy_type: 'how_to',
    label: 'פירוק פשוט',
    message: 'לא צריך להבין את כל היום עכשיו. רק את הדקה הקרובה.',
    micro_step: 'בוא נכתוב בשורה אחת מה קורה עכשיו, ואז נבחר צעד אחד שלא קשור לאוכל למשך דקה.',
  },
  motivational: {
    category: 'motivational',
    used_fallback: true,
    strategy_type: 'value_linking',
    label: 'למה קטן',
    message: 'אני איתך. לא צריך מוטיבציה גדולה כדי לעבור דקה אחת.',
    micro_step: 'בוא ניזכר במשפט אחד למה התחלת, ואז נעשה 60 שניות של מרחק מהאוטומט.',
  },
};

export function normalizeSosTrigger(trigger: unknown): SosTrigger {
  if (typeof trigger !== 'string') return 'emotional';
  if (trigger === 'stress' || trigger === 'לחוץ') return 'emotional';
  if (trigger === 'bored' || trigger === 'משעמם') return 'motivational';
  if (trigger === 'craving' || trigger === 'סתם מתחשק') return 'physiological';
  return normalizeFrictionCategory(trigger);
}

/** Words → friction category, for a moment described only in free text. Order = priority. */
const NOTE_CATEGORY: Array<[FrictionCategory, RegExp]> = [
  // "no desire to" is motivation, not a craving, so it goes before the words it contains
  ['motivational', /אין (?:לי )?(?:שום )?חשק|לא בא לי/],
  ['social', /משפחה|חברים|ילדים|בעלי|אשתי|אמא|אורחים|אירוע|מסעדה|לחצו עליי|(?<![א-ת])לבד(?![א-ת])/],
  ['knowledge', /לא יודע|לא יודעת|איך עושים|לא ברור|לא הבנתי|מבולבל/],
  ['physiological', /רעב|רעבה|חשק|מתחשק|בא לי|מתוק|עייפ|כואב|כאב|בחילה|לא ישנתי|מקרר/],
  ['logistical', /אין זמן|שכחתי|אין לי בבית|בדרך(?! כלל)|בעבודה|נסיעה|לא הספקתי/],
  ['cognitive', /יותר מדי|מסובך|גדול עליי|מוצף|מוצפת|לא מרוכז|בלאגן/],
  ['motivational', /אין כוח|אין לי כוח|אין חשק|משעמם|נמאס|מוותר|דוחה|עצלנ/],
  ['emotional', /לחוץ|לחוצה|לחץ|עצוב|כועס|חרד|עצבני|בוכה|קשה לי|נפגע/],
];

export function sosCategoryFromNote(note: string): FrictionCategory {
  return NOTE_CATEGORY.find(([, re]) => re.test(note))?.[0] ?? 'emotional';
}

export function buildDeterministicSosFallback(trigger: unknown): SosIntervention {
  return FALLBACKS[normalizeSosTrigger(trigger)];
}

/** Template for this kind of moment, skipping whatever this person already said did not help. */
export function pickSosFallback(
  category: FrictionCategory,
  avoid: { types: ReadonlySet<string>; steps: ReadonlySet<string> },
  personalize: (i: SosIntervention) => SosIntervention = (i) => i
): SosIntervention {
  const own = FALLBACKS[category];
  const all = [own, ...Object.values(FALLBACKS).filter((f) => f !== own)].map(personalize);
  const pick = all.find((f) => !avoid.types.has(f.strategy_type) && !avoid.steps.has(f.micro_step)) ?? all[0];
  return { ...pick, category };
}

export function buildSosInterventionFromPivot(
  pivot: GeneratedPivotResult,
  firstName?: string | null
): SosIntervention {
  const category = normalizeFrictionCategory(pivot.category);
  const fallback = FALLBACKS[category];
  const clean = (t: string | null | undefined) => normalizeHebrewDashes(sanitizeWriterOutput(t?.trim() ?? '', { firstName }));
  const empathy = clean(pivot.empathy) || fallback.message;
  const microStep = clean(pivot.proposal.micro_step) || fallback.micro_step;

  return {
    category,
    used_fallback: pivot.usedFallback === true,
    strategy_type: normalizeStrategyType(pivot.proposal.strategy_type),
    label: clean(pivot.proposal.label) || FRICTION_META[category].labelHe,
    // הצעד מוצג בכרטיס "הצעד שלך עכשיו" — לא משכפלים אותו בבועת ההודעה.
    message: empathy,
    micro_step: microStep,
  };
}

export function buildSosSlowDownMessage(): SosIntervention {
  return {
    category: 'emotional',
    used_fallback: true,
    strategy_type: 'social_accountability',
    label: 'אדם אמיתי',
    message:
      'אני שם לב שהיום ממש קשה. במקום עוד תרגיל, עדיף רגע להוריד הילוך ולדבר עם אדם אמיתי. אם יש סכנה מיידית, אפשר להתקשר עכשיו ל-101 או ל-100, ואפשר גם לפנות לערן ב-1201.',
    micro_step: 'בוא נשלח עכשיו הודעה קצרה למישהו קרוב: "קשה לי היום, אפשר להיות איתי רגע?".',
  };
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs = SOS_LLM_TIMEOUT_MS): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error('SOS_LLM_TIMEOUT')), timeoutMs);
    }),
  ]);
}
