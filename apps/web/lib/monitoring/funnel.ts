import { after } from 'next/server';

/**
 * First-party, aggregate-only signup funnel (migration 000274). No cookies, no IP, no user agent, no user id:
 * page views are anonymous per-day counters (public.funnel_daily), everything after sign-up is computed on read
 * from existing rows as cohort counts (public.funnel_report). The cookies page promise ("no tracking") holds.
 */
export type FunnelViewStep = 'landing_view' | 'register_view';

const VIEW_PATHS: Readonly<Record<string, FunnelViewStep>> = { '/': 'landing_view', '/register': 'register_view' };
const BOT_UA = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|httpclient|vercel-screenshot/i;

/** Only a real top-level page load counts: GET, HTML navigation, not a prefetch / RSC fetch / bot. */
export function funnelStepForRequest(req: Request, pathname: string): FunnelViewStep | null {
  const step = VIEW_PATHS[pathname];
  if (!step || req.method !== 'GET') return null;
  const h = req.headers;
  if (h.get('rsc') || h.get('next-router-prefetch') || h.get('purpose') === 'prefetch' || h.get('sec-purpose')?.includes('prefetch')) return null;
  if (h.get('sec-fetch-dest') && h.get('sec-fetch-dest') !== 'document') return null;
  if (!(h.get('accept') ?? '').includes('text/html')) return null;
  if (BOT_UA.test(h.get('user-agent') ?? '')) return null;
  return step;
}

/** +1 for today's counter. Service role RPC over REST; never throws, never blocks the response. */
export async function countFunnelStep(step: FunnelViewStep): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key || process.env.NODE_ENV === 'test') return;
  try {
    await fetch(`${url}/rest/v1/rpc/funnel_increment`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_step: step }),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    /* counting is best-effort */
  }
}

/** Schedule the increment after the response (falls back to a detached promise outside a request scope). */
export function countFunnelStepLater(step: FunnelViewStep): void {
  const run = () => countFunnelStep(step);
  try {
    after(run);
  } catch {
    void run();
  }
}

export type FunnelDay = {
  day: string;
  landing_view: number;
  register_view: number;
  signed_up: number;
  email_verified: number;
  onboarding_completed: number;
  first_chat: number;
  day7_active: number | null;
};

/** Step labels for the Ops view (Hebrew, in funnel order). */
export const FUNNEL_STEPS: ReadonlyArray<{ key: Exclude<keyof FunnelDay, 'day'>; label: string }> = [
  { key: 'landing_view', label: 'כניסות לדף הבית' },
  { key: 'register_view', label: 'כניסות לדף ההרשמה' },
  { key: 'signed_up', label: 'נרשמו' },
  { key: 'email_verified', label: 'אימתו אימייל' },
  { key: 'onboarding_completed', label: 'סיימו היכרות' },
  { key: 'first_chat', label: 'שלחו הודעה ראשונה' },
  { key: 'day7_active', label: 'חזרו אחרי 7 ימים' },
];

/** Totals over a period + conversion from the previous step (null when the previous step is 0). */
export function funnelTotals(rows: FunnelDay[]): Array<{ key: string; label: string; total: number; fromPrev: number | null }> {
  let prev: number | null = null;
  return FUNNEL_STEPS.map(({ key, label }) => {
    const total = rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
    const fromPrev = prev && prev > 0 ? Math.round((total / prev) * 1000) / 10 : null;
    prev = total;
    return { key, label, total, fromPrev };
  });
}
