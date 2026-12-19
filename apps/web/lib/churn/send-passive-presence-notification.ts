import { withTouchBudgetScope } from '@/lib/module-api/notifications/lib-notifications-touch-budget-scope';
import { decProfileResult } from '@/lib/crypto/pii-fields';
import { withAiUser } from '@/lib/module-api/agent/lib-ai-usage-meter';
/**
 * send-passive-presence-notification.ts
 * -------------------------------------
 * שליחת נוכחות פסיבית (14+ / churned) דרך LLM — תוכן מותאם אישית במקום templates.
 */

import { insertNotification, israelDayKey } from '@/lib/module-api/notifications/lib-notifications-deliver';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_MODELS } from '@/lib/module-api/agent/lib-ai-client';
import { completeEmpathyNotifyBody } from '@/lib/module-api/agent/lib-ai-empathy-notify-completion';
import { fetchNotifyUserProfile } from '@/lib/module-api/agent/lib-ai-notify-user-profile';
import { genderFromInstruction } from '@/lib/module-api/notifications/lib-notifications-notify-hebrew-lint';
import { ALMOG_NOTIFY_MAX_OUTPUT_TOKENS } from '@/lib/module-api/agent/lib-ai-prompts';
import {
  gateAlmogUserFacingTouch,
  releaseAlmogTouchBudget,
} from '@/lib/module-api/notifications/lib-notifications-almog-touch-send-gate';
import {
  daysBetween,
  fetchTrueLastActiveByUser,
  isActivityLookupIncomplete,
} from '../workflows/habit-checkpoint-batch';
import {
  goalToHebrew,
  obstacleToHebrew,
} from './reengagement-prompt-blocks';
import {
  buildPassivePresenceSystemPrompt,
  type PassivePresencePromptInput,
} from './passive-presence-llm';
import type { PassiveKind } from './passive-presence-batch';
import { churnTouchCode, logChurnTouch } from './log-touch';
import type { PassiveTrigger } from './israeli-holidays';

const WEEKDAY_HE = [
  'יום ראשון',
  'יום שני',
  'יום שלישי',
  'יום רביעי',
  'יום חמישי',
  'יום שישי',
  'שבת',
];

async function fetchRecentPassiveBodies(
  admin: SupabaseClient,
  userId: string,
  limit = 2
): Promise<string[]> {
  const sinceIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await admin
    .from('notifications')
    .select('body, metadata')
    .eq('user_id', userId)
    .eq('type', 'ai_message')
    .gte('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(20);

  if (!Array.isArray(data)) return [];
  const bodies: string[] = [];
  for (const row of data as Array<{ body?: string; metadata?: Record<string, unknown> | null }>) {
    const source = typeof row.metadata?.source === 'string' ? row.metadata.source : '';
    if (source === 'almog_passive_presence' && typeof row.body === 'string') {
      const t = row.body.trim();
      if (t) bodies.push(t);
    }
    if (bodies.length >= limit) break;
  }
  return bodies;
}

async function fetchPassiveUserContext(
  admin: SupabaseClient,
  userId: string
): Promise<{
  mainGoal: string | null;
  mainObstacle: string | null;
  stepTitle: string | null;
  stationTitle: string | null;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: profile } = await admin
    .from('profiles')
    .select('main_goal, main_obstacle, main_obstacle_detail')
    .eq('id', userId)
    .maybeSingle().then(decProfileResult(userId));

  const row = profile as {
    main_goal?: string | null;
    main_obstacle?: string | null;
    main_obstacle_detail?: string | null;
  } | null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: progressRows } = await admin
    .from('journey_progress')
    .select(
      `
      updated_at,
      is_completed,
      journey_steps ( title, journey_stations ( title ) )
    `
    )
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(5);

  let stepTitle: string | null = null;
  let stationTitle: string | null = null;

  if (Array.isArray(progressRows)) {
    for (const pr of progressRows as Array<{
      is_completed?: boolean | null;
      journey_steps?: {
        title?: string | null;
        journey_stations?: unknown;
      } | null;
    }>) {
      if (pr.is_completed) continue;
      const js = pr.journey_steps;
      if (!js) continue;
      stepTitle = js.title?.trim() ?? null;
      const stations = js.journey_stations;
      if (Array.isArray(stations) && stations[0] && typeof stations[0] === 'object') {
        const t = (stations[0] as { title?: string }).title;
        stationTitle = typeof t === 'string' ? t : null;
      } else if (stations && typeof stations === 'object' && 'title' in stations) {
        const t = (stations as { title?: unknown }).title;
        stationTitle = typeof t === 'string' ? t : null;
      }
      break;
    }
  }

  return {
    mainGoal: goalToHebrew(row?.main_goal),
    mainObstacle: obstacleToHebrew(row?.main_obstacle, row?.main_obstacle_detail),
    stepTitle,
    stationTitle,
  };
}

