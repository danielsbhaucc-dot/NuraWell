import { selectRotatingWindow } from '@/lib/notifications/rotating-window';
import { withTouchBudgetScope } from '@/lib/notifications/touch-budget-scope';
import { sealProfilePatch } from '@/lib/crypto/pii-seal';
import { decProfileResult } from '@/lib/crypto/pii-fields';
import { decInteractionResult } from '@/lib/crypto/pii-fields';
import { withAiUser } from '@/lib/module-api/agent/lib-ai-usage-meter';
import { insertNotification, israelDayKey } from '@/lib/notifications/deliver';
import { makeDeadline, selectAllPages, type RangeQuery } from '@/lib/notifications/paged-select';
import { fetchLastAiTouch, orderLeastRecentlyTouched } from '@/lib/notifications/least-recently-touched';
import { filterNotifyEligibleUserIds } from '@/lib/notifications/notify-recipients';
import { gateAlmogUserFacingTouch } from '@/lib/notifications/almog-touch-send-gate';
import { NextResponse } from 'next/server';
import { openrouter } from '@/lib/module-api/agent/lib-ai-client';
import { modelSlug } from '@/lib/module-api/agent/lib-ai-models';
import {
  buildCronOpsNotification,
  daysSinceIso,
  decideStaleProfileAction,
  nudgeThresholdDays,
  type CronOpsAction,
} from '@/lib/module-api/agent/lib-ai-cron-ops-action';
import {
  cronOpsNotificationTitle,
  generateCronOpsNotificationBody,
} from '@/lib/module-api/agent/lib-ai-send-cron-ops-notification';
import { buildCrisisCooldownPatch, isAvoidPushActive } from '@/lib/module-api/agent/lib-ai-avoid-push';
import {
  cronOpsShouldUseLlm,
  fetchGhostingSignals,
  type HabitGapSignal,
} from '@/lib/module-api/agent/lib-ai-roller-coaster';
import { type AiUserContext } from '@/lib/module-api/agent/lib-ai-memory';
import { ANALYSIS_PROMPT } from '@/lib/module-api/agent/lib-ai-prompts';
import { authorizeCronRequest } from '@/lib/api/authorize-cron';
import { maybeReturnCronIdleSkip } from '@/lib/api/cron-idle-guard';
import { runMemoryConsolidationBatch } from '@/lib/module-api/agent/lib-ai-memory-consolidation-run-batch';
import { createAdminClient } from '@/lib/supabase/admin';

/** Strip emails/phones/UUIDs before any external LLM. Prefer OpenRouter over DeepSeek for user content. */
function redactTranscriptForExternalAi(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\+?\d[\d\s\-()]{7,}\d/g, '[phone]')
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi,
      '[id]',
    );
}


/** Batch ארוך + memory consolidation — Node לזמן הרצה ארוך יותר מבשרת Vercel Edge */

/** Service-role Supabase client; tables like `ai_interactions` may be absent from generated `Database` types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminDb = any;
const DAY_MS = 24 * 60 * 60 * 1000;

/** ברירת מחדל: תבניות קבועות. LLM רק כש-cronOpsShouldUseLlm מאשר (בעיקר כשיש notes ב-ai_context). ALMOG_CRON_USE_LLM=0 — אפס טוקנים לנודנ׳ים. */
function cronOpsUseLlm(): boolean {
  const v = process.env.ALMOG_CRON_USE_LLM?.trim().toLowerCase();
  return v !== '0' && v !== 'false';
}

async function resolveCronOpsBody(
  admin: AdminDb,
  params: {
    userId: string;
    action: Exclude<CronOpsAction, 'silent'>;
    reason: string;
    daysSinceActive: number;
    daysSinceLastWeight: number | null;
    streakDays: number | null;
    aiContext: Record<string, unknown>;
    fullName: string | null;
    urgency: 'low' | 'medium' | 'high';
    habitGap?: HabitGapSignal | null;
  }
): Promise<{ title: string; body: string; template: boolean }> {
  const useLlm =
    cronOpsUseLlm() &&
    cronOpsShouldUseLlm(params.action, params.urgency, params.aiContext, params.reason);

  if (!useLlm) {
    const draft = buildCronOpsNotification(
      params.action,
      params.fullName,
      params.streakDays,
      params.reason,
      params.daysSinceActive,
      { fluidRestriction: params.aiContext.safety_fluid_restriction === true }
    );
    if (!draft) throw new Error('no_template');
    return { title: draft.title, body: draft.body, template: true };
  }
  try {
    const body = await generateCronOpsNotificationBody(admin, {
      userId: params.userId,
      action: params.action,
      reason: params.reason,
      daysSinceActive: params.daysSinceActive,
      daysSinceLastWeight: params.daysSinceLastWeight,
      streakDays: params.streakDays,
      aiContext: params.aiContext,
      habitGap: params.habitGap ?? null,
    });
    return {
      title: cronOpsNotificationTitle(params.action, params.fullName),
      body,
      template: false,
    };
  } catch (e) {
    const draft = buildCronOpsNotification(
      params.action,
      params.fullName,
      params.streakDays,
      params.reason,
      params.daysSinceActive,
      { fluidRestriction: params.aiContext.safety_fluid_restriction === true }
    );
    if (!draft) throw e;
    console.warn('[cron/master] LLM notify fallback to template', {
      userId: params.userId,
      action: params.action,
      error: e instanceof Error ? e.message : String(e),
    });
    return { title: draft.title, body: draft.body, template: true };
  }
}

