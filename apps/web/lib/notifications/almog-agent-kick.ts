import { kickCronRouteViaQstash } from '@/lib/api/kick-cron-route';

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

/** Ask QStash (signed, own invocation and time budget) to run the agent cycle if this tick owns one. */
export async function kickAlmogAgentIfDue(now: Date): Promise<{ kicked: boolean; key: string | null; reason?: string }> {
  const key = almogAgentTickKey(now);
  if (!key) return { kicked: false, key: null };
  const r = await kickCronRouteViaQstash('/api/v1/ai/cron/almog-agent', key);
  return { kicked: r.ok, key, reason: r.reason };
}
