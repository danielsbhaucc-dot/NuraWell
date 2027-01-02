/**
 * ניקוז תור חילוץ התחייבויות — אותה לוגיקת extract+persist כמו בנתיב הצ׳אט.
 */

import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { extractAlmogCommitments } from './extract-commitments';
import { persistCommitmentExtraction } from './persist';
import { queueTaskProposals } from '@/lib/module-api/agent/lib-ai-chat-ui-task-proposals';
import { getPlan } from '@/lib/module-api/journey/lib-tasks';
import { withAiUser } from '@/lib/module-api/agent/lib-ai-usage-meter';
import { agentAddTask } from '@/lib/module-api/agent/lib-ai-agent-actions';

/** autonomous level: an extracted task this certain is added to the plan without a confirm card */
const AUTO_ADD_TASK_MIN_CONFIDENCE = 0.85;
import { decryptTableRow } from '@/lib/crypto/pii-fields';

type JobRow = {
  id: string;
  user_id: string;
  session_id: string | null;
  user_message: string;
  assistant_message: string;
  rolling_summary: string | null;
  habit_titles: unknown;
  habit_title_to_id: unknown;
  related_step_id: string | null;
  attempts: number;
  max_attempts: number;
};

function asStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
}

function asTitleIdMap(raw: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!raw || typeof raw !== 'object') return map;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && typeof v === 'string' && k && v) map.set(k, v);
  }
  return map;
}

export type ProcessCommitmentJobsResult = {
  claimed: number;
  processed: number;
  failed: number;
};

