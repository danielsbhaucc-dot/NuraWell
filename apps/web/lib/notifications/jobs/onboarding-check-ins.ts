import { shuffledForCap } from '@/lib/notifications/rotating-window';
import { selectAllPages } from '@/lib/notifications/paged-select';
import { filterNotifyEligibleUserIds } from '@/lib/notifications/notify-recipients';
import { NextResponse } from 'next/server';
import { Client as WorkflowClient } from '@upstash/workflow';
import { isAvoidPushActive } from '@/lib/module-api/agent/lib-ai-avoid-push';
import { authorizeCronRequest } from '@/lib/api/authorize-cron';
import { maybeReturnCronIdleSkip } from '@/lib/api/cron-idle-guard';
import {
  israelDateKey,
  normalizeCheckInTimes,
} from '@/lib/module-api/agent/lib-ai-onboarding-check-in-time';
import { checkInWorkflowRunId, isCheckInDueInTick } from '@/lib/notifications/check-in-tick';
import { createAdminClient } from '@/lib/supabase/admin';
import { workflowPublicBaseUrl } from '@/lib/module-api/reminders/lib-workflows-resolve-workflow-public-url';
import type { DrainRemindersResult } from '@/lib/module-api/reminders/lib-ai-almog-commitments-drain-reminders';
import type { ProcessCommitmentJobsResult } from '@/lib/module-api/reminders/lib-ai-almog-commitments-process-pending-commitment-jobs';
import type { SweepAssignmentsResult } from '@/lib/module-api/reminders/lib-ai-almog-commitments-sweep-assignments';
import type { RunOrchestratorResult } from '@/lib/module-api/agent/lib-ai-orchestrator-run-program-orchestrator';
import type { runRecoveryOrchestrationBatch } from '@/lib/module-api/reminders/lib-ai-almog-commitments-recovery-orchestrator';
// perf: phase modules are imported lazily below — split schedules (?phase=…) only load what they run.


type ProfileRow = {
  id: string;
  ai_check_in_times: unknown;
  ai_context: Record<string, unknown> | null;
};

type PlannedTrigger = {
  userId: string;
  checkInTime: string;
  checkInIndex: number;
  checkpointDate: string;
};

/**
 * ?phase=all|reminders|orchestrator|challenge|checkins
 * מאפשר לפצל schedules ב-Upstash בלי לשנות לוגיקה — פחות spike באותו tick.
 */
type CronPhase = 'all' | 'reminders' | 'orchestrator' | 'challenge' | 'checkins';

function parseCronPhase(raw: string | null): CronPhase {
  const v = (raw ?? 'all').trim().toLowerCase();
  if (v === 'reminders' || v === 'orchestrator' || v === 'challenge' || v === 'checkins') {
    return v;
  }
  return 'all';
}

