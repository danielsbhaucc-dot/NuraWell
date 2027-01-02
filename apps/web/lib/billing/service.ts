import type { SupabaseClient } from '@supabase/supabase-js';
import { TRIAL_DAYS, TRIAL_TIER, tierPriceIls, type Tier } from './tiers';
import { getPlan, planIdFromCode } from './plans';

/** Start the one-time free trial. Idempotent: the DB allows one trial row per user ever. */
export async function startTrial(admin: SupabaseClient, userId: string, now = new Date(), trialDays = TRIAL_DAYS) {
  if (!(Number.isInteger(trialDays) && trialDays > 0)) return { ok: false as const, reason: 'trial_disabled' as const };
  const trialEnds = new Date(now.getTime() + trialDays * 86_400_000).toISOString();
  const { data, error } = await admin
    .from('subscriptions')
    .insert({ user_id: userId, tier: TRIAL_TIER, status: 'trialing', provider: 'none', trial_ends_at: trialEnds })
    .select('id, trial_ends_at')
    .single();
  if (error) return { ok: false as const, reason: error.code === '23505' ? ('trial_used' as const) : ('failed' as const) };
  await admin.from('billing_events').insert({ user_id: userId, subscription_id: data.id, kind: 'trial_started', metadata: { days: trialDays } });
  return { ok: true as const, trialEndsAt: data.trial_ends_at as string };
}

/** Monthly recurring revenue (ILS, list price) from paying subscriptions. Pure. Prices come only from plans.ts:
 * the row's plan_code when it names a plan, else its legacy tier through TIER_PLAN. */
export function computeMrrIls(subs: { tier: Tier; plan_code?: string | null; billing_interval: 'monthly' | 'annual' | null; status: string }[]): number {
  let mrr = 0;
  for (const s of subs) {
    if (s.status !== 'active' && s.status !== 'past_due') continue;
    const interval = s.billing_interval ?? 'monthly';
    const id = planIdFromCode(s.plan_code);
    const plan = id ? getPlan(id) : null;
    const price = plan ? (interval === 'annual' ? plan.annualIls : plan.monthlyIls) : tierPriceIls(s.tier, interval);
    mrr += interval === 'annual' ? price / 12 : price;
  }
  return Math.round(mrr * 100) / 100;
}
