import { decProfileResult } from '@/lib/crypto/pii-fields';
import { withAiUser } from '@/lib/ai/usage-meter';
/**
 * 🫀 לב הפעימה — Program Orchestrator.
 *
 * זה ה"מנצח" שרץ מתוך ה-cron כל ~30 דקות ומנהל את *כל* מסע המשתמש:
 *   1. אוסף אותות פעילות (gatherProgramSignals).
 *   2. מסווג מצב דטרמיניסטית (evaluateProgramState).
 *   3. שומר program_state ב-profiles (תמיד — זול).
 *   4. אם עובר את שערי הבטיחות והתדירות → מנסח הצעה יזומה (LLM),
 *      שומר ב-pending_ai_proposal ושולח נוטיפיקציה.
 *
 * 🛡️ שערים (כמו במפרט "רגע לפני", פרק 5.2):
 *   - avoid_push פעיל → לא שולחים הצעה (אבל כן מעדכנים מצב).
 *   - life-context = minimal (אשפוז/אבל/משבר) → לא שולחים הצעה.
 *   - כבר יש הצעה פתוחה שטרם נענתה → לא דורסים אותה.
 *   - כבר נשלחה הצעת אורקסטרטור היום → תקרת תדירות (≤1/יום).
 */

import { insertNotification } from '@/lib/module-api/notifications/lib-notifications-deliver';
import { getTodayTasks } from '@/lib/module-api/journey/lib-tasks';
import { isProposalExpired } from './pivot-lifecycle';
import { filterNotifyEligibleUserIds } from '@/lib/module-api/notifications/lib-notifications-notify-recipients';
import { gateAlmogUserFacingTouch, withTouchBudgetScope } from '@/lib/module-api/notifications/lib-notifications-almog-touch-send-gate';
import type { SupabaseClient } from '@supabase/supabase-js';

import { isAvoidPushActive } from '../avoid-push';
import { getAlmogPushTier } from '../life-context';
import { israelDateKey } from '../onboarding-check-in-time';
import { firstNameFromFull } from '@/lib/module-api/auth-signup/lib-onboarding-profile-summary-rows';
import { afterAlmogInAppNotification } from '@/lib/module-api/notifications/lib-notifications-after-almog-insert';
import type { AiUserContext } from '../memory';
import { gatherProgramSignals } from './gather-program-signals';
import { evaluateProgramState, type ProgramProposalKind, type ProgramState } from './program-state';
import { buildProgramProposal } from './build-program-proposal';
import { writePendingProposal, writeProgramState } from './program-store';
import { advancePivotProgression, type PivotProgressionResult } from './daily-action-instances';
import { runRecoveryOrchestrationForUser } from '@/lib/module-api/reminders/lib-ai-almog-commitments-recovery-orchestrator';

const PROPOSAL_ICON: Record<ProgramProposalKind, string> = {
  level_up: '🚀',
  daily_kickoff: '💪',
  pivot: '💙',
};

export const PROGRAM_ORCHESTRATOR_SOURCE = 'almog_program_orchestrator';
/** ברירת מחדל; ניתן להוריד ב-prelaunch עם CRON_MAX_PROGRAM_ORCHESTRATIONS. */
const MAX_PROGRAM_ORCHESTRATIONS_PER_TICK = (() => {
  const raw = process.env.CRON_MAX_PROGRAM_ORCHESTRATIONS?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 1 && n <= 500 ? Math.floor(n) : 150;
})();

export type OrchestrateUserResult = {
  userId: string;
  state: ProgramState;
  reason: string;
  emitted: boolean;
  kind?: ProgramProposalKind;
  /** סיבת דילוג על שליחת ההצעה (אם לא נשלחה). */
  skippedReason?: string;
  /** תוצאת הערכת ה-pivot של היום (Successful Intervention Cluster / progression). */
  pivotProgression?: PivotProgressionResult;
};

type ProfileForOrchestration = {
  id: string;
  full_name: string | null;
  ai_context: AiUserContext | null;
  pending_ai_proposal: unknown;
};

