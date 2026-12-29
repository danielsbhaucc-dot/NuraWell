/**
 * 🧠 Almog agent brain — the background cycle (I/O). Pure rules live in brain-core.ts.
 *
 * Per user: build the whole-state snapshot → cheap skip rules (no LLM) → one LLM decision → execute the actions
 * through actions.ts (each logged with undo) → at most one proactive message through the shared send gate
 * (3 touches a day, quiet hours, Shabbat, crisis pause, prefs). The message tells the user what Almog did.
 *
 * Batch: rotates over onboarded, notify-eligible users by profiles.agent_cycle_at (oldest first).
 */

import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { decProfileResult } from '@/lib/crypto/pii-fields';
import { getPlan, israelDateKey, type PlanTask } from '@/lib/module-api/journey/lib-tasks';
import { israelParts } from '@/lib/module-api/reminders/lib-ai-almog-commitments-time';
import { daysBetween, fetchTrueLastActiveByUser } from '@/lib/module-api/reminders/lib-workflows-habit-checkpoint-batch';
import { filterNotifyEligibleUserIds } from '@/lib/module-api/notifications/lib-notifications-notify-recipients';
import { gateAlmogUserFacingTouch, withTouchBudgetScope } from '@/lib/module-api/notifications/lib-notifications-almog-touch-send-gate';
import { insertNotification } from '@/lib/module-api/notifications/lib-notifications-deliver';
import { afterAlmogInAppNotification } from '@/lib/module-api/notifications/lib-notifications-after-almog-insert';
import { validateNotifyText } from '@/lib/module-api/notifications/lib-notifications-validate-notify-text';
import { notifySafetyFromContext } from '@/lib/module-api/notifications/lib-notifications-notify-safety';
import { firstNameFromFull } from '@/lib/module-api/auth-signup/lib-onboarding-profile-summary-rows';
import { groq, AI_MODELS } from '../client';
import { parseLlmJsonObject } from '../parse-llm-json';
import { isAvoidPushActive } from '../avoid-push';
import { getAlmogPushTier } from '../life-context';
import { coachingStyleFromContext } from '../almog-coaching-style';
import { dailyStepForAlmog } from '../daily-step/core';
import { fetchTodayAlmogTouches } from '../almog-notify-day-context';
import { decInteractionResult } from '@/lib/crypto/pii-fields';
import { calendarQuietReason } from '@/lib/time/hebrew-calendar';
import { countAgentActionsSince, listAgentActions, recordAgentAction } from './action-log';
import { agentAddTask, agentChangeTaskLevel, agentScheduleReminder, formatIsraelWhen, type AgentActionResult } from './actions';
import {
  AGENT_BRAIN_SYSTEM,
  agentCycleSkipReason,
  formatAgentSnapshot,
  hebrewAgo,
  sanitizeAgentDecision,
  taskSignalsFromEvents,
  type AgentCycleSkipReason,
  type AgentDecision,
  type AgentSnapshot,
  type SnapshotTask,
} from './brain-core';

export const ALMOG_AGENT_SOURCE = 'almog_agent';
const WEEKDAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const STYLE_HE: Record<string, string> = { warm_friend: 'חבר חם', gentle: 'עדין ורך', direct: 'ישיר ותכליתי' };

type ProfileRow = {
  id: string;
  full_name: string | null;
  main_goal: string | null;
  ai_context: Record<string, unknown> | null;
  gender?: string | null;
  notify_paused_until: string | null;
  pending_ai_proposal: unknown;
  agent_cycle_at: string | null;
};

const PROFILE_COLS = 'id, full_name, gender, main_goal, ai_context, notify_paused_until, pending_ai_proposal, agent_cycle_at';

function asText(v: unknown, max = 160): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

function israelDayStartIso(now: Date): string {
  const p = israelParts(now);
  // midnight Israel ≈ now − (h:m) — good enough for a daily cap
  return new Date(now.getTime() - (p.hour * 60 + p.minute) * 60_000).toISOString();
}

