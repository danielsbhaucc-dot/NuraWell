/**
 * Cost guard for user-triggered AI routes (not chat — it has its own limits; never SOS/crisis flows).
 *  1. per-user rate limit (consumeMultiRateLimits, namespace `ai_<route>`)
 *  2. monthly AI spend cap (billing; no-op unless BILLING_ENFORCE is set)
 * Returns a Response to send back (429 / 402), or null to continue.
 */
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { aiSpendLimitResponse } from '@/lib/module-api/billing/lib-billing-entitlements';
import { createAdminClient } from '@/lib/supabase/admin';

export type AiRouteWindow = { limit: number; windowSeconds: number };

/** default: 10 / minute, 100 / day */
export const AI_ROUTE_DEFAULT_WINDOWS: AiRouteWindow[] = [
  { limit: 10, windowSeconds: 60 },
  { limit: 100, windowSeconds: 86_400 },
];

export const AI_ROUTE_RATE_LIMIT_MESSAGE = 'יותר מדי בקשות בזמן קצר. אפשר לנסות שוב בעוד דקה.';

export async function aiRouteGuard(
  user: { id: string; app_metadata?: Record<string, unknown> | null },
  route: string,
  opts: { windows?: AiRouteWindow[]; spendCap?: boolean } = {}
): Promise<Response | null> {
  const rate = await consumeMultiRateLimits(user.id, `ai_${route}`, opts.windows ?? AI_ROUTE_DEFAULT_WINDOWS);
  if (!rate.ok) return rateLimitResponse(rate, AI_ROUTE_RATE_LIMIT_MESSAGE);
  if (opts.spendCap === false) return null;
  return aiSpendLimitResponse(createAdminClient, user);
}