export async function processPendingAlmogCommitmentJobs(
  admin: SupabaseClient,
  opts?: { limit?: number; jobId?: string; userId?: string }
): Promise<ProcessCommitmentJobsResult> {
  const limit = Math.min(Math.max(opts?.limit ?? 8, 1), 40);
  let query = admin
    .from('pending_almog_commitment_jobs')
    .select(
      'id, user_id, session_id, user_message, assistant_message, rolling_summary, habit_titles, habit_title_to_id, related_step_id, attempts, max_attempts'
    )
    .eq('processed', false)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (opts?.jobId) query = query.eq('id', opts.jobId);
  if (opts?.userId) query = query.eq('user_id', opts.userId);

  const { data, error } = await query;
  if (error) {
    console.warn('[almog-commitments] claim jobs failed', {
      code: error.code,
      error: error.message,
    });
    return { claimed: 0, processed: 0, failed: 0 };
  }

  const jobs = ((data ?? []) as JobRow[]).map((j) => decryptTableRow('pending_almog_commitment_jobs', j));
  let processed = 0;
  let failed = 0;

  for (const job of jobs) {
    const nextAttempts = (job.attempts ?? 0) + 1;
    /**
     * Claim: compare-and-set on the plain attempts counter. The queue is drained from after(), the 30-minute cron
     * and sync-reminders, which can overlap — without a claim the same turn was extracted (and acted on) twice.
     */
    const { data: claimed } = await admin
      .from('pending_almog_commitment_jobs')
      .update({ attempts: nextAttempts })
      .eq('id', job.id)
      .eq('processed', false)
      .eq('attempts', job.attempts ?? 0)
      .select('id');
    if (!claimed?.length) continue;
    try {
      const habitTitles = asStringArray(job.habit_titles);
      const habitTitleToId = asTitleIdMap(job.habit_title_to_id);

      const { data: openBlockerRows } = await admin
        .from('almog_blockers')
        .select('id, description')
        .eq('user_id', job.user_id)
        .in('status', ['open', 'improving'])
        .order('identified_at', { ascending: false })
        .limit(6);

      const blockerTagToId = new Map<string, string>();
      const openBlockers = ((openBlockerRows ?? []) as { id: string; description: string }[]).map(
        (b, i) => {
          const tag = `B${i + 1}`;
          blockerTagToId.set(tag, b.id);
          return { tag, description: b.description };
        }
      );

      const extraction = await withAiUser(job.user_id, 'commitment_extraction', () => extractAlmogCommitments({
        userMessage: job.user_message,
        assistantMessage: job.assistant_message,
        rollingSummary: job.rolling_summary,
        habitTitles: habitTitles.length > 0 ? habitTitles : [...habitTitleToId.keys()],
        openBlockers,
      }));

      /**
       * Detected tasks. Daniel 2026-10-12: proposed via the in-chat confirm card. Since the agent upgrade
       * (Daniel 2026-12-20: Almog is always a full agent, no levels) up to two certain tasks (≥0.85) are added
       * straight to the plan when the user agreed to it in that turn — logged in almog_agent_actions and undoable from
       * settings; the rest stay proposals.
       */
      const planTitles = await getPlan(admin, job.user_id)
        .then((pl) => pl.filter((t) => t.status === 'accepted').map((t) => t.level.title))
        .catch(() => [] as string[]);
      let proposalTasks = [...(extraction.tasks ?? [])];
      // only a task the user said yes to goes straight in — Almog's own unanswered idea stays a suggestion
      const agreed = proposalTasks.filter((t) => t.user_agreed && (t.confidence ?? 0) >= AUTO_ADD_TASK_MIN_CONFIDENCE);
      for (const best of [...agreed].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0)).slice(0, 2)) {
        {
          const added = await agentAddTask(admin, {
            userId: job.user_id,
            title: best.title,
            reason: best.reason ?? 'סיכמנו על זה בשיחה',
            origin: 'chat',
            sessionId: job.session_id,
            schedule: best.schedule,
            detail: best.detail,
            dueAtIso: best.due_at_iso,
            easier: best.easier ?? null,
          }).catch(() => null);
          if (added?.ok) {
            proposalTasks = proposalTasks.filter((t) => t !== best);
            planTitles.push(best.title);
          }
        }
      }
      await queueTaskProposals(admin, {
        userId: job.user_id,
        sessionId: job.session_id,
        tasks: proposalTasks,
        planTitles,
      }).catch(() => 0);
      const persistResult = await persistCommitmentExtraction({
        admin,
        userId: job.user_id,
        sessionId: job.session_id,
        extraction: { ...extraction, tasks: [] },
        habitTitleToId,
        blockerTagToId,
        relatedStepId: job.related_step_id,
        sourceExcerpt: job.user_message.slice(0, 280),
      });

      await admin
        .from('pending_almog_commitment_jobs')
        .update({
          processed: true,
          // מזעור נתונים: אחרי עיבוד אין צורך בציטוט הגולמי מהשיחה
          user_message: '',
          assistant_message: '',
          rolling_summary: null,
          processed_at: new Date().toISOString(),
          attempts: nextAttempts,
          last_error: null,
        })
        .eq('id', job.id);

      processed += 1;
      if (
        persistResult.assignments_created ||
        persistResult.reminders_created ||
        persistResult.blockers_upserted ||
        persistResult.blockers_updated ||
        persistResult.focus_action !== 'none'
      ) {
        console.info('[almog-commitments] job persisted', {
          job_id: job.id,
          ...persistResult,
        });
      }
    } catch (err) {
      failed += 1;
      const message = err instanceof Error ? err.message : String(err);
      const giveUp = nextAttempts >= (job.max_attempts ?? 5);
      await admin
        .from('pending_almog_commitment_jobs')
        .update({
          attempts: nextAttempts,
          last_error: message.slice(0, 800),
          processed: giveUp,
          processed_at: giveUp ? new Date().toISOString() : null,
        })
        .eq('id', job.id);
      console.warn('[almog-commitments] job failed', {
        job_id: job.id,
        attempts: nextAttempts,
        give_up: giveUp,
        error: message,
      });
    }
  }

  return { claimed: jobs.length, processed, failed };
}