const ALLOWED_CONTEXT_PATCH_KEYS = new Set([
  'weakness_pattern',
  'engagement_pattern',
  'tone_notes',
  'commitment_status',
  'fatigue_signal',
  'dropout_risk',
  'current_mood_signal',
  'notes',
  'current_goal',
  'current_focus',
  'pending_focus',
  'struggles',
]);

const ARRAY_CONTEXT_PATCH_KEYS = new Set(['pending_focus', 'struggles']);

const STRING_ARRAY_ITEM_MAX_LEN = 200;
const STRING_ARRAY_MAX_ITEMS = 3;

async function daysSinceLastWeightKg(admin: AdminDb, userId: string): Promise<number | null> {
  const { data, error } = await admin
    .from('user_measurements')
    .select('measured_at')
    .eq('user_id', userId)
    .order('measured_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data?.measured_at) return null;
  return daysSinceIso(data.measured_at as string);
}

function sanitizeStringArrayItem(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.length > STRING_ARRAY_ITEM_MAX_LEN ? t.slice(0, STRING_ARRAY_ITEM_MAX_LEN - 1) + '…' : t;
}

function parseAnalysisJson(raw: string): Partial<AiUserContext> {
  let t = raw.trim();
  if (t.startsWith('```')) {
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  }
  const parsed = JSON.parse(t) as Record<string, unknown>;
  const out: Partial<AiUserContext> = {};
  for (const key of ALLOWED_CONTEXT_PATCH_KEYS) {
    const v = parsed[key];

    if (ARRAY_CONTEXT_PATCH_KEYS.has(key)) {
      if (!Array.isArray(v)) continue;
      const cleaned = v
        .map(sanitizeStringArrayItem)
        .filter((item): item is string => item !== null)
        .slice(0, STRING_ARRAY_MAX_ITEMS);
      if (cleaned.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (out as any)[key] = cleaned;
      }
      continue;
    }

    if (typeof v === 'string' && v.trim()) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (out as any)[key] = v.trim();
      continue;
    }
    if (typeof v === 'boolean') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (out as any)[key] = v;
    }
  }
  return out;
}

/**
 * Candidates by an id-only paged query → notify-eligible → least-recently-touched first → the top `limit`
 * profile rows (decrypted), in that order. Any query error → { rows: null, error } (the phase is skipped).
 */
async function pickLeastRecentlyTouched(
  admin: AdminDb,
  idQuery: () => RangeQuery<{ id: string }>,
  limit: number
): Promise<{ rows: unknown[] | null; error: { message: string } | null }> {
  try {
    const { rows: idRows } = await selectAllPages(idQuery, { maxRows: 20_000, label: 'master candidates' });
    const eligible = await filterNotifyEligibleUserIds(admin, idRows.map((r) => r.id));
    const ordered = orderLeastRecentlyTouched(eligible, await fetchLastAiTouch(admin, eligible)).slice(0, limit);
    if (ordered.length === 0) return { rows: [], error: null };
    const { data, error } = await admin
      .from('profiles')
      .select('id, full_name, last_active_at, ai_context, streak_days')
      .in('id', ordered)
      .then(decProfileResult());
    if (error) return { rows: null, error: { message: error.message } };
    const rank = new Map(ordered.map((id, i) => [id, i]));
    const rows = ((data ?? []) as Array<{ id: string }>).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    return { rows, error: null };
  } catch (e) {
    return { rows: null, error: { message: e instanceof Error ? e.message : String(e) } };
  }
}

