/**
 * Server-side plan entitlements. Plan data comes only from `./catalog.ts`.
 *
 *  - resolveUserPlan: which catalog plan a user has (staff → local subscription/trial → parent license → free).
 *  - getEntitlements / canAccessStation / hasFeature: content gates (journey stations, guides).
 *  - checkChatEntitlement / chatPlanLimitResponse: daily Almog messages + monthly AI spend cap for /api/v1/ai/chat.
 *  - checkAiSpendEntitlement / aiSpendLimitResponse: the monthly spend cap alone, for other user-triggered AI routes.
 *
 * One switch, BILLING_ENFORCE (see billingEnforceMode in ./tiers.ts): off by default (no DB work at all),
 * 'shadow' counts and logs, '1' enforces. Chat checks fail OPEN on any infra error (logged), staff are exempt,
 * and a message with crisis signals is never blocked.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { LEGACY_TIER_PLAN, STAFF_PLAN, DEFAULT_PAID_PLAN, catalogPlan, planIdFromDbCode, planRank, type PlanEntitlements, type PlanId } from './catalog';
import { billingEnforced, billingEnforceMode, featuresOf, type BillingEnforceMode, type Feature, type Tier, type BillingInterval } from './tiers';
import { planLimitBody, type PlanLimitReason } from './plan-limit';
import { detectCrisisSignals } from '@/lib/module-api/agent/lib-safety-crisis-detector';

export type SubscriptionRow = {
  id: string;
  user_id: string;
  tier: Tier;
  /** billing_plans.code ('basic' | 'whatsapp' | 'phone') when set by the billing platform; wins over `tier`. */
  plan_code?: string | null;
  billing_interval: BillingInterval | null;
  status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired' | 'ended';
  provider: string;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
};

export type Entitlements = {
  tier: Tier;
  /** Catalog plan in effect for limits (the plan the user has, or the staff plan). */
  planId: PlanId;
  planEntitlements: PlanEntitlements;
  source: 'subscription' | 'trial' | 'free' | 'staff' | 'not_enforced';
  subscription: SubscriptionRow | null;
  trialUsed: boolean;
  features: Feature[];
  enforced: boolean;
};

const SUB_COLS = 'id, user_id, tier, plan_code, billing_interval, status, provider, trial_ends_at, current_period_end, cancel_at_period_end';

/** Catalog plan a subscription row grants: plan_code when it names a plan, else the legacy tier. */
export function planOfSubscription(r: Pick<SubscriptionRow, 'tier' | 'plan_code'>): PlanId {
  return planIdFromDbCode(r.plan_code) ?? LEGACY_TIER_PLAN[r.tier] ?? 'free';
}

/** Pure: which subscription row (if any) grants access right now. Highest plan wins. */
export function effectiveSubscription(rows: SubscriptionRow[], now = new Date()): SubscriptionRow | null {
  const t = now.getTime();
  const live = rows.filter((r) => {
    if (r.status === 'trialing') return !!r.trial_ends_at && Date.parse(r.trial_ends_at) > t;
    if (r.status === 'active' || r.status === 'past_due' || r.status === 'canceled')
      return !r.current_period_end || Date.parse(r.current_period_end) > t; // canceled = until period end
    return false;
  });
  return live.sort((a, b) => planRank(planOfSubscription(b)) - planRank(planOfSubscription(a)))[0] ?? null;
}

const isStaffRole = (role: string | null | undefined) => role === 'admin' || role === 'test';

export function computeEntitlements(
  rows: SubscriptionRow[],
  role: string | null | undefined,
  opts: { now?: Date; enforced?: boolean } = {}
): Entitlements {
  const enforced = opts.enforced ?? billingEnforced();
  const sub = effectiveSubscription(rows, opts.now);
  const trialUsed = rows.some((r) => r.trial_ends_at);
  const full = catalogPlan(STAFF_PLAN).entitlements;
  if (isStaffRole(role)) {
    return { tier: 'pro', planId: STAFF_PLAN, planEntitlements: full, source: 'staff', subscription: sub, trialUsed, features: featuresOf(full), enforced };
  }
  const tier: Tier = sub?.tier ?? 'free';
  const planId: PlanId = sub ? planOfSubscription(sub) : 'free';
  const planEntitlements = catalogPlan(planId).entitlements;
  const source = sub ? (sub.status === 'trialing' ? 'trial' : 'subscription') : 'free';
  if (!enforced) {
    return { tier, planId, planEntitlements, source: sub ? source : 'not_enforced', subscription: sub, trialUsed, features: featuresOf(full), enforced };
  }
  return { tier, planId, planEntitlements, source, subscription: sub, trialUsed, features: featuresOf(planEntitlements), enforced };
}