/**
 * The concrete task to shrink: today's open plan task that is still not done (main first), else the oldest
 * active Almog task. Excludes tiny steps that are themselves pivots.
 */
async function resolvePivotTargetTask(admin: SupabaseClient, userId: string, now: Date): Promise<string | null> {
  const today = await getTodayTasks(admin, userId, now);
  const open = today.filter((t) => t.doneToday < t.targetToday);
  if (open.length) return open[0]!.level.title;
  const { data } = await admin
    .from('almog_assignments')
    .select('title, metadata')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('given_at', { ascending: true })
    .limit(10);
  const row = ((data ?? []) as { title: string; metadata: Record<string, unknown> | null }[]).find(
    (r) => r.metadata?.source !== 'orchestrator_pivot'
  );
  return row?.title ?? null;
}

/** האם כבר נשלחה הצעת אורקסטרטור היום (תקרת תדירות ≤1/יום). */
async function orchestratorTouchedToday(
  admin: SupabaseClient,
  userId: string,
  now: Date,
  prefetched?: ReadonlySet<string>
): Promise<boolean> {
  if (prefetched) return prefetched.has(userId);
  const todayKey = israelDateKey(now);
  const startIso = new Date(
    new Date(now.getTime()).setHours(0, 0, 0, 0) - 26 * 60 * 60 * 1000
  ).toISOString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await admin
    .from('notifications')
    .select('created_at, metadata')
    .eq('user_id', userId)
    .eq('type', 'ai_message')
    .gte('created_at', startIso)
    .order('created_at', { ascending: false })
    .limit(20);

  for (const row of (data ?? []) as Array<{ created_at?: string; metadata?: { source?: string } }>) {
    if (row.metadata?.source !== PROGRAM_ORCHESTRATOR_SOURCE) continue;
    if (typeof row.created_at !== 'string') continue;
    if (israelDateKey(new Date(row.created_at)) === todayKey) return true;
  }
  return false;
}

/** Batch: מי כבר קיבל הצעת אורקסטרטור היום — שאילתה אחת במקום N+1. */
async function prefetchOrchestratorTouchedToday(
  admin: SupabaseClient,
  userIds: string[],
  now: Date
): Promise<Set<string>> {
  const touched = new Set<string>();
  if (userIds.length === 0) return touched;
  const todayKey = israelDateKey(now);
  const startIso = new Date(
    new Date(now.getTime()).setHours(0, 0, 0, 0) - 26 * 60 * 60 * 1000
  ).toISOString();

  const chunkSize = 80;
  for (let i = 0; i < userIds.length; i += chunkSize) {
    const chunk = userIds.slice(i, i + chunkSize);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await admin
      .from('notifications')
      .select('user_id, created_at, metadata')
      .in('user_id', chunk)
      .eq('type', 'ai_message')
      .gte('created_at', startIso)
      .limit(chunk.length * 20);

    for (const row of (data ?? []) as Array<{
      user_id?: string;
      created_at?: string;
      metadata?: { source?: string };
    }>) {
      if (row.metadata?.source !== PROGRAM_ORCHESTRATOR_SOURCE) continue;
      if (typeof row.user_id !== 'string' || typeof row.created_at !== 'string') continue;
      if (israelDateKey(new Date(row.created_at)) === todayKey) {
        touched.add(row.user_id);
      }
    }
  }
  return touched;
}

/**
 * מטפל במשתמש בודד. תמיד מעדכן program_state; שולח הצעה רק אם עובר את כל
 * השערים. ב-dryRun לא כותב ולא שולח דבר.
 */
