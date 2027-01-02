/**
 * שמירת תוצאות החילוץ לטבלאות ההתחייבויות (רקע, דרך service role).
 *
 * עקרונות:
 *  • dedupe — לא יוצרים אותה משימה/תזכורת/חסם פעמיים (unique index + בדיקה).
 *  • זמנים מדויקים — חישוב שעון-קיר ישראל ל-UTC עם תמיכת DST.
 *  • לא הרסני — focus מתחיל כ-proposed; שום משימה רגילה לא נמחקת.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { CommitmentExtraction } from './extract-commitments';
import { normalizeFrictionCategory } from './friction';
import {
  PRECISE_REMINDER_WINDOW_MIN,
  schedulePreciseReminderDelivery,
} from './schedule-precise-reminder';
import { israelDayOffsetToUtcIso, israelHour } from './time';
import {
  normalizeTitleKey,
  titlesAreSimilar,
} from './title-similarity';
import { encryptTableRow } from '@/lib/crypto/pii-fields';

export { titlesAreSimilar } from './title-similarity';

type Admin = SupabaseClient;

export interface PersistResult {
  assignments_created: number;
  reminders_created: number;
  blockers_upserted: number;
  blockers_updated: number;
  focus_action: 'none' | 'proposed' | 'activated' | 'updated';
  /** מספר כשלי כתיבה (insert/select) שנבלעו בעבר — עכשיו נספרים כדי שיוצפו ללוג. */
  write_errors: number;
  /** כמה תזכורות קרובות ניסינו לתזמן מסירה מדויקת (QStash) עבורן. */
  precise_attempts: number;
  /** כמה מהן תוזמנו בהצלחה ב-QStash. */
  precise_scheduled: number;
  /** סיבות כשל לתזמון המדויק (qstash_token_missing, publish_failed...) — לאבחון. */
  precise_reasons: string[];
}

type BlockerHistoryEntry = { at: string; status: string; note?: string };

/**
 * הכנסה עם מניעת כפילויות — select-first ואז insert.
 *
 * ⚠️ קריטי: האינדקסים הייחודיים של הטבלאות האלה הם *חלקיים*
 * (`UNIQUE ... WHERE dedupe_key IS NOT NULL`, ראה 000048). Postgres לא יכול
 * להשתמש באינדקס חלקי כ-arbiter של `ON CONFLICT (user_id, dedupe_key)` בלי
 * ה-predicate, ולכן `.upsert({ onConflict })` נכשל בשגיאה 42P10
 * ("no unique or exclusion constraint matching the ON CONFLICT specification").
 * בעבר השגיאה נבלעה (`if (!error)`) — ולכן תזכורות/משימות מהצ'אט *לא נשמרו כלל*,
 * והעמוד "התוכנית שלי" נשאר ריק. זה הדפוס הבטוח (כמו ב-almog-blockers/route.ts).
 */
async function insertDeduped(
  admin: Admin,
  table: string,
  userId: string,
  key: string,
  payload: Record<string, unknown>
): Promise<'inserted' | 'exists' | 'error'> {
  const { data: existing, error: selectError } = await admin
    .from(table)
    .select('id')
    .eq('user_id', userId)
    .eq('dedupe_key', key)
    .maybeSingle();
  if (selectError) {
    // ⚠️ קריטי: בעבר שגיאות פה (וב-insert) נבלעו, ותזכורות/משימות פשוט "נעלמו"
    // בלי שום עקבה. כשל נפוץ בפרודקשן: SUPABASE_SERVICE_ROLE_KEY חסר/שגוי → ה-admin
    // נופל ל-anon ו-RLS חוסם (יש רק policy ל-SELECT, אין INSERT). מציפים ללוג.
    console.warn('[almog-commitments] select failed', {
      table,
      code: selectError.code,
      error: selectError.message,
    });
    return 'error';
  }
  if (existing) return 'exists';
  const { error } = await admin.from(table).insert(payload);
  // 23505 = same dedupe_key raced in, or the DB semantic guard (000108) found a similar active task.
  if (error?.code === '23505') return 'exists';
  if (error) {
    console.warn('[almog-commitments] insert failed', {
      table,
      code: error.code,
      error: error.message,
    });
    return 'error';
  }
  return 'inserted';
}