export async function getEntitlements(admin: SupabaseClient, userId: string, now = new Date()): Promise<Entitlements> {
  const [{ data: rows }, { data: profile }] = await Promise.all([
    admin.from('subscriptions').select(SUB_COLS).eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
    admin.from('profiles').select('role').eq('id', userId).maybeSingle(),
  ]);
  return computeEntitlements((rows ?? []) as SubscriptionRow[], (profile as { role?: string } | null)?.role, { now });
}

export function hasFeature(e: Entitlements, f: Feature): boolean {
  return e.features.includes(f);
}

/** Content gating: a plan opens the first N stations (by order index, 0-based) or all of them. */
export function canAccessStation(e: Entitlements, stationIndex: number): boolean {
  if (hasFeature(e, 'journey_all_stations')) return true;
  const n = e.planEntitlements.journeyStations;
  return n === 'all' || stationIndex < n;
}

// ---------------------------------------------------------------------------------------------------------------
// Plan resolution (all sources) and usage limits
// ---------------------------------------------------------------------------------------------------------------

export type PlanSource = 'staff' | 'subscription' | 'trial' | 'license' | 'free';
export type ResolvedPlan = { planId: PlanId; source: PlanSource; exempt: boolean; entitlements: PlanEntitlements };

type AppMetadata = Record<string, unknown> | null | undefined;
export type ResolveOpts = {
  now?: Date;
  /** The session user's app_metadata (holds the parent license id `pl_lic`). Looked up when omitted. */
  appMetadata?: AppMetadata;
  /** Parent license verdict reason for a license id (default: lib/central/license-gate licenseReasonFor). */
  licenseReason?: (lic: string) => Promise<string>;
};

const LIC = /^[A-Za-z0-9_~-]{6,80}$/;
/** Verdicts that cannot tell us anything (parent unreachable): treated as licensed, never as free. */
const LICENSE_OUTAGE = new Set(['no_status', 'stale_status']);

async function defaultLicenseReason(lic: string): Promise<string> {
  const { licenseReasonFor } = await import('@/lib/central/license-gate');
  return licenseReasonFor(lic);
}

async function appMetadataOf(admin: SupabaseClient, userId: string): Promise<AppMetadata> {
  try {
    const { data } = await admin.auth.admin.getUserById(userId);
    return (data?.user?.app_metadata as AppMetadata) ?? null;
  } catch {
    return null;
  }
}

/**
 * The user's plan, from (in order): staff role → live local subscription/trial (subscriptions.plan_code or legacy
 * tier) → active parent license (plan recorded on profiles.plan, else basic) → free.
 * Throws on DB errors; callers decide whether to fail open.
 */
export async function resolveUserPlan(admin: SupabaseClient, userId: string, opts: ResolveOpts = {}): Promise<ResolvedPlan> {
  const now = opts.now ?? new Date();
  const [subs, prof] = await Promise.all([
    admin.from('subscriptions').select(SUB_COLS).eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
    admin.from('profiles').select('role, plan').eq('id', userId).maybeSingle(),
  ]);
  if (subs.error) throw new Error(`subscriptions_read_failed:${subs.error.code ?? ''}`);
  if (prof.error) throw new Error(`profile_read_failed:${prof.error.code ?? ''}`);
  const profile = (prof.data ?? null) as { role?: string | null; plan?: string | null } | null;
  const plan = (planId: PlanId, source: PlanSource): ResolvedPlan => ({ planId, source, exempt: source === 'staff', entitlements: catalogPlan(planId).entitlements });

  if (isStaffRole(profile?.role)) return plan(STAFF_PLAN, 'staff');
  const sub = effectiveSubscription((subs.data ?? []) as SubscriptionRow[], now);
  if (sub) return plan(planOfSubscription(sub), sub.status === 'trialing' ? 'trial' : 'subscription');

  const meta = opts.appMetadata !== undefined ? opts.appMetadata : await appMetadataOf(admin, userId);
  const lic = typeof meta?.pl_lic === 'string' && LIC.test(meta.pl_lic) ? meta.pl_lic : null;
  if (lic) {
    const reason = await (opts.licenseReason ?? defaultLicenseReason)(lic).catch(() => 'no_status');
    if (reason === 'active' || LICENSE_OUTAGE.has(reason)) {
      const recorded = planIdFromDbCode(profile?.plan);
      return plan(recorded && recorded !== 'free' ? recorded : DEFAULT_PAID_PLAN, 'license');
    }
  }
  return plan('free', 'free');
}