export async function orchestrateProgramForUser(
  admin: SupabaseClient,
  profile: ProfileForOrchestration,
  opts: {
    now?: Date;
    dryRun?: boolean;
    touchedTodayUserIds?: ReadonlySet<string>;
  } = {}
): Promise<OrchestrateUserResult> {
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun ?? false;
  const aiCtx = (profile.ai_context ?? {}) as AiUserContext;

  /**
   * 🫀 Requirement 3 — הערכת ה-pivot של היום בכל heartbeat. רץ תמיד (לא תלוי
   * בשערי שליחת ההצעה): pivot שהושלם נרשם כ-cluster ומקדם את מסלול הטיפוס.
   * ב-dryRun לא משנים DB.
   */
  let pivotProgression: PivotProgressionResult | undefined;
  if (!dryRun) {
    pivotProgression = await advancePivotProgression(admin, profile.id, now).catch((err) => {
      // eslint-disable-next-line no-console
      console.warn('[program-orchestrator] advancePivotProgression failed', profile.id, err);
      return { advanced: false, reason: 'error' } as PivotProgressionResult;
    });
  }

  const { signals, companion, doneTodayCount } = await gatherProgramSignals(
    admin,
    profile.id,
    aiCtx,
    now
  );
  void doneTodayCount;

  const decision = evaluateProgramState(signals);

  if (!dryRun) {
    await writeProgramState(admin, profile.id, decision.state).catch((err) => {
      // eslint-disable-next-line no-console
      console.warn('[program-orchestrator] writeProgramState failed', profile.id, err);
    });

    if (decision.state === 'struggling') {
      await runRecoveryOrchestrationForUser(admin, profile.id, { now, dryRun: false }).catch(
        (err) => {
          // eslint-disable-next-line no-console
          console.warn('[program-orchestrator] recovery orchestration failed', profile.id, err);
        }
      );
    }
  }

  const base: OrchestrateUserResult = {
    userId: profile.id,
    state: decision.state,
    reason: decision.reason,
    emitted: false,
    kind: decision.proposalKind,
    ...(pivotProgression ? { pivotProgression } : {}),
  };

  // ── שערי שליחת הצעה ──────────────────────────────────────────────
  if (isAvoidPushActive(aiCtx as Record<string, unknown>)) {
    return { ...base, skippedReason: 'avoid_push' };
  }
  if (getAlmogPushTier(aiCtx) === 'minimal') return { ...base, skippedReason: 'life_pause' };
  if (profile.pending_ai_proposal && !isProposalExpired(profile.pending_ai_proposal as { created_at: string })) {
    return { ...base, skippedReason: 'proposal_pending' };
  }
  // already in a "take it smaller" pivot → don't stack a second one; graduation brings the original back
  if (decision.proposalKind === 'pivot' && aiCtx.active_pivot?.micro_title) {
    return { ...base, skippedReason: 'pivot_active' };
  }

  if (dryRun) return { ...base, skippedReason: 'dry_run' };

  if (await orchestratorTouchedToday(admin, profile.id, now, opts.touchedTodayUserIds)) {
    return { ...base, skippedReason: 'frequency_cap_today' };
  }

  // ── ניסוח ההצעה (LLM + fallback) ────────────────────────────────
  const firstName = firstNameFromFull(profile.full_name) || 'משתמש';
  const targetTaskTitle =
    decision.proposalKind === 'pivot' ? await resolvePivotTargetTask(admin, profile.id, now).catch(() => null) : null;
  if (decision.proposalKind === 'pivot' && !targetTaskTitle) {
    // nothing concrete to shrink (no open task today) → no pivot card
    return { ...base, skippedReason: 'pivot_no_target' };
  }
  const proposal = await withAiUser(profile.id, 'program_orchestrator', () => buildProgramProposal({
    decision,
    firstName,
    aiCtx,
    companion,
    consecutiveCompletedDays: signals.consecutiveCompletedDays,
    targetTaskTitle,
  }));

  await writePendingProposal(admin, profile.id, proposal);

  // shared Almog send gate (prefs, inactivity fade, crisis pause, quiet hours / Shabbat, 3 touches a day):
  // the proposal stays pending in-app; only the push/notification is skipped
  return withTouchBudgetScope(async () => {
    const notifyGate = await gateAlmogUserFacingTouch(admin, profile.id, { respectQuietHours: true, now });
    if (!notifyGate.ok) {
      return { ...base, skippedReason: notifyGate.reason ?? 'notify_gate' } as typeof base & { skippedReason: string };
    }

    // ── נוטיפיקציה — מקור אמת לתדירות + מנוע ה-push ──────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: notifyError, deduped: notifyDeduped } = await insertNotification(admin, {
      user_id: profile.id,
      type: 'ai_message',
      title: proposal.headline,
      body: proposal.body,
      icon_emoji: PROPOSAL_ICON[proposal.kind],
      action_url: '/home',
      is_read: false,
      is_sent: false,
      send_at: now.toISOString(),
      metadata: {
        source: PROGRAM_ORCHESTRATOR_SOURCE,
        expects_reply: false,
        program_state: decision.state,
        proposal_kind: proposal.kind,
        proposal_id: proposal.id,
        requires_buyin: proposal.requires_buyin,
        model: proposal.model,
      },
    }, { idempotencyKey: `program-orchestrator|${proposal.id}` });

    if (notifyDeduped) {
      // already sent today (uq_notifications_dedupe_day) — no second push
    } else if (notifyError) {
      // eslint-disable-next-line no-console
      console.warn('[program-orchestrator] notification insert failed', profile.id, notifyError.message);
    } else {
      afterAlmogInAppNotification(profile.id, proposal.headline, proposal.body);
    }

    return { ...base, emitted: true };
  });
}

