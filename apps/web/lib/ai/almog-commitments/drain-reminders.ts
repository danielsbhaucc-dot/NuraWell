/**
 * ריקון תור התזכורות של אלמוג (`scheduled_reminders`) → notifications + Web Push.
 *
 * לוגיקה משותפת שנקראת גם מה-CRON הייעודי (`/api/v1/ai/cron/almog-reminders`)
 * וגם מתוך `/api/v1/ai/cron/onboarding-check-ins` (שכבר רץ כל חצי שעה) — כדי
 * שאפשר יהיה לאחד את התזמון לנקודת-קריאה אחת בלי schedule נוסף ב-Upstash.
 *
 * אלה התזכורות/המעקבים שאלמוג *התחייב* אליהם בצ'אט (חולצו ברקע ע"י Llama 4).
 * נשלחות גם במצב פוקוס — הן *הן* הפוקוס; הקפאת תזכורות המשימות הרגילות היא
 * ב-cron של habit-checkpoints.
 */

import { withTouchBudgetScope } from '@/lib/module-api/notifications/lib-notifications-touch-budget-scope';
import { insertNotification } from '@/lib/module-api/notifications/lib-notifications-deliver';
import type { SupabaseClient } from '@supabase/supabase-js';

import { skipSosFollowUpIfResolved } from '@/lib/module-api/agent/lib-ai-guardian-sos-care-loop';
import {
  gateAlmogUserFacingTouch,
  releaseAlmogTouchBudget,
} from '@/lib/module-api/notifications/lib-notifications-almog-touch-send-gate';

type Admin = SupabaseClient;

/** SOS follow-up שאיחר יותר מזה אחרי fire_at כבר לא רלוונטי ("איך היה אחרי הרגע?" אחרי שעות) — מדלגים. */
export const SOS_FOLLOWUP_STALE_MS = 3 * 60 * 60 * 1000;

export function isStaleSosFollowUp(fireAt: string, now: Date): boolean {
  const t = Date.parse(fireAt);
  return Number.isFinite(t) && now.getTime() - t > SOS_FOLLOWUP_STALE_MS;
}

/**
 * Any pending reminder this long past fire_at is no longer relevant (e.g. stuck behind Almog's touch cap
 * since days ago) — the regular drain run marks it skipped (skip_reason 'expired') instead of ever sending it.
 * No extra cron/CPU: it piggybacks on the existing due-query. ALMOG_REMINDER_STALE_HOURS overrides (min 1).
 */
export const REMINDER_STALE_DEFAULT_HOURS = 24;
export function reminderStaleMs(): number {
  const h = Number(process.env.ALMOG_REMINDER_STALE_HOURS);
  return (Number.isFinite(h) && h >= 1 ? h : REMINDER_STALE_DEFAULT_HOURS) * 60 * 60 * 1000;
}
export function isExpiredReminder(fireAt: string, now: Date, staleMs = reminderStaleMs()): boolean {
  const t = Date.parse(fireAt);
  return Number.isFinite(t) && now.getTime() - t > staleMs;
}

/** after this many claims a reminder that keeps failing is marked 'failed' instead of retried */
export const REMINDER_MAX_ATTEMPTS = 5;

/** RPC result (setof { id }) → id list. */
export function claimedIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? (x as { id?: unknown }).id : null))
    .filter((x): x is string => typeof x === 'string' && x.length > 0);
}

/** UPDATE … RETURNING has no order: send oldest fire_at first (ties by id for determinism). */
export function orderClaimedReminders<T extends { id: string; fire_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const d = Date.parse(a.fire_at) - Date.parse(b.fire_at);
    return d !== 0 && Number.isFinite(d) ? d : a.id.localeCompare(b.id);
  });
}

export function failedReminderPatch(attempts: number): { status: 'pending' | 'failed'; claimed_at: null } {
  return { status: attempts >= REMINDER_MAX_ATTEMPTS ? 'failed' : 'pending', claimed_at: null };
}

