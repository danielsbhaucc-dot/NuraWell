/**
 * 🤖 Almog agent — the actions Almog can take for a user, each logged with undo data.
 *
 * Single place for "Almog did X": the chat tools (chat-tools.ts), the background agent cycle (brain.ts) and the
 * auto-applied proposals all call these. Every executor:
 *   1. dedupes against the plan / open reminders (never the same task twice),
 *   2. writes through the existing single sources (almog_assignments → plan mirror, scheduled_reminders, ladder),
 *   3. records one almog_agent_actions row with what is needed to undo it.
 */

import { calendarQuietReason } from '@/lib/time/hebrew-calendar';
import type { SupabaseClient } from '@supabase/supabase-js';
import { changeTaskLevel, getPlan, israelDateKey, type PlanTask } from '@/lib/module-api/journey/lib-tasks';
import { reminderDedupeKey, titlesAreSimilar } from '@/lib/module-api/reminders/lib-ai-almog-commitments-persist';
import { normalizeTitleKey } from '@/lib/module-api/reminders/lib-ai-almog-commitments-title-similarity';
import { israelParts, israelWallClockToUtcIso } from '@/lib/module-api/reminders/lib-ai-almog-commitments-time';
import { schedulePreciseReminderDelivery } from '@/lib/module-api/reminders/lib-ai-almog-commitments-schedule-precise-reminder';
import {
  claimUndo,
  getAgentAction,
  recordAgentAction,
  releaseUndo,
  type AgentActionOrigin,
  type AgentUndoData,
} from './action-log';

type Admin = SupabaseClient;

export type AgentActionResult =
  | { ok: true; actionId: string | null; summary: string; duplicate?: boolean; detail?: Record<string, unknown> }
  | { ok: false; reason: string };

/** Technical marker on almog_assignments.source_excerpt (what created the task; sealed at rest like any excerpt). */
export const AGENT_TASK_SENTINEL = 'almog_agent';
/** scheduled_reminders.source of reminders the agent scheduled (plain column, migration 000204) */
export const AGENT_REMINDER_SOURCE = 'almog_agent_reminder';

const MAX_REMINDER_DAYS_AHEAD = 14;
const MIN_REMINDER_LEAD_MIN = 2;
/** agent-cycle reminders never land at night: 22:00–07:59 Israel → moved to 08:30 */
const NIGHT_START_HOUR = 22;
const MORNING_HOUR = 8;

// ─────────────────────────────────────────────────────────────────────────────
// Time
// ─────────────────────────────────────────────────────────────────────────────

export type AgentWhen = { in_minutes?: number | null; israel_local?: string | null };

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/;

/**
 * Pure: when to fire. `in_minutes` (relative) wins over `israel_local` ("YYYY-MM-DD HH:MM", Israel wall clock).
 * Clamped to [now+2min, now+14d]. With avoidNight, a time in 22:00–07:59 Israel moves to the next 08:30.
 * null = nothing usable.
 */
export function resolveAgentFireAt(when: AgentWhen, now: Date, opts: { avoidNight?: boolean } = {}): string | null {
  let ms: number | null = null;
  if (typeof when.in_minutes === 'number' && Number.isFinite(when.in_minutes) && when.in_minutes > 0) {
    ms = now.getTime() + Math.round(when.in_minutes) * 60_000;
  } else if (typeof when.israel_local === 'string') {
    const m = LOCAL_RE.exec(when.israel_local.trim());
    if (m) {
      const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h <= 23 && mi <= 59) {
        ms = new Date(israelWallClockToUtcIso(y, mo, d, h, mi)).getTime();
      }
    }
  }
  if (ms === null || !Number.isFinite(ms)) return null;
  const min = now.getTime() + MIN_REMINDER_LEAD_MIN * 60_000;
  const max = now.getTime() + MAX_REMINDER_DAYS_AHEAD * 86_400_000;
  if (ms < min) ms = min;
  if (ms > max) return null;
  if (opts.avoidNight) {
    const p = israelParts(new Date(ms));
    if (p.hour >= NIGHT_START_HOUR || p.hour < MORNING_HOUR) {
      // next morning 08:30 (same calendar day when it's already after midnight)
      const base = p.hour >= NIGHT_START_HOUR ? new Date(ms + 12 * 3_600_000) : new Date(ms);
      const b = israelParts(base);
      ms = new Date(israelWallClockToUtcIso(b.year, b.month, b.day, MORNING_HOUR, 30)).getTime();
    }
    // Shabbat / Yom Tov / memorial day → the first daytime hour after it (Almog's own initiative never lands there)
    for (let i = 0; i < 96 && calendarQuietReason(new Date(ms)); i += 1) ms += 3_600_000;
    const q = israelParts(new Date(ms));
    if (q.hour >= NIGHT_START_HOUR || q.hour < MORNING_HOUR) {
      const base = q.hour >= NIGHT_START_HOUR ? new Date(ms + 12 * 3_600_000) : new Date(ms);
      const b = israelParts(base);
      ms = new Date(israelWallClockToUtcIso(b.year, b.month, b.day, MORNING_HOUR, 30)).getTime();
    }
  }
  return new Date(ms).toISOString();
}