export type RunOrchestratorResult = {
  enabled: boolean;
  scanned: number;
  processed: number;
  emitted: number;
  by_state: Record<ProgramState, number>;
  errors: string[];
  sample: OrchestrateUserResult[];
};

/**
 * סורק משתמשים פעילים ומריץ את האורקסטרטור. מסובב את העיבוד לפי
 * program_state_updated_at (הישנים ביותר קודם) כדי שלא נטפל תמיד באותם N.
 */
export async function runProgramOrchestrator(
  admin: SupabaseClient,
  opts: { now?: Date; dryRun?: boolean; limit?: number } = {}
): Promise<RunOrchestratorResult> {
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun ?? false;

  const by_state: Record<ProgramState, number> = {
    ready_to_advance: 0,
    maintaining: 0,
    struggling: 0,
  };
  const errors: string[] = [];
  const sample: OrchestrateUserResult[] = [];

  const cap = Math.min(
    500,
    Math.max(1, opts.limit ?? MAX_PROGRAM_ORCHESTRATIONS_PER_TICK)
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: rows, error } = await admin
    .from('profiles')
    .select('id, full_name, ai_context, pending_ai_proposal, program_state_updated_at')
    .eq('onboarding_completed', true)
    .order('program_state_updated_at', { ascending: true, nullsFirst: true })
    .limit(cap).then(decProfileResult());

  if (error) {
    errors.push(`scan_failed:${error.message}`);
    return { enabled: true, scanned: 0, processed: 0, emitted: 0, by_state, errors, sample };
  }

  const scannedProfiles = (rows ?? []) as ProfileForOrchestration[];
  /** admins מסוננים אלא אם opt-in כמשתמש בדיקה */
  const eligibleIds = new Set(
    await filterNotifyEligibleUserIds(admin, scannedProfiles.map((p) => p.id))
  );
  const profiles = scannedProfiles.filter((p) => eligibleIds.has(p.id));
  let processed = 0;
  let emitted = 0;

  const touchedTodayUserIds = await prefetchOrchestratorTouchedToday(
    admin,
    profiles.map((p) => p.id),
    now
  ).catch(() => new Set<string>());

  /** מקביליות מוגבלת — מפחית wall-clock בלי להציף את ה-DB/LLM. */
  const concurrency = 4;
  for (let i = 0; i < profiles.length; i += concurrency) {
    const batch = profiles.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map(async (profile) => {
        try {
          return await orchestrateProgramForUser(admin, profile, {
            now,
            dryRun,
            touchedTodayUserIds,
          });
        } catch (e) {
          errors.push(`${profile.id}: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        }
      })
    );
    for (const result of results) {
      if (!result) continue;
      processed++;
      by_state[result.state]++;
      if (result.emitted) emitted++;
      if (sample.length < 10) sample.push(result);
    }
  }

  return {
    enabled: true,
    scanned: profiles.length,
    processed,
    emitted,
    by_state,
    errors: errors.slice(0, 20),
    sample,
  };
}
