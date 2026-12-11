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
import type { SupabaseClient } from '@supabase/supabase-js';
import { shouldSkipNotifyForTouchFatigue } from '@/lib/module-api/agent/lib-ai-almog-daily-context';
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
  /** system-initiated nudge (not scheduled by the user) → skip during night quiet hours 22:00–07:00 */
  respectQuietHours?: boolean;
};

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
  const gate = await evaluateNotifyGate(admin, userId, { respectQuietHours: opts.respectQuietHours });
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const todayTouches = await fetchTodayAlmogTouches(admin, userId);
  // כולל presence — תקרת 3 מגעים ביום חלה על כל מגע משתמש-פונה.
  if (shouldSkipNotifyForTouchFatigue(todayTouches, 'remind')) {
    return { ok: false, reason: 'touch_fatigue' };
  }

  const habitIds = opts.habitIds?.filter((id) => typeof id === 'string' && id.length > 0) ?? [];
  if (habitIds.length === 0) return { ok: true };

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

  return { ok: true };
}
