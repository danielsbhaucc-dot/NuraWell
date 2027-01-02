/**
 * Legacy tiers (the `subscriptions.tier` column: free/premium/pro). Nothing is defined here: every tier is a
 * view of a plan in `./catalog.ts` through LEGACY_TIER_PLAN (free → free, premium → basic, pro → whatsapp), so
 * features, limits and prices can never disagree with the catalog. Members never see these names.
 */
import { LEGACY_TIER_PLAN, catalogPlan, type PlanEntitlements } from './catalog';
import { getPlan, TRIAL, type PlanId } from './plans';

export type Tier = 'free' | 'premium' | 'pro';
export type BillingInterval = 'monthly' | 'annual';
export type Feature =
  | 'journey_all_stations' // free: first FREE_STATIONS stations only
  | 'guides' // guide library
  | 'almog_unlimited_chat' // free: FREE_DAILY_CHAT_MESSAGES / day
  | 'sos' // "רגע, קשה לי עכשיו" — always on (safety)
  | 'followup_tracks' // Almog auto-generated follow-up & seasonal tracks
  | 'proactive_almog' // Almog reaches out on his own
  | 'priority_models'; // priority / larger models where available

/** Feature flags implied by a plan's entitlements (for hasFeature / content gates). */
export function featuresOf(e: PlanEntitlements): Feature[] {
  const out: Feature[] = ['sos'];
  if (e.journeyStations === 'all') out.push('journey_all_stations');
  if (e.guides) out.push('guides');
  if (e.dailyChatMessages == null) out.push('almog_unlimited_chat');
  if (e.followupTracks) out.push('followup_tracks');
  if (e.proactiveAlmog) out.push('proactive_almog');
  if (e.priorityModels) out.push('priority_models');
  return out;
}

const FREE = catalogPlan('free').entitlements;
export const FREE_STATIONS = typeof FREE.journeyStations === 'number' ? FREE.journeyStations : Number.POSITIVE_INFINITY;
export const FREE_DAILY_CHAT_MESSAGES = FREE.dailyChatMessages ?? Number.POSITIVE_INFINITY;
/** Trial length comes from the single switch in plans.ts (TRIAL.days, 0 = off). */
export const TRIAL_DAYS = TRIAL.days;
export const TRIAL_TIER: Tier = 'premium';

/** Which paid plan a legacy tier is priced as. `free` has no plan. */
export const TIER_PLAN: Record<Tier, PlanId | null> = { free: null, premium: LEGACY_TIER_PLAN.premium, pro: LEGACY_TIER_PLAN.pro };

/** Full list price in ILS for a legacy tier, read from plans.ts. */
export function tierPriceIls(tier: Tier, interval: BillingInterval): number {
  const id = TIER_PLAN[tier];
  if (!id) return 0;
  const plan = getPlan(id);
  return interval === 'annual' ? plan.annualIls : plan.monthlyIls;
}

/**
 * The one switch for plan enforcement (stations, guides, daily chat messages, monthly AI spend cap):
 *   unset / anything else → 'off'    (default: everyone keeps full access, no extra DB work)
 *   BILLING_ENFORCE=shadow → 'shadow' (count and log "would block", never block)
 *   BILLING_ENFORCE=1      → 'on'     (enforce)
 */
export type BillingEnforceMode = 'off' | 'shadow' | 'on';
export function billingEnforceMode(env: Record<string, string | undefined> = process.env): BillingEnforceMode {
  const v = env.BILLING_ENFORCE?.trim();
  if (v === '1') return 'on';
  if (v === 'shadow') return 'shadow';
  return 'off';
}

/** Billing is enforced only when BILLING_ENFORCE=1 (until a provider is live, everyone keeps full access). */
export function billingEnforced(): boolean {
  return billingEnforceMode() === 'on';
}
