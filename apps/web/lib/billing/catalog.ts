/**
 * NuraWell plan catalog: THE single source of truth for plan ids, Hebrew names, prices and entitlements.
 *
 * Everything else derives from this file:
 *  - `./plans.ts`  (pricing page: display, launch discount, parent purchase link)
 *  - `./tiers.ts`  (legacy `subscriptions.tier` names free/premium/pro, mapped through LEGACY_TIER_PLAN)
 *  - `./entitlements.ts` (server-side enforcement: daily chat messages, monthly AI spend cap, stations, guides)
 *  - DB `billing_plans` (dark @saas/billing platform): migration 000277 upserts the same codes/prices/entitlements;
 *    tests/billing-catalog.test.ts fails if the two drift.
 *
 * Prices are ILS including VAT. No payment provider is connected yet: nothing here moves money.
 */

export type PlanId = 'free' | 'basic' | 'whatsapp' | 'premium';
export type PaidPlanId = Exclude<PlanId, 'free'>;

/** What a plan allows. Every plan defines every key (tests enforce it). */
export type PlanEntitlements = {
  /** Almog chat messages per Israeli calendar day. null = no daily cap (fair use via the monthly AI budget). */
  dailyChatMessages: number | null;
  /** Monthly AI spend cap in USD (measured cost in ai_usage_events, Israeli calendar month). Internal fair-use guard. */
  monthlyAiBudgetUsd: number;
  /** Journey stations open to the plan: the first N (by order) or 'all'. */
  journeyStations: number | 'all';
  /** Guide library. */
  guides: boolean;
  /** Almog reaches out on his own (follow-ups, reminders, check-ins). */
  proactiveAlmog: boolean;
  /** Follow-up and seasonal tracks Almog builds. */
  followupTracks: boolean;
  /** Priority / larger models where available. */
  priorityModels: boolean;
  /** Almog on WhatsApp. No WhatsApp channel exists yet: shown as "בקרוב". */
  whatsapp: boolean;
  /** Phone minutes with Almog per month. No phone channel yet: shown as "בקרוב". */
  phoneMinutesMonthly: number;
  /** "רגע, קשה לי עכשיו" (SOS). Always on for every plan: a safety feature is never sold. */
  sos: true;
};

export const ENTITLEMENT_KEYS = [
  'dailyChatMessages',
  'monthlyAiBudgetUsd',
  'journeyStations',
  'guides',
  'proactiveAlmog',
  'followupTracks',
  'priorityModels',
  'whatsapp',
  'phoneMinutesMonthly',
  'sos',
] as const satisfies readonly (keyof PlanEntitlements)[];

export type CatalogPlan = {
  id: PlanId;
  nameHe: string;
  taglineHe: string;
  /** Monthly list price, ILS incl. VAT. 0 only for the free plan. */
  monthlyIls: number;
  /** Prepaid annual price, ILS incl. VAT (fixed, not 12 × monthly). */
  annualIls: number;
  /** Offered on /pricing and accepted by checkout. A plan can exist in the data model without being sold. */
  sold: boolean;
  /** `billing_plans.code` in the DB (dark billing platform). Null for the free plan (never purchasable). */
  dbCode: 'basic' | 'whatsapp' | 'phone' | null;
  badgeHe?: string;
  highlighted?: boolean;
  /** Extra marketing lines that are not entitlements (shown after the entitlement lines). */
  extrasHe: string[];
  entitlements: PlanEntitlements;
};

/** Display/rank order: free → highest. */
export const PLAN_CATALOG: readonly CatalogPlan[] = [
  {
    id: 'free',
    nameHe: 'חינם',
    taglineHe: 'להתחיל את הדרך',
    monthlyIls: 0,
    annualIls: 0,
    sold: false,
    dbCode: null,
    extrasHe: [],
    entitlements: {
      dailyChatMessages: 20,
      monthlyAiBudgetUsd: 1,
      journeyStations: 1,
      guides: false,
      proactiveAlmog: false,
      followupTracks: false,
      priorityModels: false,
      whatsapp: false,
      phoneMinutesMonthly: 0,
      sos: true,
    },
  },
  {
    id: 'basic',
    nameHe: 'בסיסי',
    taglineHe: 'המסע המלא עם אלמוג באפליקציה',
    monthlyIls: 179,
    annualIls: 1490,
    sold: true,
    dbCode: 'basic',
    badgeHe: 'הכי משתלם',
    highlighted: true,
    extrasHe: ['"התוכנית שלך": תוכנית אישית שמתעדכנת'],
    entitlements: {
      dailyChatMessages: null,
      monthlyAiBudgetUsd: 10,
      journeyStations: 'all',
      guides: true,
      proactiveAlmog: true,
      followupTracks: true,
      priorityModels: false,
      whatsapp: false,
      phoneMinutesMonthly: 0,
      sos: true,
    },
  },
  {
    // Kept in the data model (existing subscribers, legacy tier 'pro', DB code) but NOT sold: there is no WhatsApp channel yet.
    id: 'whatsapp',
    nameHe: 'בסיסי + WhatsApp',
    taglineHe: 'אלמוג איתך גם ב-WhatsApp',
    monthlyIls: 199,
    annualIls: 1690,
    sold: false,
    dbCode: 'whatsapp',
    extrasHe: [],
    entitlements: {
      dailyChatMessages: null,
      monthlyAiBudgetUsd: 12,
      journeyStations: 'all',
      guides: true,
      proactiveAlmog: true,
      followupTracks: true,
      priorityModels: false,
      whatsapp: true,
      phoneMinutesMonthly: 0,
      sos: true,
    },
  },
  {
    id: 'premium',
    nameHe: 'פרימיום עם שיחות',
    taglineHe: 'ליווי מקסימלי, גם בשיחת טלפון',
    monthlyIls: 449,
    annualIls: 3790,
    sold: true,
    dbCode: 'phone',
    extrasHe: [],
    entitlements: {
      dailyChatMessages: null,
      monthlyAiBudgetUsd: 25,
      journeyStations: 'all',
      guides: true,
      proactiveAlmog: true,
      followupTracks: true,
      priorityModels: true,
      whatsapp: true,
      phoneMinutesMonthly: 30,
      sos: true,
    },
  },
];