/** a touch-budget unit taken by the gate is given back if this send ends without an insert */
export const sendPassivePresenceNotification: typeof sendPassivePresenceNotificationUnscoped = (...args) => withTouchBudgetScope(() => sendPassivePresenceNotificationUnscoped(...args));

async function sendPassivePresenceNotificationUnscoped(
  admin: SupabaseClient,
  params: {
    userId: string;
    kind: PassiveKind;
    trigger: PassiveTrigger | null;
    now?: Date;
  }
): Promise<{ body: string; inserted: Record<string, unknown> | null } | null> {
  const now = params.now ?? new Date();
  const userId = params.userId;

  // presence נספר בתקרת 3 מגעים ביום — לא חריג שמציף.
  const touchGate = await gateAlmogUserFacingTouch(admin, userId, { respectQuietHours: true });
  if (!touchGate.ok) return null;

  const [{ firstName, genderInstruction }, lastActiveMap, userCtx, recentBodies] =
    await Promise.all([
      fetchNotifyUserProfile(admin, userId),
      fetchTrueLastActiveByUser(admin, [userId], now),
      fetchPassiveUserContext(admin, userId),
      fetchRecentPassiveBodies(admin, userId),
    ]);

  if (isActivityLookupIncomplete(lastActiveMap)) return null;
  const daysSinceLastActive = daysBetween(lastActiveMap.get(userId) ?? null, now);

  const ilFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const ilParts = ilFormatter.formatToParts(now);
  const hour = ilParts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = ilParts.find((p) => p.type === 'minute')?.value ?? '00';
  const timeHHMM = `${hour}:${minute}`;
  const ilDow = now.toLocaleDateString('en-US', {
    timeZone: 'Asia/Jerusalem',
    weekday: 'short',
  });
  const dowMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekdayName = WEEKDAY_HE[dowMap[ilDow] ?? 0];

  const promptInput: PassivePresencePromptInput = {
    firstName,
    genderInstruction,
    kind: params.kind,
    trigger: params.trigger,
    daysSinceLastActive: Number.isFinite(daysSinceLastActive)
      ? Math.min(3650, daysSinceLastActive)
      : 3650,
    mainGoal: userCtx.mainGoal,
    mainObstacle: userCtx.mainObstacle,
    stepTitle: userCtx.stepTitle,
    stationTitle: userCtx.stationTitle,
    weekdayName,
    timeHHMM,
    recentBodies,
  };

  const systemPrompt = buildPassivePresenceSystemPrompt(promptInput);

  const body = await withAiUser(userId, 'notify:passive-presence', () => completeEmpathyNotifyBody({
    label: 'passive_presence',
    temperature: 0.82,
    presencePenalty: 0.45,
    frequencyPenalty: 0.5,
    maxTokens: ALMOG_NOTIFY_MAX_OUTPUT_TOKENS,
    recipientFirstName: firstName,
    recipientGender: genderFromInstruction(genderInstruction),
    userId,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `שם המשתמש: ${firstName}\nהזמן: ${weekdayName}, ${timeHHMM}.\nסוג מגע: ${params.kind}${params.trigger ? ` (${params.trigger})` : ''}.\nימים בלי פעילות: ${promptInput.daysSinceLastActive}.`,
      },
    ],
  }));

  const title = `${firstName} 🌿`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: inserted, error, deduped } = await insertNotification(admin, {
      user_id: userId,
      type: 'ai_message',
      title,
      body,
      icon_emoji: '🌿',
      action_url: '/journey',
      is_read: false,
      is_sent: false,
      send_at: now.toISOString(),
      metadata: {
        source: 'almog_passive_presence',
        expects_reply: false,
        passive_kind: params.kind,
        passive_trigger: params.trigger ?? null,
        template: false,
        model: AI_MODELS.empathy,
        mentor: 'almog',
        days_since_last_active: promptInput.daysSinceLastActive,
        llm_decision: 'passive_presence_llm',
      },
    }, {
      select: 'id, user_id, type, title, archived_at, is_read, is_sent, created_at',
      single: 'single',
      /** at most one passive-presence touch per user per Israel day, whatever the batch / retry does */
      idempotencyKey: `passive_presence:${israelDayKey(now)}`,
    });

  if (deduped) {
    await releaseAlmogTouchBudget(admin, userId, now);
    return null;
  }
  if (error) throw new Error(error.message);

  await logChurnTouch(admin, {
    userId,
    touch: churnTouchCode('passive', params.kind),
    daysInactive: promptInput.daysSinceLastActive,
    notificationId: (inserted as { id?: string } | null)?.id ?? null,
  });

  return { body, inserted: inserted as Record<string, unknown> | null };
}