/** Pure: short Hebrew "when" for summaries ("היום ב-18:30", "מחר ב-08:30", "ב-24/12 ב-09:00"). */
export function formatIsraelWhen(iso: string, now: Date): string {
  const p = israelParts(new Date(iso));
  const hm = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  const today = israelDateKey(now);
  const tomorrow = israelDateKey(new Date(now.getTime() + 86_400_000));
  const key = israelDateKey(new Date(iso));
  if (key === today) return `היום ב-${hm}`;
  if (key === tomorrow) return `מחר ב-${hm}`;
  return `ב-${p.day}/${p.month} ב-${hm}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// add_task
// ─────────────────────────────────────────────────────────────────────────────

function cleanTitle(t: string): string {
  return t.replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** a one-step-easier variant, so "קשה לי" / the ladder monitor / the agent can ease a task Almog gave */
export function almogTaskLadder(title: string, easier?: string | null): Array<{ level: number; title: string; times_per_day: number }> {
  const e = cleanTitle(easier ?? '');
  const easy = e.length >= 4 && e !== title ? e : `גרסה קטנה: ${title}`.slice(0, 120);
  return [
    { level: -1, title: easy, times_per_day: 1 },
    { level: 0, title, times_per_day: 1 },
  ];
}

type AlmogRow = { id: string; title: string; detail: string | null; schedule: string | null; related_step_id: string | null; status: string };
const ALMOG_ROW_COLS = 'id, title, detail, schedule, related_step_id, status';

/**
 * Make an almog_assignments row visible in the plan (task_definitions + user_task_assignments): almog_assignments
 * has no INSERT→plan trigger, so every path that gives the user a task must call this (chat, agent, blockers
 * coach, SOS ease). Idempotent: an existing plan row is reused and re-accepted if it was archived.
 */
export async function mirrorAlmogAssignmentToPlan(
  admin: Admin,
  userId: string,
  a: { id: string; title: string; detail?: string | null; schedule?: string | null; related_step_id?: string | null; easier?: string | null },
  eventSource: 'almog_auto' | 'chat' = 'almog_auto'
): Promise<string | null> {
  const key = `almog:${a.id}`;
  const nowIso = new Date().toISOString();
  const { data: def } = await admin
    .from('task_definitions')
    .upsert(
      {
        stable_key: key,
        source: 'almog',
        source_ref: a.id,
        owner_user_id: userId,
        step_id: a.related_step_id ?? null,
        habit_key: key,
        title: a.title,
        description: a.detail ?? null,
        schedule: a.schedule ?? null,
        times_per_day: 1,
        ladder: almogTaskLadder(a.title, a.easier),
        floor_level: -1,
        max_level: 0,
        created_by: 'almog',
        updated_at: nowIso,
      },
      { onConflict: 'stable_key' }
    )
    .select('id')
    .single();
  if (!def?.id) return null;
  const { data: existing } = await admin
    .from('user_task_assignments')
    .select('id, status')
    .eq('user_id', userId)
    .eq('definition_id', def.id)
    .maybeSingle();
  if (existing?.id) {
    if (existing.status !== 'accepted' && existing.status !== 'paused') {
      await admin.from('user_task_assignments').update({ status: 'accepted', accepted_at: nowIso, updated_at: nowIso }).eq('id', existing.id);
    }
    return existing.id as string;
  }
  const { data: asg } = await admin
    .from('user_task_assignments')
    .insert({ user_id: userId, definition_id: def.id, status: 'accepted', is_main: false, accepted_at: nowIso, offered_at: nowIso, legacy_ref: a.id })
    .select('id, status')
    .single();
  // uta_set_dedupe_key (000212) archives a new row that repeats an accepted one → not in the plan
  if (!asg?.id || asg.status !== 'accepted') return null;
  await admin.from('task_events').insert({
    user_id: userId,
    assignment_id: asg.id,
    definition_id: def.id,
    kind: 'accepted',
    date_key: israelDateKey(),
    source: eventSource,
  });
  return asg.id as string;
}

/**
 * Add an agreed habit/task to the user's plan. Shared by the chat confirm card (sentinel 'chat_card_confirm'),
 * the chat tool and the background agent (sentinel 'almog_agent').
 *
 *  1. similar to an accepted plan task → duplicate (nothing written).
 *  2. the same task was given before (same dedupe key, any status — dropped / completed / undone) → that row is
 *     re-activated. The unique (user_id, dedupe_key) index ignores status, so a fresh insert would fail and the
 *     user used to be told "already in your plan" while it was not.
 *  3. a similar ACTIVE Almog row that never reached the plan (blockers coach / SOS micro-step) → reused.
 *  4. otherwise a new almog_assignments row.
 * Then mirrored into the plan by id, with a one-step-easier level.
 */
export async function addHabitToPlan(
  admin: Admin,
  params: {
    userId: string;
    title: string;
    reason: string;
    sessionId?: string | null;
    schedule?: 'daily' | 'weekly' | 'one_time';
    detail?: string | null;
    dueAtIso?: string | null;
    easier?: string | null;
    sentinel: 'chat_card_confirm' | typeof AGENT_TASK_SENTINEL;
    plan?: PlanTask[];
  }
): Promise<{ ok: true; duplicate: boolean; existingTitle?: string; almogAssignmentId: string | null; inPlan: boolean } | { ok: false; reason: string }> {
  const title = cleanTitle(params.title);
  if (title.length < 4) return { ok: false, reason: 'title_too_short' };
  const userId = params.userId;
  const plan = params.plan ?? (await getPlan(admin, userId).catch(() => [] as PlanTask[]));
  const existing = plan.find((t) => t.status === 'accepted' && titlesAreSimilar(title, t.level.title, 0.72));
  if (existing) return { ok: true, duplicate: true, existingTitle: existing.level.title, almogAssignmentId: null, inPlan: true };

  const schedule = params.schedule ?? 'daily';
  const key = normalizeTitleKey(title);
  const nowIso = new Date().toISOString();

  const findSimilarActive = async (): Promise<AlmogRow | null> => {
    const { data } = await admin.from('almog_assignments').select(ALMOG_ROW_COLS).eq('user_id', userId).eq('status', 'active').limit(80);
    const rows = (data ?? []) as AlmogRow[];
    return rows.find((r) => titlesAreSimilar(r.title, title, 0.72)) ?? null;
  };

  let row: AlmogRow | null = null;
  const { data: same, error: sameErr } = await admin
    .from('almog_assignments')
    .select(ALMOG_ROW_COLS)
    .eq('user_id', userId)
    .eq('dedupe_key', key)
    .maybeSingle();
  if (sameErr) return { ok: false, reason: 'write_failed' };
  if (same) {
    row = same as AlmogRow;
    if (row.status !== 'active') {
      const { error } = await admin
        .from('almog_assignments')
        .update({ status: 'active', given_at: nowIso, schedule, reason: params.reason.slice(0, 280), due_at: params.dueAtIso ?? null })
        .eq('id', row.id);
      if (error) return { ok: false, reason: 'write_failed' };
      row = { ...row, status: 'active', schedule };
    }
  } else {
    row = await findSimilarActive();
    if (!row) {
      const { data: inserted, error } = await admin
        .from('almog_assignments')
        .insert({
          user_id: userId,
          title,
          reason: params.reason.slice(0, 280),
          detail: params.detail ?? null,
          status: 'active',
          schedule,
          given_at: nowIso,
          due_at: params.dueAtIso ?? null,
          source_session_id: params.sessionId ?? null,
          dedupe_key: key,
          created_by: 'almog',
          metadata: { added_by: params.sentinel },
        })
        .select(ALMOG_ROW_COLS)
        .single();
      // 23505: raced in, or the DB semantic guard (000108/000212) found a similar active row → reuse that row
      if (error?.code === '23505') row = await findSimilarActive();
      else if (error || !inserted) return { ok: false, reason: 'write_failed' };
      else row = inserted as AlmogRow;
    }
  }
  if (!row) return { ok: false, reason: 'write_failed' };

  const asgId = await mirrorAlmogAssignmentToPlan(
    admin,
    userId,
    { ...row, easier: params.easier ?? null },
    params.sentinel === AGENT_TASK_SENTINEL ? 'almog_auto' : 'chat'
  ).catch(() => null);
  if (!asgId) {
    // the plan refused it (its own dedupe found the same accepted task under another wording) → say so truthfully
    const fresh = await getPlan(admin, userId).catch(() => [] as PlanTask[]);
    const twin = fresh.find((t) => t.status === 'accepted' && t.definition?.stable_key === `almog:${row!.id}`);
    if (twin) return { ok: true, duplicate: false, almogAssignmentId: row.id, inPlan: true };
    return { ok: false, reason: 'plan_write_failed' };
  }
  return { ok: true, duplicate: false, almogAssignmentId: row.id, inPlan: true };
}

export async function agentAddTask(
  admin: Admin,
  params: {
    userId: string;
    title: string;
    reason: string;
    origin: AgentActionOrigin;
    sessionId?: string | null;
    cycleId?: string | null;
    plan?: PlanTask[];
    schedule?: 'daily' | 'weekly' | 'one_time';
    detail?: string | null;
    dueAtIso?: string | null;
    easier?: string | null;
  }
): Promise<AgentActionResult> {
  const r = await addHabitToPlan(admin, { ...params, sentinel: AGENT_TASK_SENTINEL });
  if (!r.ok) return r;
  if (r.duplicate) {
    return { ok: true, actionId: null, duplicate: true, summary: `"${r.existingTitle ?? cleanTitle(params.title)}" כבר אצלך בתוכנית` };
  }
  const summary = `הכנסתי לך לתוכנית את "${cleanTitle(params.title)}"`;
  const actionId = await recordAgentAction(admin, {
    userId: params.userId,
    kind: 'add_task',
    origin: params.origin,
    summary,
    reason: params.reason,
    undo: r.almogAssignmentId ? { kind: 'add_task', almog_assignment_id: r.almogAssignmentId } : null,
    cycleId: params.cycleId,
  });
  return { ok: true, actionId, summary };
}

// ─────────────────────────────────────────────────────────────────────────────
// schedule_reminder / schedule_followup
// ─────────────────────────────────────────────────────────────────────────────

export async function agentScheduleReminder(
  admin: Admin,
  params: {
    userId: string;
    kind: 'reminder' | 'followup';
    /** what the push says, in Almog's voice (Hebrew) */
    text: string;
    when: AgentWhen;
    reason: string;
    origin: AgentActionOrigin;
    sessionId?: string | null;
    cycleId?: string | null;
    now?: Date;
  }
): Promise<AgentActionResult> {
  const now = params.now ?? new Date();
  const text = params.text.replace(/\s+/g, ' ').trim().slice(0, 220);
  if (text.length < 4) return { ok: false, reason: 'text_too_short' };
  // the user asked for the time in chat → keep it; the agent picking a time on its own never pings at night
  const fireAt = resolveAgentFireAt(params.when, now, { avoidNight: params.origin !== 'chat' });
  if (!fireAt) return { ok: false, reason: 'bad_time' };

  // same text within ±45 minutes already pending → don't double up
  const { data: open } = await admin
    .from('scheduled_reminders')
    .select('id, fire_at, body')
    .eq('user_id', params.userId)
    .eq('status', 'pending')
    .gte('fire_at', new Date(new Date(fireAt).getTime() - 45 * 60_000).toISOString())
    .lte('fire_at', new Date(new Date(fireAt).getTime() + 45 * 60_000).toISOString())
    .limit(10);
  const dup = ((open ?? []) as Array<{ body: string | null }>).find((r) => r.body && titlesAreSimilar(r.body, text, 0.72));
  if (dup) return { ok: true, actionId: null, duplicate: true, summary: 'כבר קבענו את זה לאותה שעה' };

  // same key scheme as the commitments writer → the extractor's copy of this promise collapses onto this row
  const baseKey = reminderDedupeKey(text, fireAt);
  const dedupeKey = params.kind === 'followup' ? `fu|${baseKey}` : baseKey;
  const { data: row, error } = await admin
    .from('scheduled_reminders')
    .insert({
      user_id: params.userId,
      fire_at: fireAt,
      kind: params.kind,
      // a person's message has no "reminder" label — the push reads like a text from Almog
      title: 'אלמוג',
      body: text,
      status: 'pending',
      dedupe_key: dedupeKey,
      source_session_id: params.sessionId ?? null,
      // plain column (metadata is sealed): lets the commitments extractor skip a reminder the agent already scheduled
      // from the same chat turn. Not in metadata.source, so the sent notification keeps 'almog_scheduled_reminder'.
      source: AGENT_REMINDER_SOURCE,
      metadata: { agent_origin: params.origin },
    })
    .select('id')
    .single();
  if (error?.code === '23505') return { ok: true, actionId: null, duplicate: true, summary: 'כבר קבענו את זה לאותה שעה' };
  if (error || !row) return { ok: false, reason: 'write_failed' };

  // near reminders (≤25 min) get a precise QStash delivery; the 30-minute drain catches the rest
  await schedulePreciseReminderDelivery({ userId: params.userId, fireAtIso: fireAt, now }).catch(() => null);

  const when = formatIsraelWhen(fireAt, now);
  const summary = params.kind === 'followup' ? `אני אבדוק איתך ${when} — "${text}"` : `אזכיר לך ${when} — "${text}"`;
  const actionId = await recordAgentAction(admin, {
    userId: params.userId,
    kind: params.kind === 'followup' ? 'schedule_followup' : 'schedule_reminder',
    origin: params.origin,
    summary,
    reason: params.reason,
    undo: { kind: params.kind === 'followup' ? 'schedule_followup' : 'schedule_reminder', reminder_id: (row as { id: string }).id },
    cycleId: params.cycleId,
  });
  return { ok: true, actionId, summary, detail: { fire_at: fireAt } };
}

// ─────────────────────────────────────────────────────────────────────────────
// change_task_level
// ─────────────────────────────────────────────────────────────────────────────

/** Pure: which plan task a hint means (title words → main task → the only task). */
export function findPlanTask(plan: PlanTask[], hint: string | null | undefined): PlanTask | null {
  const accepted = plan.filter((t) => t.status === 'accepted');
  const h = (hint ?? '').trim();
  if (h) {
    const hit =
      accepted.find((t) => t.level.title.includes(h) || t.definition.title.includes(h)) ??
      accepted.find((t) => titlesAreSimilar(h, t.level.title, 0.6) || titlesAreSimilar(h, t.definition.title, 0.6));
    if (hit) return hit;
  }
  if (accepted.length === 1) return accepted[0]!;
  return h ? null : (accepted.find((t) => t.is_main) ?? null);
}

export async function agentChangeTaskLevel(
  admin: Admin,
  params: {
    userId: string;
    taskHint: string;
    direction: 'easier' | 'harder';
    reason: string;
    origin: AgentActionOrigin;
    cycleId?: string | null;
    plan?: PlanTask[];
  }
): Promise<AgentActionResult> {
  const plan = params.plan ?? (await getPlan(admin, params.userId));
  const target = findPlanTask(plan, params.taskHint);
  if (!target) return { ok: false, reason: 'task_not_found' };
  // the chat route / ladder monitor may have just moved it — never double-step. In chat the user asked now (2 min
  // window); on its own the agent leaves a task alone for 48h after any level change so a change can show its effect.
  const last = target.history.find((h) => h.kind === 'level_change');
  const settleMs = params.origin === 'chat' ? 120_000 : 48 * 3_600_000;
  if (last && Date.now() - Date.parse(last.occurred_at) < settleMs) {
    return { ok: true, actionId: null, duplicate: true, summary: `כבר שיניתי את "${target.level.title}" לא מזמן` };
  }
  const r = await changeTaskLevel(admin, {
    userId: params.userId,
    assignmentId: target.id,
    direction: params.direction,
    reason: params.reason,
    source: params.origin === 'chat' ? 'chat' : 'almog_auto',
  });
  if (!r.ok) return { ok: false, reason: String(r.reason) };
  const summary =
    params.direction === 'easier'
      ? `עשיתי את זה קצת יותר קל לבינתיים: "${r.level.title}"`
      : `העליתי קצת את הרף: "${r.level.title}"`;
  const actionId = await recordAgentAction(admin, {
    userId: params.userId,
    kind: 'change_task_level',
    origin: params.origin,
    summary,
    reason: params.reason,
    undo: { kind: 'change_task_level', assignment_id: target.id, direction: params.direction },
    cycleId: params.cycleId,
  });
  return { ok: true, actionId, summary, detail: { new_task: r.level.title, level: r.to } };
}

// ─────────────────────────────────────────────────────────────────────────────
// set_goal
// ─────────────────────────────────────────────────────────────────────────────

export async function agentSetGoal(
  admin: Admin,
  params: { userId: string; goal: string; reason: string; origin: AgentActionOrigin; cycleId?: string | null }
): Promise<AgentActionResult> {
  const goal = params.goal.replace(/\s+/g, ' ').trim().slice(0, 160);
  if (goal.length < 4) return { ok: false, reason: 'goal_too_short' };
  const { data: prev } = await admin.from('profiles').select('main_goal').eq('id', params.userId).maybeSingle();
  const previous = ((prev as { main_goal?: string | null } | null)?.main_goal ?? null) || null;
  if (previous && previous.trim() === goal) return { ok: true, actionId: null, duplicate: true, summary: 'זאת כבר המטרה שלך' };
  const { error } = await admin.from('profiles').update({ main_goal: goal }).eq('id', params.userId);
  if (error) return { ok: false, reason: 'write_failed' };
  const summary = `רשמתי שהמטרה שלך עכשיו: "${goal}"`;
  const actionId = await recordAgentAction(admin, {
    userId: params.userId,
    kind: 'set_goal',
    origin: params.origin,
    summary,
    reason: params.reason,
    undo: { kind: 'set_goal', previous_goal: previous },
    cycleId: params.cycleId,
  });
  return { ok: true, actionId, summary };
}

// ─────────────────────────────────────────────────────────────────────────────
// undo
// ─────────────────────────────────────────────────────────────────────────────

export type UndoResult = { ok: true } | { ok: false; reason: 'not_found' | 'not_reversible' | 'already_undone' | 'undo_failed' };

/** Undo one logged action (from settings). Claimed atomically, released again if the reversal fails. */
export async function undoAgentAction(admin: Admin, userId: string, actionId: string): Promise<UndoResult> {
  const action = await getAgentAction(admin, userId, actionId);
  if (!action) return { ok: false, reason: 'not_found' };
  if (!action.reversible) return { ok: false, reason: 'not_reversible' };
  if (action.status !== 'done') return { ok: false, reason: 'already_undone' };
  if (!(await claimUndo(admin, userId, actionId))) return { ok: false, reason: 'already_undone' };
  try {
    const ok = await reverse(admin, userId, action.undo as AgentUndoData);
    if (!ok) {
      await releaseUndo(admin, userId, actionId);
      return { ok: false, reason: 'undo_failed' };
    }
    return { ok: true };
  } catch (err) {
    console.warn('[almog-agent] undo failed', err);
    await releaseUndo(admin, userId, actionId);
    return { ok: false, reason: 'undo_failed' };
  }
}

async function reverse(admin: Admin, userId: string, undo: AgentUndoData): Promise<boolean> {
  switch (undo?.kind) {
    case 'add_task': {
      // dropping the Almog row archives its plan mirror (DB trigger almog_assignment_sync_uta_trg, 000112)
      const { error } = await admin
        .from('almog_assignments')
        .update({ status: 'dropped', updated_at: new Date().toISOString() })
        .eq('id', undo.almog_assignment_id)
        .eq('user_id', userId);
      return !error;
    }
    case 'schedule_reminder':
    case 'schedule_followup': {
      const { error } = await admin
        .from('scheduled_reminders')
        .update({ status: 'cancelled' })
        .eq('id', undo.reminder_id)
        .eq('user_id', userId)
        .eq('status', 'pending');
      return !error;
    }
    case 'change_task_level': {
      const r = await changeTaskLevel(admin, {
        userId,
        assignmentId: undo.assignment_id,
        direction: undo.direction === 'easier' ? 'harder' : 'easier',
        reason: 'ביטול פעולה של אלמוג על ידי המשתמש',
        source: 'user_button',
      });
      return r.ok;
    }
    case 'set_goal': {
      const { error } = await admin.from('profiles').update({ main_goal: undo.previous_goal }).eq('id', userId);
      return !error;
    }
    default:
      return false;
  }
}