/** Legacy `subscriptions.tier` → catalog plan. "premium" as a legacy tier is the basic plan, NOT the premium plan. */
export const LEGACY_TIER_PLAN = { free: 'free', premium: 'basic', pro: 'whatsapp' } as const satisfies Record<'free' | 'premium' | 'pro', PlanId>;

/** Plan granted to staff (admin/test). Staff are also exempt from every limit. */
export const STAFF_PLAN: PlanId = 'premium';
/** Plan for a paying member whose exact plan is unknown (e.g. a parent license without a recorded plan). */
export const DEFAULT_PAID_PLAN: PaidPlanId = 'basic';

export function catalogPlan(id: PlanId): CatalogPlan {
  return PLAN_CATALOG.find((p) => p.id === id)!;
}
export function isCatalogPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && PLAN_CATALOG.some((p) => p.id === v);
}
/** Catalog plan for a DB / purchase code ('phone' → premium) or a plan id. Null when it names no plan. */
export function planIdFromDbCode(code: string | null | undefined): PlanId | null {
  if (!code) return null;
  const byCode = PLAN_CATALOG.find((p) => p.dbCode === code);
  if (byCode) return byCode.id;
  return isCatalogPlanId(code) ? code : null;
}
/** Rank for "highest plan wins". */
export function planRank(id: PlanId): number {
  return PLAN_CATALOG.findIndex((p) => p.id === id);
}
export function soldPlans(): CatalogPlan[] {
  return PLAN_CATALOG.filter((p) => p.sold);
}

/**
 * `billing_plans.features` for a plan, in the @saas/billing shape (Record<string, boolean | number>, where `true`
 * means unlimited for quota()). Keeps the original keys (almog_chat, journey, whatsapp, phone_minutes).
 */
export function planFeaturesJson(p: CatalogPlan): Record<string, boolean | number> {
  const e = p.entitlements;
  return {
    almog_chat: true,
    journey: true,
    whatsapp: e.whatsapp,
    phone_minutes: e.phoneMinutesMonthly,
    daily_chat_messages: e.dailyChatMessages ?? true,
    monthly_ai_budget_usd: e.monthlyAiBudgetUsd,
    journey_stations: e.journeyStations === 'all' ? true : e.journeyStations,
    guides: e.guides,
    proactive_almog: e.proactiveAlmog,
    followup_tracks: e.followupTracks,
    priority_models: e.priorityModels,
    sos: true,
  };
}

/** Price in agorot (DB unit) for a plan and interval. */
export function priceAgorot(p: CatalogPlan, interval: 'monthly' | 'annual'): number {
  return Math.round((interval === 'annual' ? p.annualIls : p.monthlyIls) * 100);
}

/**
 * Hebrew lines describing a plan's entitlements, for /pricing. With `relativeTo`, only what differs is listed,
 * after a "כל מה שב…" line. The monthly AI budget is an internal fair-use guard and is not listed.
 */
export function entitlementLinesHe(p: CatalogPlan, relativeTo?: CatalogPlan): string[] {
  const e = p.entitlements;
  const b = relativeTo?.entitlements;
  const lines: string[] = relativeTo ? [`כל מה שב${relativeTo.nameHe}`] : [];
  const changed = <K extends keyof PlanEntitlements>(k: K) => !b || b[k] !== e[k];
  if (changed('journeyStations')) {
    lines.push(e.journeyStations === 'all' ? 'כל 14 תחנות המסע ושיעורי הווידאו' : e.journeyStations === 1 ? 'תחנת הבסיס במסע' : `${e.journeyStations} התחנות הראשונות במסע`);
  }
  if (changed('dailyChatMessages')) {
    lines.push(e.dailyChatMessages == null ? 'אלמוג זמין 24/7 בצ׳אט, בלי מכסה יומית' : `עד ${e.dailyChatMessages} הודעות לאלמוג ביום`);
  }
  if (!relativeTo) lines.push(...p.extrasHe);
  if (e.guides && changed('guides')) lines.push('ספריית המדריכים');
  if (e.proactiveAlmog && changed('proactiveAlmog')) lines.push('מעקב יזום ותזכורות מאלמוג');
  if (e.followupTracks && changed('followupTracks')) lines.push('מסלולי המשך שאלמוג בונה במיוחד');
  if (e.priorityModels && changed('priorityModels')) lines.push('מודלים מתקדמים בעדיפות');
  if (e.whatsapp && changed('whatsapp')) lines.push('אלמוג ב-WhatsApp (בקרוב)');
  if (e.phoneMinutesMonthly > 0 && changed('phoneMinutesMonthly')) lines.push(`${e.phoneMinutesMonthly} דקות שיחת טלפון עם אלמוג בחודש (בקרוב)`);
  if (!relativeTo) lines.push('כפתור "רגע קשה" תמיד פתוח');
  if (relativeTo) lines.push(...p.extrasHe);
  return lines;
}