async function runOnboardingCheckInsCron(request: Request) {
  const url = new URL(request.url);
  const dryRunRaw = url.searchParams.get('dryRun') ?? url.searchParams.get('dry_run');
  const isDryRun = dryRunRaw === '1' || dryRunRaw === 'true';
  const phase = parseCronPhase(url.searchParams.get('phase'));
  const runReminders = phase === 'all' || phase === 'reminders';
  const runOrchestrator = phase === 'all' || phase === 'orchestrator';
  const runChallenge = phase === 'all' || phase === 'challenge';
  const runCheckins = phase === 'all' || phase === 'checkins';

  /**
   * 🔗 איחוד תזמונים: ה-cron הזה כבר רץ כל חצי שעה, אז כאן גם מרוקנים את תור
   * התזכורות של אלמוג (`scheduled_reminders`) — בלי schedule נפרד ב-Upstash.
   * רץ *לפני* בדיקת QSTASH_TOKEN ובתוך try, כדי שהתזכורות יישלחו תמיד, גם אם
   * חלק ה-onboarding (שתלוי ב-QStash Workflows) נכשל/לא מוגדר.
   * ניתן לפצל עם ?phase=reminders|orchestrator|challenge|checkins.
   */
  /** 🧠 the Almog agent cycle rides this tick at 10:30 / 15:30 / 18:30 Israel (own QStash-signed invocation) */
  let almogAgentKick: { started: boolean; key: string | null; reason?: string } | null = null;
  if (phase === 'all' && !isDryRun) {
    try {
      const { runAlmogAgentIfDue } = await import('@/lib/notifications/almog-agent-kick');
      almogAgentKick = await runAlmogAgentIfDue(createAdminClient(), new Date());
      if (almogAgentKick.key) console.log('[onboarding-check-ins] almog-agent', JSON.stringify(almogAgentKick));
    } catch (e) {
      almogAgentKick = { started: false, key: null, reason: e instanceof Error ? e.message : String(e) };
    }
  }

  let assignmentSweep: SweepAssignmentsResult | { error: string } | null = null;
  let commitmentJobs: ProcessCommitmentJobsResult | { error: string } | null = null;
  let almogReminders: DrainRemindersResult | { error: string } | null = null;

  if (runReminders) {
    const [{ sweepStaleAssignments }, { processPendingAlmogCommitmentJobs }, { drainAlmogReminders }] =
      await Promise.all([
        import('@/lib/module-api/reminders/lib-ai-almog-commitments-sweep-assignments'),
        import('@/lib/module-api/reminders/lib-ai-almog-commitments-process-pending-commitment-jobs'),
        import('@/lib/module-api/reminders/lib-ai-almog-commitments-drain-reminders'),
      ]);
    try {
      assignmentSweep = await sweepStaleAssignments(createAdminClient(), { dryRun: isDryRun });
    } catch (e) {
      assignmentSweep = { error: e instanceof Error ? e.message : String(e) };
    }

    try {
      commitmentJobs = isDryRun
        ? { claimed: 0, processed: 0, failed: 0 }
        : await processPendingAlmogCommitmentJobs(createAdminClient(), { limit: 20 });
    } catch (e) {
      commitmentJobs = { error: e instanceof Error ? e.message : String(e) };
    }

    try {
      almogReminders = await drainAlmogReminders(createAdminClient(), { dryRun: isDryRun });
    } catch (e) {
      almogReminders = { error: e instanceof Error ? e.message : String(e) };
    }
  }

  let orchestrator: RunOrchestratorResult | { error: string } | null = null;
  let recoveryOrchestration: Awaited<ReturnType<typeof runRecoveryOrchestrationBatch>> | {
    error: string;
  } | null = null;

  if (runOrchestrator) {
    try {
      const adminForOrch = createAdminClient();
      /** בלי משתמשים onboarded — אין מה לסרוק (pre-launch / DB ריק). */
      const { count: onboardedCount, error: onboardedErr } = await adminForOrch
        .from('profiles')
        .select('*', { count: 'exact', head: true })
        .eq('onboarding_completed', true);
      if (onboardedErr) {
        orchestrator = { error: onboardedErr.message };
      } else if ((onboardedCount ?? 0) === 0) {
        orchestrator = {
          enabled: true,
          scanned: 0,
          processed: 0,
          emitted: 0,
          by_state: { ready_to_advance: 0, maintaining: 0, struggling: 0 },
          errors: [],
          sample: [],
        };
        recoveryOrchestration = {
          processed: 0,
          total_inquiries: 0,
          total_plans: 0,
          total_graduated: 0,
          total_no_reply: 0,
          total_follow_ups: 0,
          errors: [],
        };
      } else {
        const { runProgramOrchestrator } = await import('@/lib/module-api/agent/lib-ai-orchestrator-run-program-orchestrator');
        orchestrator = await runProgramOrchestrator(adminForOrch, { dryRun: isDryRun });
        try {
          const { runRecoveryOrchestrationBatch } = await import(
            '@/lib/module-api/reminders/lib-ai-almog-commitments-recovery-orchestrator'
          );
          recoveryOrchestration = await runRecoveryOrchestrationBatch(adminForOrch, {
            dryRun: isDryRun,
          });
        } catch (e) {
          recoveryOrchestration = { error: e instanceof Error ? e.message : String(e) };
        }
      }
    } catch (e) {
      orchestrator = { error: e instanceof Error ? e.message : String(e) };
    }
  }

  let challengeHourly: Awaited<
    ReturnType<typeof import('@/lib/module-api/journey/lib-challenge-run-challenge-hourly').runChallengeHourlyReminders>
  > | { error: string } | null = null;

  if (runChallenge) {
    try {
      const { runChallengeHourlyReminders } = await import('@/lib/module-api/journey/lib-challenge-run-challenge-hourly');
      challengeHourly = await runChallengeHourlyReminders(createAdminClient(), { dryRun: isDryRun });
      console.log('[onboarding-check-ins] challenge_hourly', JSON.stringify(challengeHourly));
    } catch (e) {
      challengeHourly = { error: e instanceof Error ? e.message : String(e) };
    }
  }

  if (!runCheckins) {
    return NextResponse.json({
      ok: true,
      phase,
      skipped_checkins: true,
      almog_reminders: almogReminders,
      assignment_sweep: assignmentSweep,
      commitment_jobs: commitmentJobs,
      orchestrator,
      almog_agent_kick: almogAgentKick,
      recovery_orchestration: recoveryOrchestration,
      challenge_hourly: challengeHourly,
    });
  }

  const token = process.env.QSTASH_TOKEN?.trim();
  if (!token && !isDryRun) {
    return NextResponse.json(
      { error: 'חסר QSTASH_TOKEN', almog_reminders: almogReminders },
      { status: 500 }
    );
  }

  const windowRaw = url.searchParams.get('window_minutes');
  const windowMinutes = Math.min(45, Math.max(15, Number(windowRaw) || 30));

  const admin = createAdminClient();
  const now = new Date();
  const checkpointDate = israelDateKey(now);

  // cost: no ai_system_prompt (large text) in the scan — the workflow loads it for the users it runs for.
  // Paged (PostgREST max-rows would silently cut a .limit(5000) at 1000); any page error fails the run.
  let rows: ProfileRow[];
  try {
    ({ rows } = await selectAllPages<ProfileRow>(
      () =>
        admin
          .from('profiles')
          .select('id, ai_check_in_times, ai_context')
          .eq('onboarding_completed', true)
          .not('ai_check_in_times', 'is', null)
          // no ai_system_prompt filter: the check-in workflow does not use it, and habit-checkpoints already
          // skips every user with personal times, so a user without a prompt used to get nothing from either job
          .order('id', { ascending: true }) as unknown as import('@/lib/notifications/paged-select').RangeQuery<ProfileRow>,
      { maxRows: 20_000, label: 'profiles check-in scan' }
    ));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }

  const planned: PlannedTrigger[] = [];

  for (const row of rows) {
    const ctx = row.ai_context;
    if (isAvoidPushActive(ctx)) continue;

    const times = normalizeCheckInTimes(row.ai_check_in_times);
    if (times.length === 0) continue;

    times.forEach((checkInTime, checkInIndex) => {
      // window_minutes = the schedule's tick: each slot belongs to exactly one tick (±tick/2, half-open)
      if (isCheckInDueInTick(checkInTime, now, windowMinutes)) {
        planned.push({
          userId: row.id,
          checkInTime,
          checkInIndex,
          checkpointDate,
        });
      }
    });
  }

  /** admins מסוננים (אלא אם opt-in). ה-prompt עצמו נטען בתוך ה-workflow (לא עובר ב-QStash / בזיכרון כאן). */
  if (planned.length > 0) {
    const dueIds = new Set(await filterNotifyEligibleUserIds(admin, [...new Set(planned.map((p) => p.userId))]));
    const kept = planned.filter((p) => dueIds.has(p.userId));
    planned.length = 0;
    planned.push(...kept);
  }

  const maxTriggers = Math.min(
    500,
    Math.max(1, Number(process.env.CRON_MAX_ONBOARDING_CHECK_IN_TRIGGERS) || 200)
  );
  // shuffled: the scan is ordered by id, so past the cap the lowest ids always won and the rest waited
  const eligible = shuffledForCap(planned).slice(0, maxTriggers);
  const workflowBase = workflowPublicBaseUrl();
  const workflowUrl = `${workflowBase}/api/workflows/onboarding-check-in`;

  if (isDryRun) {
    return NextResponse.json({
      ok: true,
      mode: 'dry_run',
      checkpoint_date: checkpointDate,
      window_minutes: windowMinutes,
      profiles_scanned: rows?.length ?? 0,
      due_now: planned.length,
      would_trigger: eligible.length,
      workflow_url: workflowUrl,
      sample: eligible.slice(0, 8).map((e) => ({
        userId: e.userId,
        time: e.checkInTime,
        index: e.checkInIndex,
      })),
      almog_reminders: almogReminders,
      assignment_sweep: assignmentSweep,
      commitment_jobs: commitmentJobs,
      orchestrator,
      almog_agent_kick: almogAgentKick,
      recovery_orchestration: recoveryOrchestration,
      hint_he:
        'אלמוג — זמנים אישיים מההרשמה + תזכורות אלמוג מאוחדות. הגדר ב-Upstash: POST כל 30 דקות (0,30 * * * *).',
    });
  }

  const client = new WorkflowClient({
    token: token!,
    ...(process.env.QSTASH_URL?.trim() ? { baseUrl: process.env.QSTASH_URL.trim() } : {}),
  });

  let triggered = 0;
  let alreadyScheduled = 0;
  const errors: string[] = [];

  for (const item of eligible) {
    try {
      await client.trigger({
        /** one run per user × day × slot: an overlapping / repeated tick cannot start a second run */
        workflowRunId: checkInWorkflowRunId(item.userId, item.checkpointDate, item.checkInIndex),
        url: workflowUrl,
        body: JSON.stringify({
          userId: item.userId,
          checkInTime: item.checkInTime,
          checkInIndex: item.checkInIndex,
          checkpointDate: item.checkpointDate,
        }),
        retries: 2,
        label: 'almog-personalized-check-in',
      });
      triggered++;
    } catch (e) {
      if (/already exists|duplicate|409/i.test(e instanceof Error ? e.message : String(e))) {
        alreadyScheduled++;
        continue;
      }
      errors.push(`${item.userId}@${item.checkInTime}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const summary = {
    checkpoint_date: checkpointDate,
    window_minutes: windowMinutes,
    due_now: planned.length,
    workflow_triggers: triggered,
    already_scheduled: alreadyScheduled,
    errors_count: errors.length,
    workflow_url: workflowUrl,
  };

  console.log('[onboarding-check-ins CRON]', JSON.stringify(summary));

  return NextResponse.json({
    // a run where every due check-in failed is not "ok": the heartbeat (runOk) must see it
    ok: errors.length === 0 || triggered > 0 || alreadyScheduled > 0,
    ...summary,
    almog_reminders: almogReminders,
    assignment_sweep: assignmentSweep,
    commitment_jobs: commitmentJobs,
    orchestrator,
    almog_agent_kick: almogAgentKick,
    recovery_orchestration: recoveryOrchestration,
    challenge_hourly: challengeHourly,
    errors: errors.length ? errors : undefined,
  });
}

export async function handleGet(request: Request) {
  /** GET runs the same job behind the same cron auth (handlePost → authorizeCronRequest): some
   *  Upstash schedules are plain URL calls (GET), and a 405 here meant the job silently never ran.
   *  An unauthenticated prefetch/monitor GET is still rejected by the auth check. */
  return handlePost(request);
}

export async function handlePost(request: Request) {
  const denied = await authorizeCronRequest(request);
  if (denied) return denied;

  const idleSkip = await maybeReturnCronIdleSkip(
    request,
    createAdminClient(),
    'onboarding-check-ins'
  );
  if (idleSkip) return idleSkip;

  return runOnboardingCheckInsCron(request);
}
