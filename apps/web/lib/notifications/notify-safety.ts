/**
 * Safety screening for proactive notifications (profiles.ai_context.safety_no_weight /
 * safety_fluid_restriction, set at onboarding from the safety questions).
 *
 * The chat honoured these flags (memory.ts), but no notification path did: a user with a fluid
 * restriction (kidney / heart) got "a glass of water now", and a user who must not focus on weight got
 * nudges built from "lose weight" goals. completeEmpathyNotifyBody injects the block below into every
 * notification prompt and rejects text that still breaks a flag; when every attempt breaks it, nothing
 * is sent (the sender's error path, never a fallback that ignores the flag).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type NotifySafety = { noWeight: boolean; fluidRestriction: boolean };

export const NO_SAFETY: NotifySafety = { noWeight: false, fluidRestriction: false };

export function notifySafetyFromContext(ctx: Record<string, unknown> | null | undefined): NotifySafety {
  return { noWeight: ctx?.safety_no_weight === true, fluidRestriction: ctx?.safety_fluid_restriction === true };
}

/** fail-closed: if the profile cannot be read, both restrictions apply (the safe wording works for everyone) */
export async function loadNotifySafety(admin: SupabaseClient | null, userId: string | null | undefined): Promise<NotifySafety> {
  if (!admin || !userId) return NO_SAFETY;
  try {
    const { data, error } = await admin.from('profiles').select('ai_context').eq('id', userId).maybeSingle();
    if (error) return { noWeight: true, fluidRestriction: true };
    return notifySafetyFromContext((data as { ai_context?: Record<string, unknown> | null } | null)?.ai_context);
  } catch {
    return { noWeight: true, fluidRestriction: true };
  }
}

export function notifySafetyPromptBlock(s: NotifySafety): string | null {
  const parts: string[] = [];
  if (s.noWeight) parts.push('בטיחות (חובה): אסור להזכיר משקל, קילו, קלוריות, דיאטה או ירידה במשקל. רק הרגלים והרגשה.');
  if (s.fluidRestriction)
    parts.push('בטיחות (חובה): למשתמש יש הגבלת נוזלים. אסור להציע לשתות, להגדיל שתייה או להזכיר כוס מים. בהרגל המים: עצירה של דקה לפני הארוחה.');
  return parts.length ? parts.join('\n') : null;
}

const WEIGHT_RE = /משקל|קילו|ק["״']ג|קלורי|דיאט|לרדת\s+ב|ירידה\s+ב|לרזות|הרזיה|\bkg\b/u;
const DRINK_RE = /לשתות|תשתה|תשתי|שתיי?ה|שתיית|כוס(?:ות)?\s+מים|כוס\s+אחת|ליטר|💧/u;

export function notifySafetyViolation(text: string, s: NotifySafety): 'weight' | 'fluid' | null {
  if (s.noWeight && WEIGHT_RE.test(text)) return 'weight';
  if (s.fluidRestriction && DRINK_RE.test(text)) return 'fluid';
  return null;
}
