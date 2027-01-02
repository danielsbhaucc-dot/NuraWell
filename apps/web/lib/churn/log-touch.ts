/**
 * churn/log-touch.ts — measurement (CHURN_REENGAGEMENT_SPEC §9, migration 000279).
 *
 * notifications.metadata is sealed, so the report cannot read which move was sent from SQL. Every
 * re-engagement send is also written here as a code ("move:open_door", "passive:soft"), with no text.
 * Fail-soft: measurement never blocks or fails a send.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

const CODE = /^[a-z_]{1,40}$/;

export function churnTouchCode(kind: 'move' | 'passive', value: string | null | undefined): string | null {
  const v = String(value ?? '').trim().toLowerCase();
  return CODE.test(v) && v !== 'none' ? `${kind}:${v}` : null;
}

export async function logChurnTouch(
  admin: SupabaseClient | { from: SupabaseClient['from'] },
  entry: { userId: string; touch: string | null; daysInactive?: number | null; notificationId?: string | null }
): Promise<boolean> {
  if (!entry.touch) return false;
  const days = Number(entry.daysInactive);
  try {
    const { error } = await admin.from('churn_touch_log').insert({
      user_id: entry.userId,
      touch: entry.touch,
      days_inactive: Number.isFinite(days) && days >= 0 && days < 100_000 ? Math.floor(days) : null,
      notification_id: entry.notificationId ?? null,
    });
    if (error) {
      console.warn('[churn] touch log failed', error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('[churn] touch log failed', e instanceof Error ? e.message : String(e));
    return false;
  }
}
