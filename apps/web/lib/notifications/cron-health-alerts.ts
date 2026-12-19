/**
 * Cron health → owner alert. cron_runs (000269) recorded every run, but nothing ever read it:
 * checkCronHeartbeats had no caller, so a schedule that stopped, or a job failing every run (ok:false / 5xx),
 * stayed silent. Run once a day from master, through the same channel and 24h dedupe as anomaly alerts.
 * Only job names and counts leave the server (no user data).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkCronHeartbeats } from './cron-heartbeat';

export type CronHealthIssue = { key: string; title: string; why: string };

/** failures in 24h before a job is reported (one blip is not an incident) */
export const CRON_FAILURES_TO_ALERT = 2;

export function cronHealthIssues(
  overdue: ReadonlyArray<{ job: string; minutes_since: number | null; interval_minutes: number }>,
  failedRuns: ReadonlyArray<{ job: string }>
): CronHealthIssue[] {
  const out: CronHealthIssue[] = [];
  for (const o of overdue) {
    out.push({
      key: `cron:overdue:${o.job}`,
      title: `משימה מתוזמנת לא רצה: ${o.job}`,
      why: o.minutes_since == null
        ? 'אין לה אף ריצה מתועדת.'
        : `הריצה האחרונה לפני ${Math.round(o.minutes_since / 60)} שעות (צפוי כל ${Math.round(o.interval_minutes / 60) || 1} שעות לכל היותר).`,
    });
  }
  const failures = new Map<string, number>();
  for (const r of failedRuns) failures.set(r.job, (failures.get(r.job) ?? 0) + 1);
  for (const [job, n] of failures) {
    if (n < CRON_FAILURES_TO_ALERT) continue;
    out.push({ key: `cron:failing:${job}`, title: `משימה מתוזמנת נכשלת: ${job}`, why: `${n} ריצות נכשלו ב-24 השעות האחרונות.` });
  }
  return out;
}

export async function runCronHealthAlerts(db: SupabaseClient, now: Date = new Date()): Promise<number> {
  const sinceIso = new Date(now.getTime() - 86_400_000).toISOString();
  const { overdue } = await checkCronHeartbeats(db, undefined, now);
  const { data: failed, error } = await db
    .from('cron_runs')
    .select('job')
    .eq('ok', false)
    .gte('started_at', sinceIso)
    .limit(2000);
  if (error) throw new Error(`cron_runs: ${error.message}`);
  const issues = cronHealthIssues(overdue, (failed ?? []) as Array<{ job: string }>);
  if (!issues.length) return 0;

  const { data: prev } = await db.from('ops_security_events').select('facts').eq('kind', 'anomaly').gte('created_at', sinceIso);
  const seen = new Set(((prev ?? []) as { facts: { key?: string } | null }[]).map((p) => p.facts?.key));
  const { createTelegramChannel } = await import('@/lib/module-api/gideon/lib-ceo-telegram');
  const { allowedChatIds } = await import('@/lib/module-api/gideon/lib-ceo-channel');
  const ch = createTelegramChannel();
  let n = 0;
  for (const issue of issues) {
    if (seen.has(issue.key)) continue;
    await db.from('ops_security_events').insert({ kind: 'anomaly', facts: { key: issue.key, severity: 7 }, detail: { title: issue.title }, alerted_at: new Date().toISOString() });
    const text = `⚠️ ${issue.title}\n${issue.why}\n\nמה לעשות: לבדוק את הלוגים של המשימה ב-Vercel ואת התזמון ב-QStash.`;
    for (const id of allowedChatIds()) await ch.send(id, text, undefined, { kind: 'notice', topic: 'security' }).catch(() => undefined);
    n += 1;
  }
  return n;
}
