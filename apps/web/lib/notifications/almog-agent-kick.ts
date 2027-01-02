import type { SupabaseClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import { recordCronRun } from './cron-heartbeat';

/** Israel wall-clock hours of the Almog agent cycle (the :30 half-hour tick of each). */
export const ALMOG_AGENT_HOURS = [10, 15, 18] as const;

function israelParts(now: Date): { ymd: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { ymd: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), minute: Number(get('minute')) };
}

/**
 * The dedupe key of the agent cycle this half-hour tick owns, or null. The onboarding-check-ins cron already
 * ticks every 30 min, so it starts the agent cycle at 10:30 / 15:30 / 18:30 Israel — no separate QStash
 * schedule (and no token outside the app) is needed. The window is the whole :30–:59 half-hour so a late tick
 * still counts; the dedupe key keeps it to one cycle per slot.
 */
export function almogAgentTickKey(now: Date): string | null {
  const { ymd, hour, minute } = israelParts(now);
  if (!(ALMOG_AGENT_HOURS as readonly number[]).includes(hour) || minute < 30) return null;
  return `${ymd}-${hour}`;
}

/**
 * Run the agent cycle inside this tick if it owns a slot. In-process via next/server `after()` (the tick's own
 * 300 s budget; the tick itself takes ~5 s), so it needs no QStash publish — the 2026-12-21..25 QStash kick never
 * reached the route. Each run is recorded in cron_runs as `almog-agent`; a run already recorded in the last
 * 25 minutes (a QStash retry of the same tick) is not repeated.
 */
export async function runAlmogAgentIfDue(
  admin: SupabaseClient,
  now: Date
): Promise<{ started: boolean; key: string | null; reason?: string }> {
  const key = almogAgentTickKey(now);
  if (!key) return { started: false, key: null };
  const since = new Date(now.getTime() - 25 * 60_000).toISOString();
  const { data: recent, error } = await admin.from('cron_runs').select('job').eq('job', 'almog-agent').gte('started_at', since).limit(1);
  if (error) return { started: false, key, reason: `dedupe_check_failed:${error.message.slice(0, 80)}` };
  if (recent?.length) return { started: false, key, reason: 'already_ran' };
  const run = async () => {
    const startedAt = new Date();
    let status = 200;
    let body: Record<string, unknown> = {};
    try {
      const { runAgentCycleBatch } = await import('@/lib/module-api/agent/lib-ai-agent-brain');
      const r = await runAgentCycleBatch(admin, { now: startedAt });
      status = r.ok ? 200 : 500;
      // cron_runs keeps top-level numbers only: flatten the skip reasons so a quiet run says why
      const skippedCounts = Object.fromEntries(Object.entries(r.skipped).map(([k, v]) => [`skipped_${k}`, v]));
      body = { ...r, sample: undefined, skipped: undefined, ...skippedCounts, errors_count: r.errors.length };
      console.log('[almog-agent tick]', JSON.stringify({ key, ...body, errors: r.errors.slice(0, 5) }));
    } catch (e) {
      status = 500;
      body = { error: e instanceof Error ? e.message : String(e) };
      console.error('[almog-agent tick] failed', body.error);
    }
    await recordCronRun(admin, { job: 'almog-agent', startedAt, status, body });
  };
  try {
    after(run);
  } catch {
    await run();
  }
  return { started: true, key };
}