/** Israeli calendar date (YYYY-MM-DD) of an instant. */
export function israelDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** UTC instant of 00:00 Israel time on a given Israeli calendar date (handles DST: UTC+2 / UTC+3). */
function israelMidnightUtc(y: number, m: number, d: number): Date {
  const guess = Date.UTC(y, m - 1, d);
  const offsetAt = (t: number) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t));
    const get = (k: string) => Number(parts.find((p) => p.type === k)?.value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - t;
  };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t); // second pass settles the DST edge
  return new Date(t);
}

/** Next 00:00 Israel time after `now` (daily message counter reset). */
export function nextIsraelMidnight(now: Date): Date {
  const [y, m, d] = israelDay(now).split('-').map(Number);
  return israelMidnightUtc(y, m, d + 1);
}
/** 00:00 Israel time on the 1st of the current Israeli month (spend window start). */
export function israelMonthStart(now: Date): Date {
  const [y, m] = israelDay(now).split('-').map(Number);
  return israelMidnightUtc(y, m, 1);
}
/** 00:00 Israel time on the 1st of next Israeli month (spend cap reset). */
export function nextIsraelMonthStart(now: Date): Date {
  const [y, m] = israelDay(now).split('-').map(Number);
  return israelMidnightUtc(y, m + 1, 1);
}

export type EntitlementVerdict =
  | { ok: true; skipped?: 'not_enforced' | 'exempt' | 'shadow' | 'error'; planId?: PlanId; used?: number }
  | { ok: false; reason: PlanLimitReason; limit: number; resetAt: string; planId: PlanId };

export type CheckOpts = ResolveOpts & { mode?: BillingEnforceMode };

function logFailOpen(kind: string, userId: string, e: unknown) {
  console.warn('[billing/entitlement]', { stage: 'check_failed_open', kind, user_id: userId, error: e instanceof Error ? e.message : String(e) });
}

/**
 * Chat entitlement for one new user message. Atomically consumes one message from today's (Israel) counter
 * when allowed (RPC chat_entitlement_consume), and refuses when the daily limit or the monthly AI spend cap is
 * reached. Off → { ok: true } with no DB work. Shadow → never blocks, logs would-block. Infra error → fail open.
 */
export async function checkChatEntitlement(admin: SupabaseClient, userId: string, opts: CheckOpts = {}): Promise<EntitlementVerdict> {
  const mode = opts.mode ?? billingEnforceMode();
  if (mode === 'off') return { ok: true, skipped: 'not_enforced' };
  const now = opts.now ?? new Date();
  try {
    const plan = await resolveUserPlan(admin, userId, opts);
    if (plan.exempt) return { ok: true, skipped: 'exempt', planId: plan.planId };
    const { dailyChatMessages, monthlyAiBudgetUsd } = plan.entitlements;
    const { data, error } = await admin.rpc('chat_entitlement_consume', {
      p_user: userId,
      p_day: israelDay(now),
      p_daily_limit: dailyChatMessages,
      p_month_start: israelMonthStart(now).toISOString(),
      p_budget_usd: monthlyAiBudgetUsd,
    });
    if (error) throw new Error(`rpc_failed:${error.code ?? error.message}`);
    const row = (Array.isArray(data) ? data[0] : data) as { allowed?: boolean; reason?: string | null; used?: number } | null;
    if (!row || typeof row.allowed !== 'boolean') throw new Error('rpc_empty');
    if (row.allowed) return { ok: true, planId: plan.planId, used: row.used };
    const verdict: EntitlementVerdict =
      row.reason === 'spend_cap'
        ? { ok: false, reason: 'spend_cap', limit: monthlyAiBudgetUsd, resetAt: nextIsraelMonthStart(now).toISOString(), planId: plan.planId }
        : { ok: false, reason: 'daily_limit', limit: dailyChatMessages ?? 0, resetAt: nextIsraelMidnight(now).toISOString(), planId: plan.planId };
    if (mode === 'shadow') {
      console.info('[billing/entitlement]', { stage: 'would_block', kind: 'chat', user_id: userId, plan: plan.planId, reason: verdict.reason });
      return { ok: true, skipped: 'shadow', planId: plan.planId, used: row.used };
    }
    return verdict;
  } catch (e) {
    logFailOpen('chat', userId, e);
    return { ok: true, skipped: 'error' };
  }
}

