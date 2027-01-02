/**
 * NuraWell paid plans for display (/pricing, profile card) and the parent purchase link.
 * Plan ids, names, prices and entitlements come from `./catalog.ts` (the single source of truth); this file
 * adds only presentation: launch discount, trial switch, purchase link, price math. Prices in ILS incl. VAT.
 * Limits are enforced server-side in `./entitlements.ts` (behind BILLING_ENFORCE).
 */
import { DEFAULT_PAID_PLAN, PLAN_CATALOG, catalogPlan, entitlementLinesHe, planIdFromDbCode, type CatalogPlan, type PaidPlanId, type PlanEntitlements } from './catalog';

export type PlanId = PaidPlanId;
export type PlanInterval = 'monthly' | 'annual';

export const PLAN_DEFAULT: PlanId = DEFAULT_PAID_PLAN;
/** Launch price: percent off for the first N months. Set percentOff to 0 to turn off. */
export const LAUNCH_DISCOUNT = { percentOff: 40, months: 3 };
export const EXTRA_MINUTES = { minutes: 30, priceIls: 129, comingSoon: true };
/**
 * Free trial — OFF (days: 0). The single switch: set days > 0 to turn it on. Then /pricing shows the trial
 * line, the purchase link carries `trial=<days>`, and the local trial route (dark billing platform) uses the
 * same number. While 0, nothing about a trial is shown and the trial route refuses.
 */
export const TRIAL = { days: 0 };
export function trialEnabled(t: { days: number } = TRIAL): boolean {
  return Number.isInteger(t.days) && t.days > 0;
}

/** Plan value the parent purchase page accepts (`?plan=basic|whatsapp|phone`, agreed with the parent team). */
export const PURCHASE_PLAN_CODE = Object.fromEntries(
  PLAN_CATALOG.filter((c) => c.id !== 'free').map((c) => [c.id, c.dbCode]),
) as Record<PlanId, 'basic' | 'whatsapp' | 'phone'>;

/**
 * Link from a /pricing card to the parent purchase page, carrying `plan` (and `trial` when the trial is on).
 * The parent ignores unknown values, so the link works before its plan picker ships. Null when no safe https
 * purchase URL is configured, or when the plan is not sold.
 */
export function purchaseHref(base: string | null | undefined, plan: PlanId, trial: { days: number } = TRIAL): string | null {
  if (!catalogPlan(plan).sold) return null;
  if (!base || !/^https:\/\//i.test(base)) return null;
  let u: URL;
  try { u = new URL(base); } catch { return null; }
  u.searchParams.set('plan', PURCHASE_PLAN_CODE[plan]);
  if (trialEnabled(trial)) u.searchParams.set('trial', String(trial.days));
  return u.toString();
}

export type PlanConfig = {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyIls: number;
  /** Prepaid annual price in ILS (fixed). */
  annualIls: number;
  badge?: string;
  highlighted?: boolean;
  /** In the data model but not sold (e.g. WhatsApp: no channel yet). Never shown with a buy button. */
  comingSoon?: boolean;
  includedMinutes?: number;
  /** Display lines, derived from the plan's entitlements in catalog.ts. */
  features: string[];
  entitlements: PlanEntitlements;
};

function toPlanConfig(c: CatalogPlan, relativeTo?: CatalogPlan): PlanConfig {
  const features = entitlementLinesHe(c, relativeTo);
  if (c.entitlements.phoneMinutesMonthly > 0) features.push(`אפשר להוסיף ${EXTRA_MINUTES.minutes} דקות ב-₪${EXTRA_MINUTES.priceIls} (בקרוב)`);
  return {
    id: c.id as PlanId,
    name: c.nameHe,
    tagline: c.taglineHe,
    monthlyIls: c.monthlyIls,
    annualIls: c.annualIls,
    ...(c.badgeHe ? { badge: c.badgeHe } : {}),
    ...(c.highlighted ? { highlighted: true } : {}),
    ...(c.sold ? {} : { comingSoon: true }),
    ...(c.entitlements.phoneMinutesMonthly > 0 ? { includedMinutes: c.entitlements.phoneMinutesMonthly } : {}),
    features,
    entitlements: c.entitlements,
  };
}

/** Every paid plan in the data model (catalog order), sold or not. Prices for MRR and the profile card come from here. */
export const PLANS: PlanConfig[] = PLAN_CATALOG.filter((c) => c.id !== 'free').map((c) => toPlanConfig(c, c.id === 'basic' ? undefined : catalogPlan('basic')));
/** Plans offered on /pricing (WhatsApp is not sold: there is no WhatsApp channel yet). */
export const SOLD_PLANS: PlanConfig[] = PLANS.filter((p) => !p.comingSoon);
/** The free plan's lines, for the "without a subscription" note on /pricing. */
export const FREE_PLAN_LINES: string[] = entitlementLinesHe(catalogPlan('free'));

/** Plan shown first / pre-selected on mobile. */
export const MOBILE_FEATURED: PlanId = 'basic';

export function getPlan(id: string | null | undefined): PlanConfig {
  return PLANS.find((p) => p.id === id) ?? PLANS.find((p) => p.id === PLAN_DEFAULT)!;
}
export function isPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && PLANS.some((p) => p.id === v);
}

/** Display plan for a DB plan code ('phone' → premium) or plan id, or null when the code names no paid plan. */
export function planIdFromCode(code: string | null | undefined): PlanId | null {
  const id = planIdFromDbCode(code);
  return id && id !== 'free' ? id : null;
}

export type PlanPrice = {
  full: number;
  launch: number | null;
  per: 'month' | 'year';
  monthlyEquivalent: number;
  /** Percent saved vs paying monthly × 12. Only set for annual. */
  savePercent: number | null;
  /** 12 × monthly (strikethrough comparison for annual). */
  monthlyYearTotal: number | null;
};

/** Percent saved on annual vs 12× monthly (rounded). */
export function annualSavePercent(p: PlanConfig): number {
  const yearMonthly = p.monthlyIls * 12;
  if (yearMonthly <= 0) return 0;
  return Math.round(((yearMonthly - p.annualIls) / yearMonthly) * 100);
}

/** Largest annual save % across sold plans — for the interval toggle badge. */
export function maxAnnualSavePercent(): number {
  return Math.max(...SOLD_PLANS.map(annualSavePercent));
}

export function planPrice(p: PlanConfig, interval: PlanInterval): PlanPrice {
  const off = LAUNCH_DISCOUNT.percentOff;
  if (interval === 'annual') {
    const monthlyYearTotal = p.monthlyIls * 12;
    return {
      full: p.annualIls,
      launch: null,
      per: 'year',
      monthlyEquivalent: Math.round(p.annualIls / 12),
      savePercent: annualSavePercent(p),
      monthlyYearTotal,
    };
  }
  const launch = off > 0 ? Math.round(p.monthlyIls * (1 - off / 100)) : null;
  return {
    full: p.monthlyIls,
    launch,
    per: 'month',
    monthlyEquivalent: launch ?? p.monthlyIls,
    savePercent: null,
    monthlyYearTotal: null,
  };
}