async function runMasterCron() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY missing' }, { status: 500 });
  }

  const admin: AdminDb = createAdminClient();
  /**
   * The route's maxDuration is 300s. Leave headroom: no new per-user work after MASTER_DEADLINE_MS (default
   * 240s), heavy maintenance phases only when enough budget remains — a timeout mid-loop used to lose the
   * response and the run's counts entirely.
   */
  const deadline = makeDeadline(Math.max(60_000, Number(process.env.MASTER_DEADLINE_MS) || 240_000));
  let deadlineHit = false;
  const pastDeadline = (phase: string): boolean => {
    if (!deadline.expired()) return false;
    if (!deadlineHit) errors.push(`deadline: stopped at ${phase}`);
    deadlineHit = true;
    return true;
  };

  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const maxAnalysis = Math.min(100, Math.max(1, Number(process.env.CRON_MAX_ANALYSIS_USERS) || 20));
  const maxNudge = Math.min(100, Math.max(1, Number(process.env.CRON_MAX_NUDGE_USERS) || 20));
  const nudgeCooldownHours = Math.max(12, Number(process.env.CRON_NUDGE_COOLDOWN_HOURS) || 48);
  const cooldownIso = new Date(Date.now() - nudgeCooldownHours * 60 * 60 * 1000).toISOString();

  const errors: string[] = [];
  let analyzed = 0;
  let celebrated = 0;
  let churnNotificationsSent = 0;
  const actionCounts: Record<CronOpsAction, number> = {
    silent: 0,
    celebrate: 0,
    micro_win: 0,
    check_in: 0,
    re_engage: 0,
    crisis_reconnect: 0,
  };
  let analysisSkipped = 0;
  let nudgeSkipped = 0;

  // --- 1) Distinct users with ai_interactions in the last 24h → DeepSeek analysis → merge ai_context
  // Paged, newest first, stops as soon as maxAnalysis distinct users are known (was: every row of 24h in one
  // unbounded select, silently cut at PostgREST max-rows). A page error skips the phase (fail closed).
  let analysisUserIds: string[] | null = null;
  try {
    const seen = new Set<string>();
    for (let from = 0; from < 20_000 && seen.size < maxAnalysis; from += 1000) {
      const { data, error } = await admin
        .from('ai_interactions')
        .select('user_id')
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: false })
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as { user_id: string }[];
      for (const r of page) if (r.user_id && seen.size < maxAnalysis) seen.add(r.user_id);
      if (page.length < 1000) break;
    }
    analysisUserIds = [...seen];
  } catch (e) {
    errors.push(`ai_interactions: ${e instanceof Error ? e.message : String(e)}`);
  }

  if (analysisUserIds) {
    const userIds = analysisUserIds;

    for (const userId of userIds) {
      if (pastDeadline('analysis')) break;
      try {
        const { data: lines, error: linesErr } = await admin
          .from('ai_interactions')
          .select('role, content, context_type, created_at')
          .eq('user_id', userId)
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false })
          .limit(40).then(decInteractionResult(userId));

        if (linesErr) throw new Error(linesErr.message);
        const rows = (lines ?? []) as { role: string; content: string; context_type: string | null }[];
        if (rows.length === 0) {
          analysisSkipped++;
          continue;
        }

        const transcript = rows
          .reverse()
          .map((r) => `[${r.role}${r.context_type ? `/${r.context_type}` : ''}] ${r.content}`)
          .join('\n');

        const safeTranscript = redactTranscriptForExternalAi(transcript);
        // Do not send personal transcripts to DeepSeek (CN data residency). OpenRouter + redaction only.
        const completion = await withAiUser(userId, 'notify:master', () =>
          openrouter.chat.completions.create({
            model: modelSlug('dailyAnalysis'),
            temperature: 0.2,
            max_tokens: 900,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: ANALYSIS_PROMPT },
              {
                role: 'user',
                content: `תמליל אינטראקציות (24 שעות אחרונות, מזהים הוסרו):\n\n${safeTranscript}`,
              },
            ],
          }, { timeout: 25_000, maxRetries: 0 }),
        );

        const raw = completion.choices[0]?.message?.content?.trim();
        if (!raw) throw new Error('Empty analysis model output');

        let patch: Partial<AiUserContext>;
        try {
          patch = parseAnalysisJson(raw);
        } catch {
          throw new Error('Invalid JSON from analysis model');
        }

        if (Object.keys(patch).length === 0) {
          analysisSkipped++;
          continue;
        }

        const { data: prof, error: profErr } = await admin
          .from('profiles')
          .select('ai_context')
          .eq('id', userId)
          .single().then(decProfileResult(userId));

        if (profErr) throw new Error(profErr.message);

        const current = ((prof as { ai_context: AiUserContext | null } | null)?.ai_context ??
          {}) as AiUserContext;
        const merged = { ...current, ...patch };

        const { error: upErr } = await admin.from('profiles').update(await sealProfilePatch({ ai_context: merged }, userId)).eq('id', userId);
        if (upErr) throw new Error(upErr.message);
        analyzed++;
      } catch (e) {
        errors.push(`analysis ${userId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  const maxCelebrate = Math.min(30, Math.max(1, Number(process.env.CRON_MAX_CELEBRATE_USERS) || 8));
  const threeDaysAgoIso = new Date(Date.now() - 3 * DAY_MS).toISOString();

  /** a throw here used to abort the whole master run (every later step); now the step is skipped and logged */
  const eligibleOrSkip = (client: typeof admin, ids: string[]) =>
    filterNotifyEligibleUserIds(client, ids).catch((e: unknown) => {
      errors.push(`notify_eligibility: ${e instanceof Error ? e.message : String(e)}`);
      return [] as string[];
    });

  // --- 2a) רצף גבוה + פעילות אחרונה — חגיגה (בלי LLM)
  // candidates (ids only, paged) → least-recently-touched first → full rows for the top maxCelebrate only.
  // Was: limit 8 with no ORDER BY — the same arbitrary 8 users every day.
  const { rows: celebrateRows, error: celErr } = await pickLeastRecentlyTouched(
    admin,
    () =>
      admin
        .from('profiles')
        .select('id')
        .gte('streak_days', 7)
        .gte('last_active_at', threeDaysAgoIso)
        .order('id', { ascending: true }) as unknown as RangeQuery<{ id: string }>,
    maxCelebrate
  );

  if (celErr) {
    errors.push(`profiles celebrate: ${celErr.message}`);
  } else {
    const celebrateEligible = new Set(
      await eligibleOrSkip(
        admin,
        ((celebrateRows ?? []) as Array<{ id: string }>).map((r) => r.id)
      )
    );
    const celebrateProfiles = ((celebrateRows ?? []) as Array<{ id: string }>).filter((r) =>
      celebrateEligible.has(r.id)
    ) as unknown as {
      id: string;
      full_name: string | null;
      last_active_at: string | null;
      ai_context: Record<string, unknown> | null;
      streak_days: number | null;
    }[];

    const { gateAlmogUserFacingTouch, releaseAlmogTouchBudget } = await import('@/lib/notifications/almog-touch-send-gate');
    for (const profile of celebrateProfiles) {
      if (pastDeadline('celebrate')) break;
      const userId = profile.id;
      try {
        if (isAvoidPushActive(profile.ai_context ?? {})) {
          nudgeSkipped++;
          continue;
        }
        // cooldown first: the gate below consumes a unit of today's touch budget
        const { data: recentNudge, error: recentErr } = await admin
          .from('notifications')
          .select('id')
          .eq('user_id', userId)
          .eq('type', 'ai_message')
          .gte('created_at', cooldownIso)
          .limit(1);

        if (recentErr || (recentNudge && (recentNudge as unknown[]).length > 0)) {
          nudgeSkipped++;
          continue;
        }

        /** full user-facing gate: safety pause, opt-out, quiet hours/Shabbat, inactivity fade, 3/day budget */
        if (!(await gateAlmogUserFacingTouch(admin, userId, { respectQuietHours: true })).ok) {
          nudgeSkipped++;
          continue;
        }

        const daysSinceActive = daysSinceIso(profile.last_active_at) ?? 0;
        const weightDays = await daysSinceLastWeightKg(admin, userId);
        const resolved = await resolveCronOpsBody(admin, {
          userId,
          action: 'celebrate',
          reason: 'streak_active_user',
          daysSinceActive,
          daysSinceLastWeight: weightDays,
          streakDays: profile.streak_days,
          aiContext: profile.ai_context ?? {},
          fullName: profile.full_name,
          urgency: 'low',
        });

        const { data: celIns, error: insErr, deduped: celDeduped } = await insertNotification(admin, {
          user_id: userId,
          type: 'ai_message',
          title: resolved.title,
          body: resolved.body,
          icon_emoji: '🌿',
          action_url: '/journey',
          is_read: false,
          is_sent: false,
          send_at: new Date().toISOString(),
          metadata: {
            source: 'cron_ops',
            action: 'celebrate' satisfies CronOpsAction,
            reason: 'streak_active_user',
            urgency: 'low',
            template: resolved.template,
          },
        }, { select: 'id', single: 'maybeSingle', idempotencyKey: `cron_ops:celebrate:${israelDayKey()}` });

        if (celDeduped) {
          await releaseAlmogTouchBudget(admin, userId);
          nudgeSkipped++;
          continue;
        }
        if (insErr) throw new Error(insErr.message);
        const { afterAlmogInAppNotification } = await import(
          '@/lib/notifications/after-almog-insert'
        );
        afterAlmogInAppNotification(userId, resolved.title, resolved.body, {
          notificationId: (celIns as { id?: string } | null)?.id ?? null,
        });
        celebrated++;
        actionCounts.celebrate++;
      } catch (e) {
        errors.push(`celebrate ${userId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  // --- 2b) נידג' לפי החלטת קצין מבצעים — LLM מותאם (fallback לתבנית)
  const twoDaysAgoIso = new Date(Date.now() - 2 * DAY_MS).toISOString();
  // Was: last_active desc limit 20 — only the most recently churned were ever reached, long-churned never.
  // Now: every inactive candidate (ids, paged) ordered by least-recently-touched by Almog.
  const { rows: churnRows, error: stErr } = await pickLeastRecentlyTouched(
    admin,
    () =>
      admin
        .from('profiles')
        .select('id')
        .not('last_active_at', 'is', null)
        .lt('last_active_at', twoDaysAgoIso)
        .order('id', { ascending: true }) as unknown as RangeQuery<{ id: string }>,
    maxNudge
  );

  if (stErr) {
    errors.push(`profiles churn: ${stErr.message}`);
  } else {
    const churnEligible = new Set(
      await eligibleOrSkip(
        admin,
        ((churnRows ?? []) as Array<{ id: string }>).map((r) => r.id)
      )
    );
    const churnProfiles = ((churnRows ?? []) as Array<{ id: string }>).filter((r) =>
      churnEligible.has(r.id)
    ) as unknown as {
      id: string;
      full_name: string | null;
      last_active_at: string | null;
      ai_context: Record<string, unknown> | null;
      streak_days: number | null;
    }[];

    for (const profile of churnProfiles) {
      if (pastDeadline('churn')) break;
      const userId = profile.id;
      try {
        const daysSinceActive = daysSinceIso(profile.last_active_at) ?? 999;
        const weightDays = await daysSinceLastWeightKg(admin, userId);
        const nudgeAfter = nudgeThresholdDays(profile.ai_context ?? {});
        const ghosting = await fetchGhostingSignals(admin, userId, {
          needUnanswered: daysSinceActive >= 2,
          needHabitGap: daysSinceActive <= 14,
        });
        const decision = decideStaleProfileAction({
          daysSinceActive,
          aiContext: profile.ai_context ?? {},
          daysSinceLastWeight: weightDays,
          nudgeAfterDays: nudgeAfter,
          ghosting,
        });

        if (decision.action === 'silent') {
          actionCounts.silent++;
          nudgeSkipped++;
          continue;
        }
        /**
         * unified gate: recipient + prefs + inactivity fade (once/day → once/week) AND Almog's 3-a-day touch cap —
         * a churn nudge used to skip the cap and could be the 4th message of the day (check only; no budget unit).
         */
        const gate = await gateAlmogUserFacingTouch(admin, userId, { respectQuietHours: true, consumeBudget: false });
        if (!gate.ok) {
          actionCounts.silent++;
          nudgeSkipped++;
          continue;
        }

        const { data: recentNudge } = await admin
          .from('notifications')
          .select('id')
          .eq('user_id', userId)
          .eq('type', 'ai_message')
          .gte('created_at', cooldownIso)
          .limit(1);

        if (recentNudge && (recentNudge as unknown[]).length > 0) {
          nudgeSkipped++;
          continue;
        }

        let resolved: { title: string; body: string; template: boolean };
        try {
          resolved = await resolveCronOpsBody(admin, {
            userId,
            action: decision.action,
            reason: decision.reason,
            daysSinceActive,
            daysSinceLastWeight: weightDays,
            streakDays: profile.streak_days,
            aiContext: profile.ai_context ?? {},
            fullName: profile.full_name,
            urgency: decision.urgency,
            habitGap: ghosting.habitGap,
          });
        } catch {
          nudgeSkipped++;
          continue;
        }

        const { data: churnIns, error: insErr, deduped: churnDeduped } = await insertNotification(admin, {
          user_id: userId,
          type: 'ai_message',
          title: resolved.title,
          body: resolved.body,
          icon_emoji: '🌿',
          action_url: '/journey',
          is_read: false,
          is_sent: false,
          send_at: new Date().toISOString(),
          metadata: {
            source: 'cron_ops',
            action: decision.action,
            reason: decision.reason,
            urgency: decision.urgency,
            template: resolved.template,
          },
        }, { select: 'id', single: 'maybeSingle', idempotencyKey: `cron_ops:nudge:${israelDayKey()}` });

        if (churnDeduped) {
          nudgeSkipped++;
          continue;
        }
        if (insErr) throw new Error(insErr.message);
        const { afterAlmogInAppNotification: afterNudge } = await import(
          '@/lib/notifications/after-almog-insert'
        );
        afterNudge(userId, resolved.title, resolved.body, {
          notificationId: (churnIns as { id?: string } | null)?.id ?? null,
        });

        if (decision.action === 'crisis_reconnect') {
          const ctx = (profile.ai_context ?? {}) as Record<string, unknown>;
          const merged = { ...ctx, ...buildCrisisCooldownPatch() };
          const { error: coolErr } = await admin
            .from('profiles')
            .update(await sealProfilePatch({ ai_context: merged }, userId))
            .eq('id', userId);
          if (coolErr) {
            errors.push(`crisis_cooldown ${userId}: ${coolErr.message}`);
          }
        }

        actionCounts[decision.action]++;
        churnNotificationsSent++;
      } catch (e) {
        errors.push(`cron_ops ${userId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /**
   * ==========================================================
   * KICKOFF WATCHDOG — תופס משתמשים שלא קיבלו את ההתראה
   * הראשונה. רץ לפני journey_companion הרגיל כדי שמשתמשים
   * חדשים יקבלו עדיפות. לא מסונן ב-last_active_at — בזה הייתה
   * הבעיה: משתמש שלא נכנס לאפליקציה אחרי האימות לא נמצא.
   * ==========================================================
   */
  let kickoffWatchdogSent = 0;
  let kickoffWatchdogSkipped = 0;
  let kickoffWatchdogFailed = 0;
  try {
    const { fetchKickoffWatchdogCandidates, markKickoffSent, markKickoffSkipped, markKickoffFailed } =
      await import('@/lib/module-api/auth-signup/lib-auth-kickoff-status');
    const { sendKickoffNudgeForUser, checkKickoffEligibility } = await import(
      '@/lib/module-api/reminders/lib-workflows-almog-onboarding-kickoff'
    );

    const watchdogLimit = Math.min(
      30,
      Math.max(5, Number(process.env.CRON_MAX_KICKOFF_WATCHDOG) || 15)
    );
    const candidates = await fetchKickoffWatchdogCandidates(admin, {
      minMinutesSinceOnboarding: 90,
      minMinutesSinceLastAttempt: 60,
      maxAttempts: 5,
      limit: watchdogLimit,
    });

    if (candidates.length > 0) {
      console.info('[cron/master] kickoff_watchdog candidates', { count: candidates.length });
    }

    for (const cand of candidates) {
      if (pastDeadline('kickoff_watchdog')) break;
      const userId = cand.userId;
      try {
        const eligibility = await checkKickoffEligibility(admin, userId);
        if (!eligibility.ok) {
          const skipReasons = new Set([
            'avoid_push_active',
            'journey_complete_or_missing',
            'onboarding_incomplete',
          ]);
          if (skipReasons.has(eligibility.reason)) {
            await markKickoffSkipped(admin, userId, eligibility.reason);
            kickoffWatchdogSkipped++;
          } else {
            await markKickoffFailed(admin, userId, eligibility.reason);
            kickoffWatchdogFailed++;
          }
          continue;
        }

        /** אם השעה לא בחלון 09:00–22:00 — נשאיר ב-pending לסיבוב הבא של ה-cron. */
        if (eligibility.deferUntilIso) {
          await markKickoffFailed(admin, userId, `deferred_until:${eligibility.deferUntilIso}`);
          continue;
        }

        const result = await sendKickoffNudgeForUser(admin, userId);
        if (result.inserted) {
          await markKickoffSent(admin, userId);
          kickoffWatchdogSent++;
        } else {
          await markKickoffFailed(admin, userId, result.reason ?? 'unknown_send_failure');
          kickoffWatchdogFailed++;
        }
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        errors.push(`kickoff_watchdog ${userId}: ${reason}`);
        try {
          await markKickoffFailed(admin, userId, reason);
        } catch {
          /* ignore */
        }
        kickoffWatchdogFailed++;
      }
    }
  } catch (e) {
    errors.push(
      `kickoff_watchdog init: ${e instanceof Error ? e.message : String(e)}`
    );
  }

  let journeyCompanionSent = 0;
  const maxJourneyCompanion = Math.min(
    25,
    Math.max(1, Number(process.env.CRON_MAX_JOURNEY_COMPANION) || 12)
  );
  const thirtyDaysAgoIso = new Date(Date.now() - 30 * DAY_MS).toISOString();
  const checkpointDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });

  /**
   * שאילתה כפולה כדי לא לפספס משתמשים חדשים:
   *   1. משתמשים פעילים ב-30 הימים האחרונים (לפי last_active_at).
   *   2. משתמשים שנרשמו ב-7 הימים האחרונים גם אם last_active_at = null
   *      (פספסו את האפליקציה אבל הם רלוונטיים לחלוטין ל-journey companion).
   */
  const sevenDaysAgoIso = new Date(Date.now() - 7 * DAY_MS).toISOString();
  // rotating windows: an unordered .limit() gave the same ~48 users every run, everyone else never got a turn
  type JourneyCandidateRow = { id: string; full_name: string | null; ai_context: Record<string, unknown> | null; last_active_at: string | null; created_at: string | null };
  const journeyQueryFailed = (e: unknown) => ({ data: null, error: { message: e instanceof Error ? e.message : String(e) } });
  const [journeyActiveRes, journeyNewRes] = await Promise.all([
    selectRotatingWindow<JourneyCandidateRow>(
      ({ op, pivot, limit }) =>
        admin
          .from('profiles')
          .select('id, full_name, ai_context, last_active_at, created_at')
          .eq('onboarding_completed', true)
          .gte('last_active_at', thirtyDaysAgoIso)
          [op]('id', pivot)
          .order('id', { ascending: true })
          .limit(limit)
          .then(decProfileResult()),
      maxJourneyCompanion * 4
    ).catch(journeyQueryFailed),
    selectRotatingWindow<JourneyCandidateRow>(
      ({ op, pivot, limit }) =>
        admin
          .from('profiles')
          .select('id, full_name, ai_context, last_active_at, created_at')
          .eq('onboarding_completed', true)
          .is('last_active_at', null)
          .gte('created_at', sevenDaysAgoIso)
          [op]('id', pivot)
          .order('id', { ascending: true })
          .limit(limit)
          .then(decProfileResult()),
      maxJourneyCompanion * 2
    ).catch(journeyQueryFailed),
  ]);

  const journeyCandidateRowsMap = new Map<
    string,
    {
      id: string;
      full_name: string | null;
      ai_context: Record<string, unknown> | null;
      last_active_at: string | null;
      created_at: string;
    }
  >();
  for (const row of (journeyActiveRes.data ?? []) as Array<{
    id: string;
    full_name: string | null;
    ai_context: Record<string, unknown> | null;
    last_active_at: string | null;
    created_at: string;
  }>) {
    journeyCandidateRowsMap.set(row.id, row);
  }
  for (const row of (journeyNewRes.data ?? []) as Array<{
    id: string;
    full_name: string | null;
    ai_context: Record<string, unknown> | null;
    last_active_at: string | null;
    created_at: string;
  }>) {
    if (!journeyCandidateRowsMap.has(row.id)) {
      journeyCandidateRowsMap.set(row.id, row);
    }
  }
  const journeyCandidateRows = Array.from(journeyCandidateRowsMap.values());
  const jErr = journeyActiveRes.error ?? journeyNewRes.error;

  if (jErr) {
    errors.push(`journey_companion profiles: ${jErr.message}`);
  } else {
    const {
      fetchJourneyCompanionContext,
      gateJourneyCompanionNotify,
      shouldNudgeJourneyCompanion,
      shouldSendFullJourneyCompanion,
    } = await import('@/lib/module-api/reminders/lib-workflows-journey-companion');
    const { sendJourneyCompanionNudge } = await import(
      '@/lib/module-api/reminders/lib-workflows-send-journey-companion-nudge'
    );
    const { sendLifeContextTouch } = await import('@/lib/module-api/agent/lib-ai-life-context');
    const { isAvoidPushActive: avoidPush } = await import('@/lib/module-api/agent/lib-ai-avoid-push');
    const { suppressUnlicensedNudge } = await import('@/lib/central/nudge-license');

    for (const profile of (journeyCandidateRows ?? []) as {
      id: string;
      full_name: string | null;
      ai_context: Record<string, unknown> | null;
      last_active_at: string | null;
      created_at: string;
    }[]) {
      if (journeyCompanionSent >= maxJourneyCompanion) break;
      if (pastDeadline('journey_companion')) break;
      const userId = profile.id;
      try {
        if (await suppressUnlicensedNudge(admin, userId)) continue;
        if (avoidPush(profile.ai_context ?? {})) continue;

        const companion = await fetchJourneyCompanionContext(admin, userId);
        if (!companion || !shouldNudgeJourneyCompanion(companion)) continue;

        const first =
          profile.full_name?.trim().split(/\s+/)[0]?.trim() || 'שם';

        if (companion.lifeContextualDue && companion.lifeContext) {
          const lifeGate = await gateJourneyCompanionNotify(admin, userId, checkpointDate, {
            promiseDue: true,
            minIntervalDays: 0,
          });
          if (lifeGate.ok) {
            const lifeResult = await sendLifeContextTouch(admin, userId, companion.lifeContext);
            if (lifeResult?.inserted) {
              const { afterAlmogInAppNotification } = await import(
                '@/lib/notifications/after-almog-insert'
              );
              afterAlmogInAppNotification(userId, `${first} 🌴`, lifeResult.body, { notificationId: typeof (lifeResult.inserted as { id?: unknown }).id === 'string' ? ((lifeResult.inserted as { id: string }).id) : null });
              journeyCompanionSent++;
            }
          }
          continue;
        }

        if (!shouldSendFullJourneyCompanion(companion)) continue;

        const gate = await gateJourneyCompanionNotify(admin, userId, checkpointDate, {
          promiseDue: companion.followUpDue,
          minIntervalDays: companion.nudgeIntervalDays,
        });
        if (!gate.ok) continue;

        const result = await sendJourneyCompanionNudge(admin, userId, companion);
        if (!result?.inserted) continue;

        if (companion.followUpDue) {
          const { clearJourneyFollowUp } = await import(
            '@/lib/module-api/agent/lib-ai-journey-follow-up-promise'
          );
          await clearJourneyFollowUp(admin, userId);
        }

        const { afterAlmogInAppNotification } = await import(
          '@/lib/notifications/after-almog-insert'
        );
        afterAlmogInAppNotification(userId, `${first} 🌿`, result.body, { notificationId: typeof (result.inserted as { id?: unknown }).id === 'string' ? ((result.inserted as { id: string }).id) : null });
        journeyCompanionSent++;
      } catch (e) {
        errors.push(
          `journey_companion ${userId}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }
  }

  // --- Nightly memory chain (session close → rollups → behaviour patterns) in its own invocation
  let memoryPipelineKick: { ok: boolean; reason?: string } | null = null;
  if (process.env.MEMORY_PIPELINE_KICK_FROM_MASTER?.trim() !== '0') {
    try {
      const { kickCronRouteViaQstash } = await import('@/lib/api/kick-cron-route');
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
      memoryPipelineKick = await kickCronRouteViaQstash('/api/v1/ai/cron/memory-pipeline?full=1', day);
    } catch (e) {
      // ok:false makes the consolidation below run here instead (same as a failed kick)
      memoryPipelineKick = { ok: false, reason: e instanceof Error ? e.message : String(e) };
      errors.push(`memory_pipeline_kick: ${memoryPipelineKick.reason}`);
    }
    console.log('[cron/master] memory_pipeline_kick', JSON.stringify(memoryPipelineKick));
  }

  // --- Memory consolidation — pending_chat_logs → user_insights. The kicked memory-pipeline run
  //     (?full=1) consolidates too, so master does it itself only when that kick failed (no double run).
  let memoryConsolidation: Awaited<ReturnType<typeof runMemoryConsolidationBatch>> | null = null;
  if (process.env.MEMORY_CONSOLIDATION_IN_MASTER?.trim() !== '0' && !memoryPipelineKick?.ok && !pastDeadline('memory_consolidation')) {
    try {
      memoryConsolidation = await runMemoryConsolidationBatch(admin, { now: new Date() });
      console.log(
        '[cron/master] memory_consolidation',
        JSON.stringify({
          users: memoryConsolidation.users_processed,
          logs: memoryConsolidation.logs_processed,
          operations: memoryConsolidation.operations_applied,
          failed_users: memoryConsolidation.failed_users,
        })
      );
    } catch (e) {
      errors.push(
        `memory_consolidation: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }

  // --- PII backfill (idempotent; stops doing work once everything is ciphertext)
  if (process.env.PII_BACKFILL_IN_MASTER?.trim() !== '0' && deadline.remainingMs() > 50_000) {
    try {
      const { backfillDerivedPii } = await import('@/lib/crypto/backfill-derived');
      const { createRawAdminClient } = await import('@/lib/supabase/admin');
      // raw client: must see stored ciphertext, never the wrapper's decrypted view (else enc:v2 would be re-sealed as v1)
      console.log('[cron/master] pii_backfill', JSON.stringify(await backfillDerivedPii(createRawAdminClient() as never, 45_000)));
    } catch (e) {
      errors.push(`pii_backfill: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // --- Field envelope (enc:v2) backfill for tables listed in FIELD_V2_BACKFILL_TABLES (code constant, staged)
  if (deadline.remainingMs() > 35_000) {
    try {
      const { backfillFieldV2, recordBackfillRun } = await import('@/lib/security/field-backfill');
      const t0 = Date.now();
      const fb = await backfillFieldV2(30_000);
      console.log('[cron/master] field_v2_backfill', JSON.stringify(fb));
      await recordBackfillRun('master', Date.now() - t0, fb);
    } catch (e) {
      errors.push(`field_v2_backfill: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // --- Guide companion — סריקה יומית של מדריכים (Llama 4 / Groq)
  let guideCompanion: Awaited<ReturnType<typeof import('@/lib/module-api/reminders/lib-workflows-guide-companion-cron').runGuideCompanionBatch>> | null = null;
  if (process.env.GUIDE_COMPANION_IN_MASTER?.trim() !== '0') {
    try {
      const { runGuideCompanionBatch } = await import(
        '@/lib/module-api/reminders/lib-workflows-guide-companion-cron'
      );
      guideCompanion = await runGuideCompanionBatch(admin);
      console.log('[cron/master] guide_companion', JSON.stringify(guideCompanion));
    } catch (e) {
      errors.push(`guide_companion: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  try {
    const { dispatchSecurityEvents } = await import('@/lib/ops/security-events');
    await dispatchSecurityEvents(admin);
  } catch (e) {
    errors.push(`security_events: ${e instanceof Error ? e.message : String(e)}`);
  }

  try {
    const { runAnomalyAlerts } = await import('@/lib/logging/anomaly-alerts');
    await runAnomalyAlerts(admin);
  } catch (e) {
    errors.push(`anomaly_alerts: ${e instanceof Error ? e.message : String(e)}`);
  }

  try {
    const { runCronHealthAlerts } = await import('@/lib/notifications/cron-health-alerts');
    await runCronHealthAlerts(admin);
  } catch (e) {
    errors.push(`cron_health_alerts: ${e instanceof Error ? e.message : String(e)}`);
  }

  /** chat_perf_timings retention (no pg_cron on this project): keep 30 days */
  try {
    await admin
      .from('chat_perf_timings')
      .delete()
      .lt('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString());
    await admin
      .from('error_events')
      .delete()
      .lt('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString());
    // לוג משלוחים — 90 יום; רשומות אבטחה — 24 חודשים (תקנות אבטחת מידע 2017, תקנה 10)
    await admin.from('delivery_log').delete().lt('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString());
    await admin.from('admin_audit_log').delete().eq('method', 'SECURITY').lt('created_at', new Date(Date.now() - 730 * 86_400_000).toISOString());
    // מזעור נתונים: תור חילוץ ההתחייבויות שכבר עובד — 7 ימים
    await admin
      .from('pending_almog_commitment_jobs')
      .delete()
      .eq('processed', true)
      .lt('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString());
  } catch (e) {
    errors.push(`perf_retention: ${e instanceof Error ? e.message : String(e)}`);
  }

  /** Data retention (migration 000160): batched deletes + ai_usage monthly rollup; logs to admin_audit_log */
  let retention: unknown = null;
  try {
    const { data, error } = await admin.rpc('run_data_retention', { p_batch: 5000 });
    if (error) throw new Error(error.message);
    retention = data;
  } catch (e) {
    errors.push(`data_retention: ${e instanceof Error ? e.message : String(e)}`);
  }

  let taskLadder: unknown = null;
  try {
    const { runTaskLadderMonitorBatch } = await import('@/lib/module-api/journey/lib-tasks-monitor-job');
    taskLadder = await runTaskLadderMonitorBatch(admin);
  } catch (e) {
    errors.push(`task_ladder: ${e instanceof Error ? e.message : String(e)}`);
  }

  /** Nightly notification phrasing sweep: free lint + cheap LLM editor only for flagged rows */
  let notifyQuality: unknown = null;
  try {
    const { runNotifyQualitySweep } = await import('@/lib/notifications/jobs/notify-quality-sweep');
    notifyQuality = await runNotifyQualitySweep(admin);
  } catch (e) {
    errors.push(`notify_quality: ${e instanceof Error ? e.message : String(e)}`);
  }

  let billing: unknown = null;
  try {
    const { runBillingRetention } = await import('@/lib/module-api/billing/lib-billing-retention-job');
    billing = await runBillingRetention(admin);
  } catch (e) {
    errors.push(`billing: ${e instanceof Error ? e.message : String(e)}`);
  }

  return NextResponse.json({
    ok: true,
    task_ladder: taskLadder,
    billing,
    notify_quality: notifyQuality,
    retention,
    window_hours: 24,
    analyzed,
    analysis_skipped: analysisSkipped,
    celebrated,
    journey_companion_sent: journeyCompanionSent,
    kickoff_watchdog: {
      sent: kickoffWatchdogSent,
      skipped: kickoffWatchdogSkipped,
      failed: kickoffWatchdogFailed,
    },
    memory_consolidation: memoryConsolidation,
    memory_pipeline_kick: memoryPipelineKick,
    memory_pipeline_kick_ok: memoryPipelineKick ? (memoryPipelineKick.ok ? 1 : 0) : -1,
    guide_companion: guideCompanion,
    notifications_sent:
      celebrated + churnNotificationsSent + journeyCompanionSent + kickoffWatchdogSent,
    action_counts: actionCounts,
    nudge_skipped: nudgeSkipped,
    errors: errors.length ? errors : undefined,
  });
}

/**
 * POST בלבד.
 * GET נסגר במכוון: הוא יכול להתבצע מ-prefetch של דפדפן, CDN warmup, monitoring,
 * או ניווט שגוי, ולגרום לכתיבת אלפי notifications + קריאת DeepSeek בעלות.
 * Upstash QStash Schedules ממילא שולח POST (ראו docs/CRON_SCHEDULES_SETUP.md).
 */
export async function handleGet(request: Request) {
  /** GET runs the same job behind the same cron auth (handlePost → authorizeCronRequest): some
   *  Upstash schedules are plain URL calls (GET), and a 405 here meant the job silently never ran.
   *  An unauthenticated prefetch/monitor GET is still rejected by the auth check. */
  return handlePost(request);
}

export async function handlePost(request: Request) {
  const denied = await authorizeCronRequest(request);
  if (denied) return denied;

  const idleSkip = await maybeReturnCronIdleSkip(request, createAdminClient(), 'master');
  if (idleSkip) return idleSkip;

  // touch-budget units taken by the celebrate / churn steps are given back for users who got nothing
  return withTouchBudgetScope(() => runMasterCron());
}