/** deferred (touch cap / per-run cap) or unreadable → back to pending for the next run */
async function releaseClaims(admin: Admin, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await admin
    .from('scheduled_reminders')
    .update({ status: 'pending', claimed_at: null })
    .in('id', ids)
    .eq('status', 'sending');
}

type ReminderRow = {
  attempts?: number;
  id: string;
  user_id: string;
  fire_at: string;
  kind: 'reminder' | 'followup' | 'check_progress';
  title: string;
  body: string;
  assignment_id: string | null;
  blocker_id: string | null;
  metadata: Record<string, unknown> | null;
  source?: string | null;
};

/**
 * Pure: the user asked for this reminder (chat "תזכיר לי…" — extracted, or set by Almog's chat tool on their
 * request). A reminder the background agent decided on by itself is Almog's initiative, like a follow-up.
 */
export function isUserRequestedReminder(r: Pick<ReminderRow, 'kind' | 'source' | 'metadata'>): boolean {
  if (r.kind !== 'reminder') return false;
  const origin = r.metadata && typeof r.metadata === 'object' ? (r.metadata as Record<string, unknown>).agent_origin : null;
  if (r.source === 'almog_agent_reminder' && typeof origin === 'string' && origin !== 'chat') return false;
  return true;
}

const ICON_BY_KIND: Record<ReminderRow['kind'], string> = {
  reminder: '⏰',
  followup: '🌿',
  check_progress: '🧭',
};

export interface DrainRemindersResult {
  now: string;
  due_count: number;
  sent: number;
  skipped: number;
  expired?: number;
  deferred?: number;
  focus_ended: number;
  errors_count: number;
  errors?: string[];
  would_send?: number;
  mode?: 'dry_run';
}

/** a touch-budget unit taken by the gate is given back if this send ends without an insert */
export const drainAlmogReminders: typeof drainAlmogRemindersUnscoped = (...args) => withTouchBudgetScope(() => drainAlmogRemindersUnscoped(...args));

