/**
 * שער שליחה משותף לכל מגע אלמוג שפונה למשתמש.
 *
 * הבטחת מוצר: עד 3 מגעים ביום (כולל presence / companion / check-in).
 * dedupe להרגלים דומים — לכל מקור שמציין habit_ids, לא רק habit-checkpoint.
 *
 * חריגים מכוונים (לא עוברים בשער זה):
 *  - SOS / guardian קריטי (almog_sos)
 *  - התראות אדמין / תמליל צ'אט ידני
 *  - ברוכים הבאים חד-פעמיים (welcome)
 *  - אתגר (challenge) — מסלול נפרד
 *  - סיכומים מערכתיים (summary-generator)
 */

import { evaluateNotifyGate } from './notify-recipients';
import { markTouchUnitReleased, trackTouchUnit } from './touch-budget-scope';
export { withTouchBudgetScope } from './touch-budget-scope';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MAX_DAILY_ALMOG_TOUCHES, shouldSkipNotifyForTouchFatigue } from '@/lib/module-api/agent/lib-ai-almog-daily-context';
import { fetchTodayAlmogTouches } from '@/lib/module-api/agent/lib-ai-almog-notify-day-context';
import {
  hasRecentSimilarHabitNotification,
  type RecentHabitNotificationMeta,
} from './similar-habit-dedupe';

export type AlmogTouchSendGateReason = 'touch_fatigue' | 'similar_habit_recent' | 'not_notify_recipient' | 'prefs_off' | 'inactivity_fade' | 'safety_pause' | 'quiet_hours';

export type AlmogTouchSendGate =
  | { ok: true }
  | { ok: false; reason: AlmogTouchSendGateReason };

export type GateAlmogUserFacingTouchOpts = {
  /** אם מסופק — בודקים dedupe להרגלים דומים בחלון ה-cooldown. */
  habitIds?: string[];
  /** system-initiated nudge (not scheduled by the user) → skip at night (22:00–07:00) and on Shabbat /
   *  Yom Tov / memorial days (notify-recipients.ts notifyQuietReason) */
  respectQuietHours?: boolean | 'calendar';
  /**
   * Take one unit of today's touch budget atomically (consume_touch_budget, 000267) when every check passes.
   * Default true. false = check only (pre-checks whose real send gates again, dry runs, self-tests).
   */
  consumeBudget?: boolean;
  /**
   * A reminder the user asked for ("תזכיר לי מחר ב-8") is theirs, not Almog's initiative: it skips the 3-a-day
   * cap (and takes no budget). Prefs / opt-out / crisis pause still apply.
   */
  userRequested?: boolean;
  now?: Date;
};

function israelDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function isMissingRpc(err: { code?: string; message?: string } | null): boolean {
  return err?.code === 'PGRST202' || err?.code === '42883' || /could not find the function/i.test(err?.message ?? '');
}

/**
 * Atomic "3 touches a day": one unit under the (user, Israel day) row lock. `floor` = touches already counted
 * in notifications today. true = consumed. Fail-closed on DB errors; until migration 000267 is applied (RPC
 * missing) the count check above stays the only limit.
 */
export async function consumeAlmogTouchBudget(
  admin: SupabaseClient,
  userId: string,
  floor: number,
  now: Date = new Date()
): Promise<boolean> {
  const { data, error } = await admin.rpc('consume_touch_budget', {
    p_user_id: userId,
    p_day: israelDay(now),
    p_max: MAX_DAILY_ALMOG_TOUCHES,
    p_floor: Math.max(0, floor),
  });
  if (error) {
    if (isMissingRpc(error)) {
      console.warn('[touch-gate] consume_touch_budget missing (migration 000267) — count check only');
      return true;
    }
    console.warn('[touch-gate] consume_touch_budget failed — fail-closed', error.message);
    return false;
  }
  return typeof data === 'number' && data > 0;
}

/** Give a consumed unit back when the touch was not sent after all (deduped / empty model output). */
export async function releaseAlmogTouchBudget(admin: SupabaseClient, userId: string, now: Date = new Date()): Promise<void> {
  markTouchUnitReleased(userId);
  await releaseTouchBudgetRpc(admin, userId, now);
}

async function releaseTouchBudgetRpc(admin: SupabaseClient, userId: string, now: Date): Promise<void> {
  try {
    await admin.rpc('release_touch_budget', { p_user_id: userId, p_day: israelDay(now) });
  } catch {
    /* best effort: a lost unit only means one touch fewer today */
  }
}

/**
 * שער קשיח לפני יצירת תוכן / insert — מניעה בצד שליחה, לא רק UI.
 */
export async function gateAlmogUserFacingTouch(
  admin: SupabaseClient,
  userId: string,
  opts: GateAlmogUserFacingTouchOpts = {}
): Promise<AlmogTouchSendGate> {
  /** admins לא מקבלים התראות אוטומטיות אלא אם opt-in כמשתמש בדיקה (notify-recipients.ts) */
  /**
   * שער אחיד: נמען זכאי + notification_prefs + דעיכת חוסר-פעילות (יום 1: נדג' אחד,
   * מיום 2: פעם ביום, אחרי שבוע: פעם בשבוע) — *לפני* כלל 3 ביום של משימה פתוחה.
   */
  const now = opts.now ?? new Date();
  const gate = await evaluateNotifyGate(admin, userId, { respectQuietHours: opts.respectQuietHours, now });
  if (!gate.ok) return { ok: false, reason: gate.reason };
  if (opts.userRequested) return { ok: true };
  const todayTouches = await fetchTodayAlmogTouches(admin, userId, now);
  // כולל presence — תקרת 3 מגעים ביום חלה על כל מגע משתמש-פונה.
  if (shouldSkipNotifyForTouchFatigue(todayTouches, 'remind')) {
    return { ok: false, reason: 'touch_fatigue' };
  }

  const consume = async (): Promise<AlmogTouchSendGate> => {
    if (opts.consumeBudget === false) return { ok: true };
    if (!(await consumeAlmogTouchBudget(admin, userId, todayTouches.length, now))) return { ok: false, reason: 'touch_fatigue' };
    // given back automatically if this send (inside withTouchBudgetScope) ends without an insert
    trackTouchUnit(userId, () => releaseTouchBudgetRpc(admin, userId, now));
    return { ok: true };
  };

  const habitIds = opts.habitIds?.filter((id) => typeof id === 'string' && id.length > 0) ?? [];
  if (habitIds.length === 0) return consume();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: recent, error } = await admin
    .from('notifications')
    .select('metadata, created_at')
    .eq('user_id', userId)
    .eq('type', 'ai_message')
    .order('created_at', { ascending: false })
    .limit(40);

  if (error) {
    // כשל שאילתה → חוסמים (עדיף שקט מהצפה).
    return { ok: false, reason: 'similar_habit_recent' };
  }

  const recentForDedupe: RecentHabitNotificationMeta[] = (
    (recent ?? []) as Array<{ metadata?: unknown; created_at?: string }>
  ).map((row) => {
    const m = (row.metadata ?? null) as Record<string, unknown> | null;
    return {
      source: m?.source,
      habit_ids: m?.habit_ids,
      created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
    };
  });

  if (hasRecentSimilarHabitNotification(recentForDedupe, habitIds)) {
    return { ok: false, reason: 'similar_habit_recent' };
  }

  return consume();
}