/**
 * Monthly AI spend cap alone (no message counted), for user-triggered AI routes other than chat.
 * Same switch, exemptions and fail-open behaviour as checkChatEntitlement.
 */
export async function checkAiSpendEntitlement(admin: SupabaseClient, userId: string, opts: CheckOpts = {}): Promise<EntitlementVerdict> {
  const mode = opts.mode ?? billingEnforceMode();
  if (mode === 'off') return { ok: true, skipped: 'not_enforced' };
  const now = opts.now ?? new Date();
  try {
    const plan = await resolveUserPlan(admin, userId, opts);
    if (plan.exempt) return { ok: true, skipped: 'exempt', planId: plan.planId };
    const budget = plan.entitlements.monthlyAiBudgetUsd;
    const { data, error } = await admin.rpc('ai_spend_since_usd', { p_user: userId, p_since: israelMonthStart(now).toISOString() });
    if (error) throw new Error(`rpc_failed:${error.code ?? error.message}`);
    const spend = Number(Array.isArray(data) ? data[0] : data);
    if (!Number.isFinite(spend)) throw new Error('rpc_empty');
    if (spend < budget) return { ok: true, planId: plan.planId };
    if (mode === 'shadow') {
      console.info('[billing/entitlement]', { stage: 'would_block', kind: 'ai_spend', user_id: userId, plan: plan.planId, reason: 'spend_cap' });
      return { ok: true, skipped: 'shadow', planId: plan.planId };
    }
    return { ok: false, reason: 'spend_cap', limit: budget, resetAt: nextIsraelMonthStart(now).toISOString(), planId: plan.planId };
  } catch (e) {
    logFailOpen('ai_spend', userId, e);
    return { ok: true, skipped: 'error' };
  }
}

/** 402 JSON response for a refused verdict (Hebrew `message`, `upgrade_url: '/pricing'`). */
export function planLimitResponse(v: Extract<EntitlementVerdict, { ok: false }>): Response {
  return new Response(JSON.stringify(planLimitBody(v.reason, v.limit, v.resetAt)), {
    status: 402,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Last user text in a chat request body (UI messages with `parts` or `content`). Empty when not found. */
export function lastUserTextOf(body: unknown): string {
  const messages = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; parts?: unknown; content?: unknown } | null;
    if (!m || m.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.parts)) {
      return m.parts
        .map((p) => (p && typeof p === 'object' && (p as { type?: unknown }).type === 'text' ? String((p as { text?: unknown }).text ?? '') : ''))
        .join(' ');
    }
    return '';
  }
  return '';
}

type AdminArg = SupabaseClient | (() => SupabaseClient);
type SessionUser = { id: string; app_metadata?: Record<string, unknown> | null };
const adminOf = (a: AdminArg) => (typeof a === 'function' ? a() : a);

/**
 * For /api/v1/ai/chat, right after the rate limit: a 402 plan_limit Response, or null to continue.
 * `admin` may be a factory so nothing is created while enforcement is off. A message with crisis signals is
 * never refused (safety first; it is still counted).
 */
export async function chatPlanLimitResponse(admin: AdminArg, user: SessionUser, body: unknown, opts: CheckOpts = {}): Promise<Response | null> {
  const mode = opts.mode ?? billingEnforceMode();
  if (mode === 'off') return null;
  const v = await checkChatEntitlement(adminOf(admin), user.id, { appMetadata: user.app_metadata ?? null, ...opts, mode });
  if (v.ok) return null;
  if (detectCrisisSignals(lastUserTextOf(body)).redFlag) {
    console.info('[billing/entitlement]', { stage: 'crisis_bypass', user_id: user.id, reason: v.reason });
    return null;
  }
  return planLimitResponse(v);
}

/**
 * For other user-triggered AI routes (never SOS / crisis flows): a 402 plan_limit Response when the monthly AI
 * spend cap is reached, else null. Call after auth: `const capped = await aiSpendLimitResponse(createAdminClient, user); if (capped) return capped;`
 */
export async function aiSpendLimitResponse(admin: AdminArg, user: SessionUser, opts: CheckOpts = {}): Promise<Response | null> {
  const mode = opts.mode ?? billingEnforceMode();
  if (mode === 'off') return null;
  const v = await checkAiSpendEntitlement(adminOf(admin), user.id, { appMetadata: user.app_metadata ?? null, ...opts, mode });
  return v.ok ? null : planLimitResponse(v);
}