async function buildSnapshot(
  admin: SupabaseClient,
  profile: ProfileRow,
  lastActiveIso: string | null,
  now: Date
): Promise<{ snapshot: AgentSnapshot; plan: PlanTask[] }> {
  const ctx = (profile.ai_context ?? {}) as Record<string, unknown>;
  const userId = profile.id;
  const todayKey = israelDateKey(now);
  const sinceKey = israelDateKey(new Date(now.getTime() - 7 * 86_400_000));

  const [plan, touches, actions, actionsToday, reminders, blockers, lastChat, events] = await Promise.all([
    getPlan(admin, userId, now).catch(() => [] as PlanTask[]),
    fetchTodayAlmogTouches(admin, userId, now).catch(() => []),
    listAgentActions(admin, userId, 12).catch(() => []),
    countAgentActionsSince(admin, userId, israelDayStartIso(now)).catch(() => 0),
    admin
      .from('scheduled_reminders')
      .select('fire_at, body')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .lte('fire_at', new Date(now.getTime() + 48 * 3_600_000).toISOString())
      .order('fire_at', { ascending: true })
      .limit(6),
    admin
      .from('almog_blockers')
      .select('description, strategy')
      .eq('user_id', userId)
      .eq('status', 'open')
      .order('identified_at', { ascending: false })
      .limit(3),
    admin
      .from('ai_interactions')
      .select('role, content, created_at')
      .eq('user_id', userId)
      .in('role', ['user', 'assistant'])
      .gte('created_at', new Date(now.getTime() - 4 * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(6)
      .then(decInteractionResult(userId)),
    admin
      .from('task_events')
      .select('assignment_id, kind, date_key')
      .eq('user_id', userId)
      .in('kind', ['done', 'partial'])
      .gte('date_key', sinceKey)
      .limit(500),
  ]);

  const doneByAsg = new Map<string, string[]>();
  for (const e of (events.data ?? []) as Array<{ assignment_id: string; date_key: string | null }>) {
    if (!e.date_key) continue;
    const list = doneByAsg.get(e.assignment_id) ?? [];
    list.push(e.date_key);
    doneByAsg.set(e.assignment_id, list);
  }

  const accepted = plan.filter((t) => t.status === 'accepted');
  const tasks: SnapshotTask[] = accepted.map((t) => {
    const acceptedKey = t.accepted_at ? israelDateKey(new Date(t.accepted_at)) : null;
    const sig = taskSignalsFromEvents(doneByAsg.get(t.id) ?? [], todayKey, acceptedKey);
    return {
      title: t.level.title,
      isMain: t.is_main,
      doneToday: t.doneToday,
      targetToday: t.targetToday,
      streakDays: t.streakDays,
      missedRecentDays: sig.missedRecentDays,
      daysSinceDone: sig.daysSinceDone,
      canStepDown: t.canStepDown,
      canStepUp: t.canStepUp,
      successDaysAtLevel: t.successDaysAtLevel,
      levelChangedHoursAgo: t.last_level_change_at ? (now.getTime() - Date.parse(t.last_level_change_at)) / 3_600_000 : null,
    };
  });

  const p = israelParts(now);
  const convo = ((lastChat.data ?? []) as Array<{ role: string; content: string | null; created_at: string }>).filter(
    (r) => typeof r.content === 'string' && r.content.trim() && !r.content.startsWith('enc:')
  );
  const lastChatIso = convo.find((r) => r.role === 'user')?.created_at ?? null;
  const recentConversation = convo
    .slice(0, 4)
    .reverse()
    .map((r) => ({
      who: r.role === 'user' ? ('user' as const) : ('almog' as const),
      ago: hebrewAgo(r.created_at, now),
      text: r.content!.replace(/\s+/g, ' ').trim().slice(0, r.role === 'user' ? 220 : 160),
    }));
  const g = profile.gender;
  const lastCycleAt = profile.agent_cycle_at;
  const pausedUntil = profile.notify_paused_until ? Date.parse(profile.notify_paused_until) : NaN;
  const paused =
    isAvoidPushActive(ctx) ||
    getAlmogPushTier(ctx) === 'minimal' ||
    (Number.isFinite(pausedUntil) && pausedUntil > now.getTime());

  const snapshot: AgentSnapshot = {
    firstName: firstNameFromFull(profile.full_name) || null,
    gender: g === 'female' ? 'female' : g === 'male' ? 'male' : null,
    recentConversation,
    israelHour: p.hour,
    israelNowLocal: `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`,
    weekdayHe: `יום ${WEEKDAYS_HE[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()]}`,
    daysSinceActive: Math.min(999, daysBetween(lastActiveIso, now)),
    minutesSinceUserChat: lastChatIso ? Math.max(0, Math.round((now.getTime() - Date.parse(lastChatIso)) / 60_000)) : null,
    hoursSinceLastCycle: lastCycleAt ? (now.getTime() - Date.parse(lastCycleAt)) / 3_600_000 : null,
    touchesToday: touches.length,
    lastTouchText: touches.length ? touches[touches.length - 1]!.bodySnippet : null,
    agentActionsToday: actionsToday,
    paused,
    calendarQuiet: calendarQuietReason(now) !== null,
    mainGoal: asText(profile.main_goal),
    currentFocus: asText(ctx.current_focus),
    mainBlocker: asText(ctx.main_blocker),
    mood: ctx.current_mood_signal === 'unknown' ? null : asText(ctx.current_mood_signal, 60),
    dailyStep: dailyStepForAlmog(ctx.daily_step, todayKey),
    coachingStyle: STYLE_HE[coachingStyleFromContext(ctx)] ?? null,
    plan: tasks,
    pendingReminders: ((reminders.data ?? []) as Array<{ fire_at: string; body: string | null }>).map((r) => ({
      whenLocal: formatIsraelWhen(r.fire_at, now),
      text: (r.body ?? '').slice(0, 120),
    })),
    openBlockers: ((blockers.data ?? []) as Array<{ description: string; strategy: string | null }>).map((b) => ({
      description: b.description.slice(0, 160),
      strategy: b.strategy ? b.strategy.slice(0, 160) : null,
    })),
    recentAgentActions: actions
      .filter((a) => now.getTime() - Date.parse(a.created_at) < 72 * 3_600_000)
      .map((a) => ({ ago: hebrewAgo(a.created_at, now), summary: a.summary, status: a.status })),
    hasOpenProposal: Boolean(profile.pending_ai_proposal),
    safety: notifySafetyFromContext(ctx),
  };
  return { snapshot, plan };
}

async function decide(snapshot: AgentSnapshot): Promise<{ decision: AgentDecision; model: string } | null> {
  const model = AI_MODELS.background_groq_strong;
  try {
    const completion = await groq.chat.completions.create({
      model,
      temperature: 0.3,
      max_tokens: 700,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: AGENT_BRAIN_SYSTEM },
        { role: 'user', content: formatAgentSnapshot(snapshot) },
      ],
    }, { timeout: 30_000 });
    const parsed = parseLlmJsonObject(completion.choices[0]?.message?.content ?? '');
    if (!parsed) return null;
    return { decision: sanitizeAgentDecision(parsed, snapshot), model };
  } catch (err) {
    console.warn('[almog-agent] decision LLM failed', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export type AgentCycleResult = {
  userId: string;
  skipped?: AgentCycleSkipReason | 'llm_failed';
  observation?: string;
  actions: Array<{ type: string; ok: boolean; summary?: string; reason?: string }>;
  messaged: boolean;
  messageSkip?: string;
};

/** One agent cycle for one user. dryRun decides but writes / sends nothing. */
export async function runAgentCycleForUser(
  admin: SupabaseClient,
  profile: ProfileRow,
  opts: { now?: Date; dryRun?: boolean; lastActiveIso?: string | null; force?: boolean } = {}
): Promise<AgentCycleResult> {
  const now = opts.now ?? new Date();
  const userId = profile.id;
  const { snapshot, plan } = await buildSnapshot(admin, profile, opts.lastActiveIso ?? null, now);
  const result: AgentCycleResult = { userId, actions: [], messaged: false };

  const skip = opts.force ? (snapshot.paused ? 'paused' : null) : agentCycleSkipReason(snapshot);
  if (skip) {
    result.skipped = skip;
    // a cooldown/in-conversation skip doesn't push the rotation; everything else does (no rescan every tick)
    if (!opts.dryRun && skip !== 'cooldown' && skip !== 'in_conversation') {
      await admin.from('profiles').update({ agent_cycle_at: now.toISOString() }).eq('id', userId);
    }
    return result;
  }

  const decided = await decide(snapshot);
  if (!opts.dryRun) await admin.from('profiles').update({ agent_cycle_at: now.toISOString() }).eq('id', userId);
  if (!decided) {
    result.skipped = 'llm_failed';
    return result;
  }
  const { decision } = decided;
  result.observation = decision.observation;

  if (opts.dryRun) {
    result.actions = decision.actions.map((a) => ({ type: a.type, ok: true, summary: JSON.stringify(a) }));
    result.messaged = Boolean(decision.message);
    return result;
  }

  const cycleId = randomUUID();
  const done: string[] = [];
  for (const a of decision.actions) {
    let r: AgentActionResult;
    switch (a.type) {
      case 'add_task':
        r = await agentAddTask(admin, { userId, title: a.title, easier: a.easier ?? null, reason: a.reason, origin: 'agent_cycle', cycleId, plan });
        break;
      case 'change_task_level':
        r = await agentChangeTaskLevel(admin, { userId, taskHint: a.task, direction: a.direction, reason: a.reason, origin: 'agent_cycle', cycleId, plan });
        break;
      case 'schedule_followup':
      case 'schedule_reminder':
        r = await agentScheduleReminder(admin, {
          userId,
          kind: a.type === 'schedule_followup' ? 'followup' : 'reminder',
          text: a.text,
          when: { israel_local: a.israel_local },
          reason: a.reason,
          origin: 'agent_cycle',
          cycleId,
          now,
        });
        break;
    }
    result.actions.push(r.ok ? { type: a.type, ok: true, summary: r.summary } : { type: a.type, ok: false, reason: r.reason });
    if (r.ok && !r.duplicate) done.push(r.summary);
  }

  // the message was written before the actions ran: if any of them failed or turned out to exist already, it may
  // describe something that did not happen → a coach never says he did what he didn't; silence instead
  const allHappened = done.length === decision.actions.length;
  if (decision.message && allHappened) {
    const sent = await sendAgentMessage(admin, { userId, firstName: snapshot.firstName, gender: snapshot.gender, message: decision.message, cycleId, now, actionSummaries: done });
    result.messaged = sent.ok;
    if (!sent.ok) result.messageSkip = sent.reason;
  }
  return result;
}

async function sendAgentMessage(
  admin: SupabaseClient,
  p: { userId: string; firstName: string | null; gender: AgentSnapshot['gender']; message: { title: string; body: string }; cycleId: string; now: Date; actionSummaries: string[] }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const body = validateNotifyText(p.message.body, { maxChars: 220, minChars: 8, firstName: p.firstName, gender: p.gender ?? 'other' });
  if (!body.ok) return { ok: false, reason: `invalid_body:${body.reason}` };
  // the sender is the title — a message from a person, not a labelled notification
  const titleText = 'אלמוג';

  return withTouchBudgetScope(async () => {
    const gate = await gateAlmogUserFacingTouch(admin, p.userId, { respectQuietHours: true, now: p.now });
    if (!gate.ok) return { ok: false as const, reason: gate.reason };
    const { data, error, deduped } = await insertNotification<{ id: string }>(
      admin,
      {
        user_id: p.userId,
        type: 'ai_message',
        title: titleText,
        body: body.text,
        // expects_reply → the card shows "השב לאלמוג"; no settings link — a coach's text is a conversation, not a report
        action_url: '/home',
        is_read: false,
        is_sent: false,
        send_at: p.now.toISOString(),
        metadata: { source: ALMOG_AGENT_SOURCE, mentor: 'almog', expects_reply: true, agent_cycle_id: p.cycleId },
      },
      { select: 'id', single: 'single', idempotencyKey: `almog_agent:${p.cycleId}` }
    );
    if (deduped) return { ok: false as const, reason: 'deduped' };
    if (error || !data) return { ok: false as const, reason: 'insert_failed' };
    afterAlmogInAppNotification(p.userId, titleText, body.text, { notificationId: data.id });
    await recordAgentAction(admin, {
      userId: p.userId,
      kind: 'send_message',
      origin: 'agent_cycle',
      summary: `כתבתי לך: "${body.text}"`,
      undo: { kind: 'send_message', notification_id: data.id },
      reversible: false,
      cycleId: p.cycleId,
    });
    return { ok: true as const };
  });
}

export type AgentBatchResult = {
  ok: boolean;
  scanned: number;
  ran: number;
  acted: number;
  actions: number;
  messaged: number;
  skipped: Record<string, number>;
  errors: string[];
  sample: AgentCycleResult[];
};

export const AGENT_CYCLE_MAX_USERS_DEFAULT = 120;

/** The cron batch: oldest agent_cycle_at first, small concurrency. */
export async function runAgentCycleBatch(
  admin: SupabaseClient,
  opts: { now?: Date; dryRun?: boolean; limit?: number } = {}
): Promise<AgentBatchResult> {
  const now = opts.now ?? new Date();
  const cap = Math.min(400, Math.max(1, opts.limit ?? (Number(process.env.CRON_MAX_AGENT_CYCLES) || AGENT_CYCLE_MAX_USERS_DEFAULT)));
  const out: AgentBatchResult = { ok: true, scanned: 0, ran: 0, acted: 0, actions: 0, messaged: 0, skipped: {}, errors: [], sample: [] };
  // Shabbat / Yom Tov: nobody gets a cycle — skip the scan itself
  if (calendarQuietReason(now)) return { ...out, skipped: { shabbat_or_holiday: 1 } };

  const { data, error } = await admin
    .from('profiles')
    .select(PROFILE_COLS)
    .eq('onboarding_completed', true)
    .order('agent_cycle_at', { ascending: true, nullsFirst: true })
    .limit(cap)
    .then(decProfileResult());
  if (error) return { ...out, ok: false, errors: [`scan_failed:${error.message}`] };

  const scanned = (data ?? []) as ProfileRow[];
  const eligible = new Set(await filterNotifyEligibleUserIds(admin, scanned.map((p) => p.id)));
  const profiles = scanned.filter((p) => eligible.has(p.id));
  // ineligible accounts (tests, admins, opted out) move to the back of the rotation — otherwise they stay first
  // forever (nulls first) and, once there are `cap` of them, the agent never reaches a real user
  const ineligible = scanned.filter((p) => !eligible.has(p.id)).map((p) => p.id);
  if (!opts.dryRun && ineligible.length) {
    await admin.from('profiles').update({ agent_cycle_at: now.toISOString() }).in('id', ineligible);
  }
  out.scanned = profiles.length;
  const lastActive = await fetchTrueLastActiveByUser(admin, profiles.map((p) => p.id), now).catch(() => new Map<string, string | null>());

  const concurrency = 4;
  for (let i = 0; i < profiles.length; i += concurrency) {
    const batch = profiles.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map((profile) =>
        runAgentCycleForUser(admin, profile, { now, dryRun: opts.dryRun, lastActiveIso: lastActive.get(profile.id) ?? null }).catch((e) => {
          out.errors.push(`${profile.id.slice(0, 8)}: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        })
      )
    );
    for (const r of results) {
      if (!r) continue;
      if (r.skipped) {
        out.skipped[r.skipped] = (out.skipped[r.skipped] ?? 0) + 1;
        continue;
      }
      out.ran += 1;
      const okActions = r.actions.filter((a) => a.ok).length;
      out.actions += okActions;
      if (okActions) out.acted += 1;
      if (r.messaged) out.messaged += 1;
      if (out.sample.length < 8) out.sample.push({ ...r, userId: r.userId.slice(0, 8) });
    }
  }
  out.errors = out.errors.slice(0, 20);
  out.ok = out.errors.length === 0 || out.ran > 0;
  return out;
}

/** Single user, on demand (ops / tests): same cycle, skip rules except safety bypassed with force. */
export async function runAgentCycleForUserId(
  admin: SupabaseClient,
  userId: string,
  opts: { now?: Date; dryRun?: boolean; force?: boolean } = {}
): Promise<AgentCycleResult | null> {
  const { data } = await admin.from('profiles').select(PROFILE_COLS).eq('id', userId).maybeSingle().then(decProfileResult(userId));
  if (!data) return null;
  const now = opts.now ?? new Date();
  const lastActive = await fetchTrueLastActiveByUser(admin, [userId], now).catch(() => new Map<string, string | null>());
  return runAgentCycleForUser(admin, data as ProfileRow, { ...opts, now, lastActiveIso: lastActive.get(userId) ?? null });
}
