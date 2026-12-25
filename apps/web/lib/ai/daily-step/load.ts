import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { decProfileResult } from '@/lib/crypto/pii-fields';
import { getPlan, israelDateKey, type PlanTask } from '@/lib/module-api/journey/lib-tasks';
import { taskSignalsFromEvents } from '../agent/brain-core';
import type { SosMemorySnippet } from '../guardian/sos-memory';
import { isDailyAvailabilityLowToday, type AiUserContext } from '../memory';
import { DEFAULT_MENTORSHIP_STRATEGY } from '../mentorship/schema';
import type { MentorshipStrategyRow } from '../mentorship/persist-strategy';
import { hasPlaceholderCorruption } from '../safety/memory-text-guard';
import { normalizeHebrewDashes } from '../../text/hebrew-dashes';
import { bestPartFromTitle, parseDailyStepMemory, pickDailyStep, weekOfAnswers, type DailyStepTarget, type DailyStepView } from './core';

/** stable_key: "step:<stepId>:<taskId>" / "almog:<assignmentId>"; anything else completes on the plan row itself. */
export function targetFromStableKey(stableKey: string, assignmentId: string): DailyStepTarget {
  const [source, id, ...rest] = stableKey.split(':');
  if (source === 'step' && id && rest.length) return { type: 'journey', stepId: id, taskId: rest.join(':') };
  if (source === 'almog' && id) return { type: 'almog', assignmentId: id };
  return { type: 'plan', assignmentId };
}

/** The one extra read home needs besides the plan: the encrypted working memory. */
export async function loadDailyStepInputs(admin: SupabaseClient, userId: string): Promise<{ plan: PlanTask[]; aiContext: AiUserContext | null }> {
  const [plan, { data }] = await Promise.all([
    getPlan(admin, userId),
    admin.from('profiles').select('ai_context').eq('id', userId).maybeSingle().then(decProfileResult(userId)),
  ]);
  return { plan, aiContext: (data as { ai_context: AiUserContext | null } | null)?.ai_context ?? null };
}

const isOccasional = (t: PlanTask) => t.definition.schedule === 'weekly' || t.definition.schedule === 'one_time';

/** A weekly or one-time task already done on an earlier day this week is not today's step. Done today still counts as closed. */
function finishedForNow(t: PlanTask, todayKey: string): boolean {
  return isOccasional(t) && t.doneToday === 0 && (t.recentDoneDays ?? []).some((d) => d < todayKey && Date.parse(todayKey) - Date.parse(d) < 7 * 86_400_000);
}

export function buildDailyStep(p: {
  plan: PlanTask[];
  aiContext: AiUserContext | null;
  weakestTime: string | null;
  sosMemory: SosMemorySnippet[];
  strategy: MentorshipStrategyRow;
  now?: Date;
}): DailyStepView {
  const now = p.now ?? new Date();
  const todayKey = israelDateKey(now);
  const usable = (t: string | null | undefined): t is string => Boolean(t?.trim()) && !hasPlaceholderCorruption(t);
  const helped = p.sosMemory.find((m) => (m.outcome === 'helped' || m.outcome === 'resolved') && usable(m.strategy));
  const memory = parseDailyStepMemory(p.aiContext?.daily_step);
  const step = pickDailyStep({
    todayKey,
    now,
    tasks: p.plan
      .filter((t) => t.status === 'accepted' && usable(t.level.title) && !finishedForNow(t, todayKey))
      .map((t) => ({
        assignmentId: t.id,
        title: t.level.title,
        isMain: t.is_main,
        doneToday: t.doneToday,
        targetToday: t.targetToday,
        streakDays: t.streakDays,
        // only a daily habit can "miss" days
        missedRecentDays: isOccasional(t) ? 0 : taskSignalsFromEvents(t.recentDoneDays ?? [], todayKey, t.accepted_at ? israelDateKey(new Date(t.accepted_at)) : null).missedRecentDays,
        canStepDown: t.canStepDown,
        bestPart: bestPartFromTitle(t.level.title),
        target: targetFromStableKey(t.definition.stable_key, t.id),
      })),
    memory,
    weakestTime: p.weakestTime,
    lowDay: isDailyAvailabilityLowToday(p.aiContext?.daily_availability, now),
    helped: helped ? { text: helped.strategy, taskTitle: helped.task_title } : null,
    strategy: usable(p.strategy.next_best_action)
      ? { text: p.strategy.next_best_action, updatedAt: p.strategy.updated_at, isDefault: p.strategy.next_best_action === DEFAULT_MENTORSHIP_STRATEGY.next_best_action }
      : null,
  });
  return {
    ...step,
    title: normalizeHebrewDashes(step.title),
    week: weekOfAnswers(memory, todayKey, new Set(p.plan.flatMap((t) => t.recentDoneDays ?? []))),
    topStreak: Math.max(0, ...p.plan.map((t) => t.streakDays)),
  };
}
