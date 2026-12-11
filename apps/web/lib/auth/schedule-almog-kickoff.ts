import { Client as WorkflowClient } from '@upstash/workflow';
import { almogOnboardingKickoffPayloadSchema } from '@/lib/module-api/reminders/lib-workflows-almog-onboarding-kickoff-payload';
import { workflowPublicBaseUrl } from '@/lib/module-api/reminders/lib-workflows-resolve-workflow-public-url';
import { createAdminClient } from '@/lib/supabase/admin';
import { markKickoffScheduled } from './kickoff-status';

/**
 * ברירת מחדל: 90 דקות מאימות מייל לפני שאלמוג פונה.
 * אפשר לדרוס דרך env (לדוגמה לפיתוח: ALMOG_KICKOFF_DELAY=2m).
 */
const KICKOFF_DELAY = process.env.ALMOG_KICKOFF_DELAY?.trim() || '90m';

/**
 * מתזמן workflow לפנייה ראשונה של אלמוג אחרי הרשמה.
 *
 * חשוב: לעולם לא נכשל בשקט. כל קריאה כותבת ל-`almog_kickoff_status`:
 *   - QStash הצליח → state='scheduled'
 *   - QStash נכשל / Token חסר → state='pending' (cron יתפוס)
 *
 * זה מבטיח שאף משתמש חדש לא ייפול בין הכיסאות גם אם QStash זמנית לא זמין.
 */
/**
 * Deterministic run id: the signup kickoff is scheduled from auth/callback AND post-verify (and journey-progress
 * per completed step); one run per user for the signup kickoff, one per user × source × Israel day otherwise.
 */
export function kickoffWorkflowRunId(userId: string, source = 'post_verify', attempt = 0, now: Date = new Date()): string {
  const safe = (v: string) => v.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const base = `kickoff-${safe(userId)}`;
  const tail = attempt > 0 ? `-a${attempt}` : '';
  if (source === 'post_verify') return base + tail;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return `${base}-${safe(source)}-${day}${tail}`;
}

export function isDuplicateRunError(e: unknown): boolean {
  return /already exists|duplicate|409/i.test(e instanceof Error ? e.message : String(e));
}

export async function scheduleAlmogKickoff(
  userId: string,
  options?: { delayString?: string; attempt?: number; source?: string }
): Promise<{ ok: true; workflowRunId: string } | { ok: false; reason: string }> {
  const source = options?.source ?? 'post_verify';
  const admin = createAdminClient();

  const token = process.env.QSTASH_TOKEN?.trim();
  if (!token) {
    console.warn('[almog-kickoff] QSTASH_TOKEN missing — cron watchdog will retry', {
      userId,
      source,
    });
    await markKickoffScheduled(admin, userId, {
      ok: false,
      reason: 'qstash_token_missing',
      source,
    });
    return { ok: false, reason: 'qstash_token_missing' };
  }

  const delayString = (options?.delayString ?? KICKOFF_DELAY).trim();
  const attempt = options?.attempt ?? 0;

  const parsed = almogOnboardingKickoffPayloadSchema.safeParse({
    userId,
    delayString,
    attempt,
  });
  if (!parsed.success) {
    console.warn('[almog-kickoff] invalid payload', parsed.error.flatten());
    await markKickoffScheduled(admin, userId, {
      ok: false,
      reason: `invalid_payload:${JSON.stringify(parsed.error.flatten().fieldErrors)}`,
      source,
    });
    return { ok: false, reason: 'invalid_payload' };
  }

  const baseUrl = process.env.QSTASH_URL?.trim();
  const client = new WorkflowClient({
    token,
    ...(baseUrl ? { baseUrl } : {}),
  });

  const workflowUrl = `${workflowPublicBaseUrl()}/api/workflows/almog-onboarding-kickoff`;
  const runId = kickoffWorkflowRunId(userId, source, attempt);

  try {
    let workflowRunId = runId;
    try {
      ({ workflowRunId } = await client.trigger({
        url: workflowUrl,
        body: JSON.stringify(parsed.data),
        retries: 2,
        label: 'almog-onboarding-kickoff',
        workflowRunId: runId,
      }));
    } catch (e) {
      // auth/callback + post-verify (+ retries) all schedule the same signup kickoff: the second one is a no-op.
      // Status is not rewritten (the first run may already have sent and marked it).
      if (isDuplicateRunError(e)) {
        console.info('[almog-kickoff] already scheduled', { userId, workflowRunId: runId, source });
        return { ok: true, workflowRunId: runId };
      }
      throw e;
    }
    await markKickoffScheduled(admin, userId, {
      ok: true,
      workflowRunId,
      source,
    });
    console.info('[almog-kickoff] scheduled', { userId, workflowRunId, source });
    return { ok: true, workflowRunId };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.warn('[almog-kickoff] trigger failed', { userId, reason, source });
    await markKickoffScheduled(admin, userId, { ok: false, reason, source });
    return { ok: false, reason };
  }
}