/** fire times (ms) of pending reminders the agent scheduled in the last hour (see the reminders loop). */
async function fetchAgentChatReminderTimes(admin: Admin, userId: string, now: Date): Promise<number[]> {
  const { data, error } = await admin
    .from('scheduled_reminders')
    .select('fire_at')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .eq('source', 'almog_agent_reminder') // AGENT_REMINDER_SOURCE (lib/ai/agent/actions.ts); metadata is sealed
    .gte('created_at', new Date(now.getTime() - 60 * 60_000).toISOString())
    .limit(20);
  if (error || !data) return [];
  return (data as Array<{ fire_at: string }>).map((r) => new Date(r.fire_at).getTime()).filter(Number.isFinite);
}

/** מנרמל טקסט עברי/אנגלי למפתח dedupe יציב. */
function dedupeKey(text: string): string {
  return normalizeTitleKey(text);
}

async function fetchActiveAssignmentTitles(admin: Admin, userId: string): Promise<string[]> {
  const { data, error } = await admin
    .from('almog_assignments')
    .select('title')
    .eq('user_id', userId)
    .in('status', ['active', 'proposed'])
    .limit(80);
  if (error || !data) return [];
  return (data as Array<{ title: string | null }>)
    .map((r) => r.title?.trim() ?? '')
    .filter(Boolean);
}

/**
 * ברירת מחדל לזמן תזכורת כשהמודל לא נתן זמן מפורש.
 *
 * תיקון באג "אלמוג הבטיח להזכיר אבל לא הופיעה תזכורת": קודם ברירת המחדל הייתה
 * מחר 08:00, כך שגם אם ה-CRON רץ כל 30 דק' — לא היה מה לשלוח עד למחרת בבוקר,
 * והמשתמש לא ראה כלום. עכשיו, אם אלמוג מבטיח להזכיר בלי לציין מתי, התזכורת
 * נקבעת לזמן קרוב *באותו יום* (בעוד ~90 דק', בתוך שעות הערות), כך שה-CRON
 * מוסר אותה תוך הסיבוב-שניים הקרובים. מאוחר בלילה/מוקדם בבוקר — נדחה לבוקר 09:00.
 */
function defaultReminderIso(now: Date): string {
  const hour = israelHour(now);
  // לפנות בוקר (00:00–07:59) — להזכיר היום בבוקר ב-09:00.
  if (hour < 8) return israelDayOffsetToUtcIso(now, 0, 9, 0);
  // שעות ערות (08:00–20:59) — בעוד ~90 דקות, באותו יום.
  if (hour < 21) return new Date(now.getTime() + 90 * 60_000).toISOString();
  // לילה (21:00–23:59) — להזכיר מחר בבוקר ב-09:00.
  return israelDayOffsetToUtcIso(now, 1, 9, 0);
}
/** ברירת מחדל ל-follow-up: בעוד יומיים 18:00 ישראל. */
function defaultFollowUpIso(now: Date): string {
  return israelDayOffsetToUtcIso(now, 2, 18, 0);
}
/** ברירת מחדל לבדיקת חסם: בעוד 3 ימים 18:00 ישראל. */
function defaultBlockerCheckIso(now: Date): string {
  return israelDayOffsetToUtcIso(now, 3, 18, 0);
}

/**
 * מפתח dedupe לתזכורת לפי דקת-יעד, לא לפי יום.
 *
 * בעבר המפתח היה `what|YYYY-MM-DD`, ולכן תזכורת שנייה באותו יום לאותו נושא
 * ("תזכיר לי לשתות מים עוד שעה" אחרי שכבר ביקשת "עוד 5 דקות") נחשבה כפילות
 * ונבלעה. אנחנו עדיין רוצים למנוע retry/כפל של אותו turn בדיוק, אבל לא לחסום
 * בקשה חדשה לזמן אחר — לכן משתמשים ב-fire_at עד רמת הדקה.
 */
