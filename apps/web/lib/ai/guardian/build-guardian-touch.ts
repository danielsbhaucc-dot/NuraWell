import { FRICTION_META } from '@/lib/module-api/reminders/lib-ai-almog-commitments-friction';
import type { RiskWindow } from '../risk-window';

/** first name, or '' (never the literal placeholder "שם" in a notification) */
function firstNameFromFullName(fullName: string | null | undefined): string {
  return fullName?.trim().split(/\s+/)[0]?.trim() ?? '';
}

function daypartForWindow(window: RiskWindow): string {
  const hour = Number(window.start_hhmm.slice(0, 2));
  if (!Number.isFinite(hour)) return 'הרגע הקרוב';
  if (hour >= 17 || hour < 5) return 'הערב';
  if (hour >= 12) return 'הצהריים';
  return 'הבוקר';
}

/**
 * Gender-neutral on purpose ("אפשר…" instead of "בוא…", no "אתה"): this fixed template goes to every
 * user. Under a fluid restriction (safety screening) it never suggests drinking.
 */
function supportiveStep(window: RiskWindow, noWater: boolean): string {
  switch (window.trigger) {
    case 'emotional':
      return 'אפשר לקחת נשימה אחת ארוכה ולבחור משהו קטן שמרגיע, בלי החלטות גדולות.';
    case 'physiological':
      return noWater
        ? 'אפשר לעצור לדקה ולבדוק בעדינות מה הגוף באמת מבקש עכשיו.'
        : 'אפשר לשתות כמה לגימות מים ולבדוק בעדינות מה הגוף באמת מבקש עכשיו.';
    case 'social':
      return 'אפשר לשלוח הודעה קצרה למישהו קרוב, או פשוט לזוז למקום רגוע יותר לדקה.';
    case 'logistical':
      return 'אפשר לשנות סביבה לדקה אחת, רק כדי לשבור את האוטומט.';
    case 'motivational':
      return 'אפשר להיזכר במשפט אחד למה זה חשוב, ואז לעשות צעד של 60 שניות.';
    case 'knowledge':
      return 'אפשר לבחור צעד אחד ברור לדקה הקרובה, לא תוכנית לכל היום.';
    case 'cognitive':
    default:
      return noWater
        ? 'אפשר להקטין את זה לדקה אחת פשוטה: נשימה או צעד קטן מהמקום.'
        : 'אפשר להקטין את זה לדקה אחת פשוטה: נשימה, מים או צעד קטן מהמקום.';
  }
}

export function buildGuardianTouch(params: {
  fullName?: string | null;
  window: RiskWindow;
  leadMin: number;
  /** safety screening: profiles.ai_context.safety_fluid_restriction */
  fluidRestriction?: boolean;
}): { title: string; body: string; iconEmoji: string } {
  const firstName = firstNameFromFullName(params.fullName);
  const meta = FRICTION_META[params.window.trigger];
  const daypart = daypartForWindow(params.window);
  const opener = `שמתי לב ש${daypart} לפעמים יכול להיות רגע קצת רגיש.`;
  const body = [
    firstName ? `${firstName}, ${opener}` : opener,
    `לא באתי לשמור עליך, רק להיות פה איתך רגע. ${supportiveStep(params.window, params.fluidRestriction === true)}`,
    'דקה אחת ביחד?',
  ].join(' ');

  return {
    title: firstName ? `${firstName} ${meta.emoji}` : `רגע קטן ${meta.emoji}`,
    body,
    iconEmoji: meta.emoji,
  };
}