async function drainAlmogRemindersUnscoped(
  admin: Admin,
  opts?: { dryRun?: boolean; maxBatch?: number; now?: Date; userId?: string }
): Promise<DrainRemindersResult> {
  const isDryRun = Boolean(opts?.dryRun);
  const now = opts?.now ?? new Date();
  const nowIso = now.toISOString();
  const scopeUserId = opts?.userId?.trim() || null;

  // תקופות פוקוס שהגיעו ל-ends_at — מסיימים אוטומטית, וההרגלים הרגילים חוזרים.
  let focusEnded = 0;
  if (!isDryRun) {
    let endedQuery = admin
      .from('almog_focus_periods')
      .update({ status: 'ended' })
      .eq('status', 'active')
      .lte('ends_at', nowIso);
    if (scopeUserId) endedQuery = endedQuery.eq('user_id', scopeUserId);
    const { data: endedRows } = await endedQuery.select('id');
    focusEnded = Array.isArray(endedRows) ? endedRows.length : 0;
  }

  const maxBatch = Math.min(
    500,
    Math.max(1, opts?.maxBatch || Number(process.env.CRON_MAX_ALMOG_REMINDERS) || 300)
  );

  if (isDryRun) {
    let dueQuery = admin
      .from('scheduled_reminders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .lte('fire_at', nowIso);
    if (scopeUserId) dueQuery = dueQuery.eq('user_id', scopeUserId);
    const { count, error } = await dueQuery;
    if (error) {
      return { now: nowIso, due_count: 0, sent: 0, skipped: 0, focus_ended: focusEnded, errors_count: 1, errors: [error.message] };
    }
    const n = Math.min(count ?? 0, maxBatch);
    return {
      mode: 'dry_run',
      now: nowIso,
      due_count: n,
      would_send: n,
      sent: 0,
      skipped: 0,
      focus_ended: focusEnded,
      errors_count: 0,
    };
  }

  /**
   * Atomic claim (migration 000266): due rows move pending → 'sending' under FOR UPDATE SKIP LOCKED, so the
   * three concurrent callers (cron, /almog-reminders/deliver, /api/v1/ai/sync-reminders) never get the same row.
   * The RPC returns ids only (its rows would come back sealed); the content is read through the table API.
   */
  const { data: claimedIds, error: claimErr } = await admin.rpc('claim_due_reminders', {
    p_limit: maxBatch,
    p_now: nowIso,
    p_user_id: scopeUserId,
  });
  if (claimErr) {
    return { now: nowIso, due_count: 0, sent: 0, skipped: 0, focus_ended: focusEnded, errors_count: 1, errors: [claimErr.message] };
  }
  const ids = claimedIdList(claimedIds);
  let due: ReminderRow[] = [];
  if (ids.length > 0) {
    const { data: dueRows, error } = await admin
      .from('scheduled_reminders')
      .select('id, user_id, fire_at, kind, title, body, assignment_id, blocker_id, metadata, attempts, source')
      .in('id', ids)
      .eq('status', 'sending');
    if (error) {
      await releaseClaims(admin, ids);
      return { now: nowIso, due_count: 0, sent: 0, skipped: 0, focus_ended: focusEnded, errors_count: 1, errors: [error.message] };
    }
    due = orderClaimedReminders((dueRows ?? []) as ReminderRow[]);
  }

  let sent = 0;
  let skipped = 0;
  let deferred = 0;
  let expired = 0;
  const staleMs = reminderStaleMs();
  const errors: string[] = [];

  /**
   * אנטי-הצפה: לא שולחים יותר מ-X תזכורות לאותו משתמש באותה ריצה. השאר נשארות
   * pending ויישלחו בריצות הבאות (ה-CRON רץ כל 30 דק'), כך שהן מתפזרות לאורך
   * היום במקום להגיע כמבול. ברירת מחדל: 2 לכל משתמש לכל ריצה.
   */
  const maxPerUserPerRun = Math.max(
    1,
    Number(process.env.CRON_MAX_ALMOG_REMINDERS_PER_USER) || 2
  );
  const sentByUser = new Map<string, number>();

  for (const r of due) {
    try {
      if (r.metadata?.source === 'sos_followup') {
        if (isStaleSosFollowUp(r.fire_at, now)) {
          await admin
            .from('scheduled_reminders')
            .update({ status: 'skipped', metadata: { ...(r.metadata ?? {}), skip_reason: 'stale' } })
            .eq('id', r.id);
          skipped += 1;
          continue;
        }
        const ok = await skipSosFollowUpIfResolved(admin, r.user_id, r.id, r.metadata);
        if (!ok) {
          skipped += 1;
          continue;
        }
        // SOS follow-up — חריג מכוון מתקרת 3 מגעים (קריטי).
      } else if (isExpiredReminder(r.fire_at, now, staleMs)) {
        await admin
          .from('scheduled_reminders')
          .update({ status: 'skipped', metadata: { ...(r.metadata ?? {}), skip_reason: 'expired' } })
          .eq('id', r.id);
        console.info('[almog-reminders] expired stale reminder', { id: r.id, fire_at: r.fire_at });
        skipped += 1;
        expired += 1;
        continue;
      } else {
        const habitIdsRaw = r.metadata?.habit_ids;
        const habitIds = Array.isArray(habitIdsRaw)
          ? habitIdsRaw.filter((x): x is string => typeof x === 'string')
          : [];
        // הגענו לתקרה לריצה למשתמש הזה — משחררים ל-pending לריצה הבאה (לפני השער, כדי לא לצרוך תקציב מגעים).
        if ((sentByUser.get(r.user_id) ?? 0) >= maxPerUserPerRun) {
          await releaseClaims(admin, [r.id]);
          deferred += 1;
          continue;
        }
        /**
         * A reminder the user asked for goes out on time and outside the 3-a-day cap. Almog's own follow-ups /
         * check-ins are his initiative: they respect night + Shabbat / Yom Tov and the cap. (Before: every row
         * was gated without quiet hours, so a capped reminder was released and fired by the 00:00 drain.)
         */
        const userRequested = isUserRequestedReminder(r);
        const touchGate = await gateAlmogUserFacingTouch(admin, r.user_id, {
          habitIds,
          userRequested,
          respectQuietHours: userRequested ? undefined : true,
          now,
        });
        if (!touchGate.ok) {
          await releaseClaims(admin, [r.id]);
          deferred += 1;
          continue;
        }
      }

      const { data: inserted, error: insertErr, deduped } = await insertNotification(admin, {
          user_id: r.user_id,
          type: 'ai_message',
          title: r.title,
          body: r.body,
          icon_emoji: ICON_BY_KIND[r.kind] ?? '🌿',
          action_url: '/plans',
          is_read: false,
          is_sent: false,
          send_at: nowIso,
          metadata: {
            source: 'almog_scheduled_reminder',
            mentor: 'almog',
            expects_reply: true,
            reminder_kind: r.kind,
            assignment_id: r.assignment_id,
            blocker_id: r.blocker_id,
            scheduled_reminder_id: r.id,
            ...(r.metadata && typeof r.metadata === 'object' ? r.metadata : {}),
          },
        }, { select: 'id', single: 'single', idempotencyKey: `scheduled_reminder:${r.id}` });

      if (deduped) {
        // uq_notifications_user_dedupe_key (key = scheduled_reminder:<id>): כבר נשלח — לא שגיאה/ניסיון חוזר.
        if (r.metadata?.source !== 'sos_followup') await releaseAlmogTouchBudget(admin, r.user_id, now);
        await admin
          .from('scheduled_reminders')
          .update({ status: 'skipped', metadata: { ...(r.metadata ?? {}), skip_reason: 'deduped' } })
          .eq('id', r.id);
        skipped += 1;
        continue;
      }
      if (insertErr) throw new Error(insertErr.message);

      const notificationId = (inserted as { id: string } | null)?.id ?? null;

      await admin
        .from('scheduled_reminders')
        .update({ status: 'sent', sent_at: nowIso, notification_id: notificationId })
        .eq('id', r.id);

      // בדיקת התקדמות חסם — מעדכנים last_checked_at כדי שהמעקב יתועד.
      if (r.kind === 'check_progress' && r.blocker_id) {
        await admin.from('almog_blockers').update({ last_checked_at: nowIso }).eq('id', r.blocker_id);
      }

      try {
        await admin.rpc('increment_notification_count', { p_user_id: r.user_id });
      } catch {
        /* לא מבטלים את ההתראה אם ה-RPC נכשל */
      }

      const { afterAlmogInAppNotification } = await import('@/lib/module-api/notifications/lib-notifications-after-almog-insert');
      afterAlmogInAppNotification(r.user_id, r.title, r.body, { notificationId });

      sentByUser.set(r.user_id, (sentByUser.get(r.user_id) ?? 0) + 1);
      sent += 1;
    } catch (e) {
      errors.push(`${r.id}: ${e instanceof Error ? e.message : String(e)}`);
      // release for a later run, or give up after REMINDER_MAX_ATTEMPTS claims
      try {
        await admin
          .from('scheduled_reminders')
          .update(failedReminderPatch(r.attempts ?? 1))
          .eq('id', r.id)
          .eq('status', 'sending');
      } catch {
        /* the 15-minute stale-claim rule picks it up again */
      }
    }
  }

  return {
    now: nowIso,
    due_count: due.length,
    sent,
    skipped,
    expired,
    deferred,
    focus_ended: focusEnded,
    errors_count: errors.length,
    errors: errors.length ? errors : undefined,
  };
}