export function reminderDedupeKey(text: string, fireAtIso: string): string {
  return `${dedupeKey(text).slice(0, 50)}|${fireAtIso.slice(0, 16)}`;
}

export async function persistCommitmentExtraction(params: {
  admin: Admin;
  userId: string;
  sessionId?: string | null;
  extraction: CommitmentExtraction;
  habitTitleToId?: Map<string, string>;
  blockerTagToId?: Map<string, string>;
  relatedStepId?: string | null;
  sourceExcerpt?: string | null;
  now?: Date;
}): Promise<PersistResult> {
  const { admin, userId, extraction } = params;
  const now = params.now ?? new Date();
  const sessionId = params.sessionId ?? null;
  const result: PersistResult = {
    assignments_created: 0,
    reminders_created: 0,
    blockers_upserted: 0,
    blockers_updated: 0,
    focus_action: 'none',
    write_errors: 0,
    precise_attempts: 0,
    precise_scheduled: 0,
    precise_reasons: [],
  };

  // ── משימות אישיות ──────────────────────────────────────────────
  // M2: דילוג על כותרות כמעט-זהות; אם יש דמיון חלקי — נשמר כ-proposed לאישור.
  const knownTitles = await fetchActiveAssignmentTitles(admin, userId);
  const batchTitles: string[] = [];

  for (const task of extraction.tasks) {
    const key = dedupeKey(task.title);
    if (!key) continue;

    const nearExact = [...knownTitles, ...batchTitles].some(
      (existing) => titlesAreSimilar(task.title, existing, 0.72)
    );
    if (nearExact) {
      // כמעט זהה למשימה קיימת — לא מוסיפים שוב אוטומטית.
      continue;
    }

    // Partial similarity used to be saved as status 'proposed', but the status CHECK only allows
    // active|completed|dropped|frozen, so those inserts always failed. Near-duplicates are skipped instead
    // (the DB guard in 000108 enforces the same rule for every insert path).
    const softSimilar = false;
    const status = 'active' as const;

    const relatedHabitId = task.related_habit
      ? params.habitTitleToId?.get(task.related_habit.trim()) ?? null
      : null;
    const outcome = await insertDeduped(admin, 'almog_assignments', userId, key, {
      user_id: userId,
      title: task.title,
      reason: softSimilar
        ? `${task.reason ?? ''} (ממתין לאישור — דומה למשימה קיימת)`.trim()
        : task.reason,
      detail: task.detail,
      status,
      schedule: task.schedule,
      given_at: now.toISOString(),
      due_at: task.due_at_iso,
      related_habit_id: relatedHabitId,
      related_step_id: params.relatedStepId ?? null,
      source_session_id: sessionId,
      source_excerpt: params.sourceExcerpt ? encryptTableRow('almog_assignments', { source_excerpt: params.sourceExcerpt }, userId).source_excerpt : null,
      dedupe_key: key,
      created_by: 'almog',
      metadata: {
        ...(task.related_habit ? { related_habit_title: task.related_habit } : {}),
        ...(softSimilar ? { needs_user_approval: true, similar_to_existing: true } : {}),
      },
    });
    if (outcome === 'inserted') {
      result.assignments_created += 1;
      batchTitles.push(task.title);
      knownTitles.push(task.title);
    } else if (outcome === 'error') {
      result.write_errors += 1;
    }
  }

  // תזכורות קרובות שנוצרו זה עתה — נתזמן להן מסירה *מדויקת* דרך QStash אחרי
  // הלולאות (ה-cron רץ רק כל 30 דק', וזה מאחר תזכורות "בעוד 5 דקות").
  const freshFireAts: string[] = [];

  // Reminders Almog already scheduled himself (agent tool schedule_reminder) — the extractor reads the same promise
  // from his reply ("קבעתי לך תזכורת…"), so skip one within ±30 min of an agent-made pending reminder.
  const agentFireTimes = await fetchAgentChatReminderTimes(admin, userId, now);
  const nearAgentReminder = (iso: string) => {
    const t = new Date(iso).getTime();
    return agentFireTimes.some((x) => Math.abs(x - t) <= 30 * 60_000);
  };

  // ── תזכורות ────────────────────────────────────────────────────
  for (const rem of extraction.reminders) {
    const fireAt = rem.fire_at_iso ?? defaultReminderIso(now);
    if (nearAgentReminder(fireAt)) continue;
    const key = reminderDedupeKey(rem.what, fireAt);
    const outcome = await insertDeduped(admin, 'scheduled_reminders', userId, key, {
      user_id: userId,
      fire_at: fireAt,
      kind: 'reminder',
      title: 'אלמוג',
      body: rem.notify_text ?? rem.what,
      status: 'pending',
      dedupe_key: key,
      source_session_id: sessionId,
    });
    if (outcome === 'inserted') {
      result.reminders_created += 1;
      freshFireAts.push(fireAt);
    } else if (outcome === 'error') result.write_errors += 1;
  }

  // ── follow-ups (מעקב אחרי משימה שניתנה) ────────────────────────
  for (const fu of extraction.followups) {
    const fireAt = fu.fire_at_iso ?? defaultFollowUpIso(now);
    if (nearAgentReminder(fireAt)) continue;
    const key = `fu|${reminderDedupeKey(fu.what, fireAt)}`;
    const outcome = await insertDeduped(admin, 'scheduled_reminders', userId, key, {
      user_id: userId,
      fire_at: fireAt,
      kind: 'followup',
      title: 'אלמוג',
      body: fu.notify_text ?? fu.what,
      status: 'pending',
      dedupe_key: key,
      source_session_id: sessionId,
    });
    if (outcome === 'inserted') {
      result.reminders_created += 1;
      freshFireAts.push(fireAt);
    } else if (outcome === 'error') result.write_errors += 1;
  }

  // ── חסמים ──────────────────────────────────────────────────────
  for (const blocker of extraction.blockers) {
    const key = dedupeKey(blocker.description);
    if (!key) continue;
    const nextCheck = defaultBlockerCheckIso(now);
    const { data: existing } = await admin
      .from('almog_blockers')
      .select('id')
      .eq('user_id', userId)
      .eq('dedupe_key', key)
      .maybeSingle();

    const category = normalizeFrictionCategory(blocker.category);

    if (existing) {
      await admin
        .from('almog_blockers')
        .update({
          strategy: blocker.strategy,
          category,
          next_check_at: nextCheck,
        })
        .eq('id', (existing as { id: string }).id);
      result.blockers_upserted += 1;
    } else {
      const { data: inserted } = await admin
        .from('almog_blockers')
        .insert({
          user_id: userId,
          description: blocker.description,
          strategy: blocker.strategy,
          category,
          status: 'open',
          identified_at: now.toISOString(),
          next_check_at: nextCheck,
          dedupe_key: key,
          history: [{ at: now.toISOString(), status: 'open' }],
        })
        .select('id')
        .maybeSingle();
      if (inserted) {
        result.blockers_upserted += 1;
        // בדיקת התקדמות מתוזמנת — אלמוג יחזור לוודא שהחסם נפתר.
        const checkBody = blocker.strategy
          ? `רציתי לבדוק איתך — הצלחת לנסות "${blocker.strategy}"? איך הלך עם ${blocker.description}?`
          : `רציתי לבדוק איתך מה קורה עם ${blocker.description}. הצלחת להתקדם קצת?`;
        await insertDeduped(admin, 'scheduled_reminders', userId, `blk|${key}`, {
          user_id: userId,
          fire_at: nextCheck,
          kind: 'check_progress',
          title: 'אלמוג',
          body: checkBody,
          blocker_id: (inserted as { id: string }).id,
          status: 'pending',
          dedupe_key: `blk|${key}`,
          source_session_id: sessionId,
        });
      }
    }
  }

  // ── עדכוני התקדמות על חסמים קיימים (סגירת לולאת המעקב) ──────────
  if (extraction.blocker_updates.length && params.blockerTagToId?.size) {
    for (const upd of extraction.blocker_updates) {
      const blockerId = params.blockerTagToId.get(upd.tag.trim());
      if (!blockerId) continue;
      const { data: existing } = await admin
        .from('almog_blockers')
        .select('id, history, status')
        .eq('id', blockerId)
        .eq('user_id', userId)
        .maybeSingle();
      if (!existing) continue;
      const row = existing as { id: string; history: BlockerHistoryEntry[] | null; status: string };
      if (row.status === 'resolved') continue; // כבר סגור — לא נוגעים
      const hist = Array.isArray(row.history) ? row.history : [];
      await admin
        .from('almog_blockers')
        .update({
          status: upd.status,
          last_checked_at: now.toISOString(),
          ...(upd.status === 'resolved' ? { next_check_at: null } : {}),
          history: [
            ...hist,
            { at: now.toISOString(), status: upd.status, ...(upd.note ? { note: upd.note } : {}) },
          ].slice(-50),
        })
        .eq('id', row.id)
        .eq('user_id', userId);
      result.blockers_updated += 1;

      // חסם שנפתר — מבטלים בדיקות התקדמות ממתינות כדי שאלמוג לא ינדנד עליו שוב.
      if (upd.status === 'resolved') {
        await admin
          .from('scheduled_reminders')
          .update({ status: 'cancelled' })
          .eq('user_id', userId)
          .eq('blocker_id', row.id)
          .eq('kind', 'check_progress')
          .eq('status', 'pending');
      }
    }
  }

  // ── מצב פוקוס ───────────────────────────────────────────────────
  if (extraction.focus?.proposed) {
    const f = extraction.focus;
    const endsAt = f.ends_at_iso ?? israelDayOffsetToUtcIso(now, 3, 20, 0);
    const { data: live } = await admin
      .from('almog_focus_periods')
      .select('id, status')
      .eq('user_id', userId)
      .in('status', ['proposed', 'active'])
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const willActivate = f.user_agreed;
    const payload = {
      user_id: userId,
      status: willActivate ? ('active' as const) : ('proposed' as const),
      reason: f.reason,
      paused_scope: f.scope,
      started_at: willActivate ? now.toISOString() : null,
      ends_at: endsAt,
      user_confirmed: willActivate,
      source_session_id: sessionId,
    };

    if (live) {
      await admin
        .from('almog_focus_periods')
        .update(payload)
        .eq('id', (live as { id: string }).id);
      result.focus_action = willActivate ? 'activated' : 'updated';
    } else {
      await admin.from('almog_focus_periods').insert(payload);
      result.focus_action = willActivate ? 'activated' : 'proposed';
    }
  }

  // ── תזמון מסירה מדויק לתזכורות קרובות (QStash delayed) ──────────
  // רק לתזכורות בטווח הקרוב; רחוקות יותר נשלחות ע"י ה-cron הרגיל. נכשל בשקט אם
  // QStash לא מוגדר — ה-cron עדיין יתפוס אותן (רק עם איחור של עד ~30 דק').
  if (freshFireAts.length) {
    const nowMs = now.getTime();
    const windowMs = PRECISE_REMINDER_WINDOW_MIN * 60_000;
    const nearUnique = [
      ...new Set(
        freshFireAts.filter((iso) => {
          const ms = new Date(iso).getTime();
          return Number.isFinite(ms) && ms > nowMs && ms <= nowMs + windowMs;
        })
      ),
    ];
    if (nearUnique.length) {
      result.precise_attempts = nearUnique.length;
      const results = await Promise.allSettled(
        nearUnique.map((iso) => schedulePreciseReminderDelivery({ userId, fireAtIso: iso, now }))
      );
      for (const r of results) {
        if (r.status === 'rejected') {
          result.precise_reasons.push(`threw:${String(r.reason).slice(0, 80)}`);
          continue;
        }
        if (r.value.ok) {
          result.precise_scheduled += 1;
        } else {
          result.precise_reasons.push(r.value.reason);
          if (r.value.reason !== 'qstash_token_missing') {
            console.warn('[almog-commitments] precise reminder schedule failed', { reason: r.value.reason });
          }
        }
      }
    }
  }

  return result;
}
