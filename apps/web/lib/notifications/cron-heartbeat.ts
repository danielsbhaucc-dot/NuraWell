import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Cron heartbeat (migration 000269): each authorized run of a scheduled job writes one cron_runs row
 * (job, started_at, ok, status, duration, numeric counts). The QStash schedules live outside the repo
 * (scripts/qstash-schedules.mjs is their declaration); if one is paused, deleted or its URL breaks the job
 * just stops — checkCronHeartbeats() reports every job with no run in more than 2× its interval.
 *
 * Keep CRON_HEARTBEAT_JOBS in step with scripts/qstash-schedules.mjs (tests/cron-schedules.test.ts checks it).
 */
export const CRON_HEARTBEAT_JOBS: Readonly<Record<string, number>> = {
  master: 1440,
  'habit-checkpoints:morning': 1440,
  'habit-checkpoints:midday': 1440,
  'habit-checkpoints:evening': 1440,
  'onboarding-check-ins': 30,
  'passive-presence': 1440,
  'almog-agent': 1440,
};

/** job key of a run: the job + its schedule qualifier (?slot= for habit checkpoints, ?phase= when split). */
export function heartbeatJobKey(job: string, requestUrl: string): string {
  let url: URL | null = null;
  try {
    url = new URL(requestUrl);
  } catch {
    url = null;
  }
  const slot = url?.searchParams.get('slot')?.trim().toLowerCase();
  const phase = url?.searchParams.get('phase')?.trim().toLowerCase();
  let key = job;
  if (slot && /^[a-z_]{1,20}$/.test(slot)) key += `:${slot}`;
  if (phase && phase !== 'all' && /^[a-z_]{1,20}$/.test(phase)) key += `:${phase}`;
  return key;
}

/** Top-level numeric fields of a job's JSON response (counts only — never ids, text or nested data). */
export function extractRunCounts(body: unknown, max = 20): Record<string, number> {
  const out: Record<string, number> = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return out;
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (Object.keys(out).length >= max) break;
    if (typeof v === 'number' && Number.isFinite(v) && /^[a-z0-9_]{1,40}$/i.test(k)) out[k] = v;
  }
  return out;
}

/** A run counts as ok when the response is 2xx and its body does not say ok:false. */
export function runOk(status: number, body: unknown): boolean {
  if (status < 200 || status >= 300) return false;
  return !(body && typeof body === 'object' && (body as { ok?: unknown }).ok === false);
}

/** Is this response worth a heartbeat row? Auth failures are not runs (a stray GET must not look alive). */
export function isRecordableRun(status: number): boolean {
  return status !== 401 && status !== 403 && status !== 405;
}

export async function recordCronRun(
  admin: SupabaseClient,
  run: { job: string; startedAt: Date; status: number; body: unknown }
): Promise<void> {
  if (!isRecordableRun(run.status)) return;
  try {
    const { error } = await admin.rpc('record_cron_run', {
      p_job: run.job,
      p_started_at: run.startedAt.toISOString(),
      p_ok: runOk(run.status, run.body),
      p_status: run.status,
      p_duration_ms: Math.max(0, Date.now() - run.startedAt.getTime()),
      p_counts: extractRunCounts(run.body),
    });
    if (error) console.warn('[cron-heartbeat] record failed', error.message);
  } catch (e) {
    console.warn('[cron-heartbeat] record failed', e instanceof Error ? e.message : String(e));
  }
}

/** Response → heartbeat row, without consuming the response the caller returns. */
export async function recordCronResponse(admin: SupabaseClient, job: string, startedAt: Date, res: Response): Promise<void> {
  if (!isRecordableRun(res.status)) return;
  let body: unknown = null;
  try {
    body = await res.clone().json();
  } catch {
    body = null;
  }
  await recordCronRun(admin, { job, startedAt, status: res.status, body });
}

export type OverdueCronJob = {
  job: string;
  interval_minutes: number;
  last_started_at: string | null;
  last_ok: boolean | null;
  minutes_since: number | null;
};

/**
 * Jobs with no run in more than 2× their interval (or never). For an admin endpoint / ops alert.
 * Throws on DB errors so a broken check is never mistaken for "all healthy".
 */
export async function checkCronHeartbeats(
  admin: SupabaseClient,
  expected: Readonly<Record<string, number>> = CRON_HEARTBEAT_JOBS,
  now: Date = new Date()
): Promise<{ healthy: boolean; overdue: OverdueCronJob[] }> {
  const { data, error } = await admin.rpc('cron_jobs_overdue', { p_expected: expected, p_now: now.toISOString() });
  if (error) throw new Error(`cron_jobs_overdue: ${error.message}`);
  const overdue = (data ?? []) as OverdueCronJob[];
  return { healthy: overdue.length === 0, overdue };
}
