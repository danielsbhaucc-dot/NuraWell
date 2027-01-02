import { userWriteRateLimit } from '@/lib/api/rate-limit';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { readJsonBody } from '../../../../lib/api/json-request';
import { requireApiSession } from '../../../../lib/api/route-guards';
import { scheduleAlmogKickoff } from '@/lib/module-api/auth-signup/lib-auth-schedule-almog-kickoff';
import { journeyProgressUpsertSchema } from '../../../../lib/validation/journey-progress-upsert';
import { jsonZodError } from '../../../../lib/validation/zod-http';

const JOURNEY_PROGRESS_SELECT =
  'step_id, user_id, created_at, updated_at, video_watched, quiz_answers, quiz_score, game_answers, game_score, commitment_accepted, tasks_completed, task_statuses, habits_progress, is_completed, completed_at, last_section';

type TaskDecisionStatus = 'accepted' | 'rejected' | 'pending';

function normalizeBooleanMap(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!k.trim() || typeof v !== 'boolean') continue;
    out[k] = v;
  }
  return out;
}

function normalizeTaskStatuses(value: unknown): Record<string, { status: TaskDecisionStatus; decided_at: string | null; reason?: string | null; execution_done?: boolean }> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, { status: TaskDecisionStatus; decided_at: string | null; reason?: string | null; execution_done?: boolean }> = {};
  for (const [taskId, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!taskId.trim() || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const status = row.status;
    if (status !== 'accepted' && status !== 'rejected' && status !== 'pending') continue;
    out[taskId] = {
      status,
      decided_at: typeof row.decided_at === 'string' ? row.decided_at : null,
      reason: typeof row.reason === 'string' ? row.reason : null,
      ...('execution_done' in row ? { execution_done: row.execution_done === true } : {}),
    };
  }
  return out;
}

export async function POST(request: Request) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;
    const limited = await userWriteRateLimit(auth.user.id, 'journey-progress-write', [{ limit: 120, windowSeconds: 60 }, { limit: 2000, windowSeconds: 3600 }]);
    if (limited) return limited;

    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;

    const parsed = journeyProgressUpsertSchema.safeParse(raw.value);
    if (!parsed.success) return jsonZodError(parsed.error);

    const { step_id, tasks_completed, task_statuses, ...rest } = parsed.data;
    const { supabase, user } = auth;

    const nowIso = new Date().toISOString();
    const row: Record<string, unknown> = {
      user_id: user.id,
      step_id,
      ...rest,
      updated_at: nowIso,
      /**
       * אות פעילות-משתמש אמיתי ל-dormancy engine (migration 000047). נכתב
       * כאן כי זו פעולת משתמש (קבלת/דחיית משימה, צפייה, חידון, התחייבות,
       * סימון). בניגוד ל-updated_at — לא מזוהם ע"י cron habit-target-tune.
       */
      last_engaged_at: nowIso,
    };
    if (tasks_completed !== undefined) {
      row.tasks_completed = normalizeBooleanMap(tasks_completed);
    }
    if (task_statuses !== undefined) {
      row.task_statuses = normalizeTaskStatuses(task_statuses);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await supabase
      .from('journey_progress')
      .upsert(row, { onConflict: 'user_id,step_id' });

    if (error) {
      console.error('Journey progress save error:', error);
      return NextResponse.json({ error: 'Failed to save progress' }, { status: 500 });
    }

    /** unified task model: the user's accept/decline choice → user_task_assignments (main task). */
    if (row.task_statuses) {
      try {
        const { applyStepTaskChoices } = await import('@/lib/tasks/step-sync');
        const { createAdminClient } = await import('@/lib/supabase/admin');
        await applyStepTaskChoices(createAdminClient(), {
          userId: user.id,
          stepId: step_id,
          statuses: row.task_statuses as Record<string, { status: string }>,
        });
      } catch (e) {
        console.warn('[journey-progress] task choice sync failed', e);
      }
    }

    /**
     * כשצעד הושלם, נפתח בפועל הצעד הבא במסע.
     * מתזמנים מגע המשך מאלמוג כך שגם הצעד הבא יקבל ליווי יזום אם המשתמש לא נכנס אליו.
     */
    if (rest.is_completed === true) {
      try {
        await scheduleAlmogKickoff(user.id, {
          delayString: process.env.ALMOG_NEXT_STEP_DELAY?.trim() || '60m',
          source: 'journey_step_completed',
        });
      } catch (e) {
        console.warn('[journey-progress] almog next-step schedule failed', e);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Journey progress API error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;

    const { supabase, user } = auth;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await supabase
      .from('journey_progress')
      .select(JOURNEY_PROGRESS_SELECT)
      .eq('user_id', user.id);

    if (error) {
      return NextResponse.json({ error: 'Failed to fetch progress' }, { status: 500 });
    }

    return NextResponse.json(data || []);
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
