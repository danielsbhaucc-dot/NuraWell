/**
 * The 402 `plan_limit` contract shared by the server (lib/billing/entitlements.ts) and the client
 * (components/billing/BillingLimitNotice.tsx). Client-safe: no server imports.
 */
export type PlanLimitReason = 'daily_limit' | 'spend_cap';

export type PlanLimitBody = {
  error: 'plan_limit';
  reason: PlanLimitReason;
  limit: number;
  reset_at: string;
  upgrade_url: '/pricing';
  message: string;
};

const TIME_HE = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
const DATE_HE = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });

/** Friendly Hebrew copy (gender-neutral). */
export function planLimitMessageHe(reason: PlanLimitReason, limit: number, resetAt: string): string {
  const at = new Date(resetAt);
  const valid = !Number.isNaN(at.getTime());
  if (reason === 'daily_limit') {
    return `הגענו היום ל-${limit} ההודעות שכלולות במסלול. אפשר להמשיך לדבר עם אלמוג מחר${valid ? ` מ-${TIME_HE.format(at)}` : ''}, או לשדרג למסלול בלי מכסה יומית.`;
  }
  return `השימוש החודשי בצ׳אט הגיע לתקרה של המסלול. השיחה תיפתח שוב${valid ? ` ב-${DATE_HE.format(at)}` : ' בתחילת החודש'}, ואפשר גם לשדרג מסלול כבר עכשיו.`;
}

export function planLimitBody(reason: PlanLimitReason, limit: number, resetAt: string): PlanLimitBody {
  return { error: 'plan_limit', reason, limit, reset_at: resetAt, upgrade_url: '/pricing', message: planLimitMessageHe(reason, limit, resetAt) };
}

function fromObject(v: unknown): PlanLimitBody | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.error !== 'plan_limit' || (o.reason !== 'daily_limit' && o.reason !== 'spend_cap')) return null;
  const limit = typeof o.limit === 'number' && Number.isFinite(o.limit) ? o.limit : 0;
  const resetAt = typeof o.reset_at === 'string' ? o.reset_at : '';
  return planLimitBody(o.reason, limit, resetAt);
}

/**
 * Plan-limit details from whatever the chat client has: the parsed JSON body, a JSON string, or an Error whose
 * message is the response body (the AI SDK transport throws `new Error(await response.text())`). Null otherwise.
 * The message is always rebuilt locally, never taken from the payload.
 */
export function parsePlanLimit(input: unknown): PlanLimitBody | null {
  if (input == null) return null;
  if (input instanceof Error) return parsePlanLimit(input.message);
  if (typeof input === 'string') {
    const start = input.indexOf('{');
    if (start < 0 || !input.includes('plan_limit')) return null;
    try {
      return fromObject(JSON.parse(input.slice(start)));
    } catch {
      return null;
    }
  }
  return fromObject(input);
}
