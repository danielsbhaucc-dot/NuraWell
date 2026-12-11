import { ProductLink, type Verdict } from '@core/product-link';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Phase 2b — parent-platform license enforcement for NuraWell.
 * Layers (all must say "enforce" before anyone can be blocked):
 *   1. env PLATFORM_LICENSE_MODE === 'enforce'   (arm; needs a deploy)
 *   2. DB public.platform_link_settings.mode      (kill switch; 'shadow' disarms instantly, cached ≤30 s)
 *   3. DB scope: 'test' ⇒ only app_metadata.pl_enforce_test identities; 'all' ⇒ everyone (owner-approved only)
 * Never blocked: role=admin (owner/ops). Fail-open: settings unreadable, status never loaded (no_status) or
 * stale beyond MAX_STALE + grace (stale_status), any error. The license id lives in app_metadata.pl_lic
 * (server-written only; users cannot edit app_metadata).
 */
const DEFAULT_PRODUCT_ID = 'nurawell';
/** Product id on the parent registry: PLATFORM_PRODUCT_ID when it is a well-formed id, else 'nurawell'. */
export function productIdFrom(env: Record<string, string | undefined>): string {
  const raw = env.PLATFORM_PRODUCT_ID?.trim() ?? '';
  return /^[a-z0-9-]{2,40}$/.test(raw) ? raw : DEFAULT_PRODUCT_ID;
}
const SETTINGS_TTL_MS = 30_000;
const STATUS_PUBLIC_JWK = { kty: 'EC', crv: 'P-256', x: 'BBkaKRyCVQGtBwmLHmXFF0FnX-5LQZayAbZIjW3stvw', y: 'X_ed_4mON3I-7bSob8rreWnP48DldEZNTPNc1fBI1KM' } as const;

/** Published parent key, unless a local test run injects its own public JWK. A private key is never accepted. */
export function statusPublicJwk(env: Record<string, string | undefined>): JsonWebKey {
  const raw = env.PRODUCT_LINK_STATUS_JWK?.trim();
  if (!raw) return STATUS_PUBLIC_JWK;
  try {
    const parsed = JSON.parse(raw) as JsonWebKey;
    if (parsed.kty !== 'EC' || parsed.crv !== 'P-256' || typeof parsed.x !== 'string' || typeof parsed.y !== 'string') return STATUS_PUBLIC_JWK;
    if (typeof (parsed as { d?: unknown }).d === 'string') return STATUS_PUBLIC_JWK;
    return { kty: 'EC', crv: 'P-256', x: parsed.x, y: parsed.y };
  } catch {
    return STATUS_PUBLIC_JWK;
  }
}
const OUTAGE = new Set(['no_status', 'stale_status']);

export type Settings = { mode: 'shadow' | 'enforce'; scope: 'test' | 'all' };
export type GateUser = { id: string; app_metadata?: Record<string, unknown> | null };
export type GateDecision = { block: boolean; why: 'off' | 'admin' | 'out_of_scope' | 'outage' | 'licensed' | 'unlicensed'; reason?: Verdict['reason'] };

const asLic = (v: unknown): string | null => (typeof v === 'string' && /^[A-Za-z0-9_~-]{6,80}$/.test(v) ? v : null);

/** Pure decision: easy to test, no I/O. */
export function decideGate(envMode: string | undefined, settings: Settings | null, user: GateUser, role: string | null | undefined, verdict: (() => Promise<Verdict>) | Verdict | null): Promise<GateDecision> | GateDecision {
  if (envMode !== 'enforce' || !settings || settings.mode !== 'enforce') return { block: false, why: 'off' };
  if (role === 'admin') return { block: false, why: 'admin' };
  if (settings.scope !== 'all' && user.app_metadata?.pl_enforce_test !== true) return { block: false, why: 'out_of_scope' };
  const fin = (v: Verdict | null): GateDecision => {
    if (!v || OUTAGE.has(v.reason)) return { block: false, why: 'outage', reason: v?.reason };
    return v.reason === 'active' ? { block: false, why: 'licensed', reason: v.reason } : { block: true, why: 'unlicensed', reason: v.reason };
  };
  if (typeof verdict === 'function') return verdict().then(fin, () => fin(null));
  return fin(verdict);
}

let cached: { at: number; value: Settings | null } | null = null;
async function readSettings(nowMs: number): Promise<Settings | null> {
  if (cached && nowMs - cached.at < SETTINGS_TTL_MS) return cached.value;
  let value: Settings | null = null;
  try {
    const { data, error } = await createAdminClient().from('platform_link_settings').select('mode, scope').eq('id', 1).maybeSingle();
    if (!error && data && (data.mode === 'shadow' || data.mode === 'enforce') && (data.scope === 'test' || data.scope === 'all')) value = { mode: data.mode, scope: data.scope };
  } catch { value = null; }
  cached = { at: nowMs, value };
  return value;
}

let link: Promise<ProductLink | null> | null = null;
let lastForced = 0;
function getLink(env: Record<string, string | undefined>): Promise<ProductLink | null> {
  link ??= (async () => {
    const base = (env.CENTRAL_SUPABASE_URL ?? '').replace(/\/$/, '');
    if (!base.startsWith('https://') || !env.PRODUCT_LINK_KEY_ID || !env.PRODUCT_LINK_SECRET) return null;
    const publicKey = await crypto.subtle.importKey('jwk', statusPublicJwk(env), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return new ProductLink({
      productId: productIdFrom(env), keyId: env.PRODUCT_LINK_KEY_ID, secret: env.PRODUCT_LINK_SECRET, version: '0.0.0', instance: 'web',
      mode: 'enforce', enforceApproved: true, timeoutMs: 3000,
      endpoint: `${base}/functions/v1/product-link`, statusUrl: `${base}/functions/v1/admin-api/license-status`, publicKey,
    });
  })().catch(() => null);
  return link;
}

/** Reason on the signed license status for this id. `no_status` when the status cannot be checked. Never throws. */
export async function licenseReasonFor(lic: string, env: Record<string, string | undefined> = process.env): Promise<string> {
  try {
    const link = await getLink(env);
    if (!link) return 'no_status';
    return (await link.check('*', { lic })).reason;
  } catch {
    return 'no_status';
  }
}

/** Runtime gate. Never throws; any failure ⇒ allow. */
// skipcq: JS-0067 -- ES module export, not a global
export async function licenseGate(user: GateUser, role: string | null | undefined, env: Record<string, string | undefined> = process.env): Promise<GateDecision> {
  try {
    if (env.PLATFORM_LICENSE_MODE !== 'enforce') return { block: false, why: 'off' };
    const settings = await readSettings(Date.now());
    const decision = await decideGate(env.PLATFORM_LICENSE_MODE, settings, user, role, async () => {
      const link = await getLink(env);
      if (!link) throw new Error('no_link');
      const lic = asLic(user.app_metadata?.pl_lic);
      const verdict = await link.check('*', { lic });
      // A license bought minutes ago is not in the cached status yet: pull a fresh copy (at most every 15 s) and re-check.
      if (verdict.reason === 'unknown_license' && Date.now() - lastForced > 15_000) { lastForced = Date.now(); if (await link.refresh()) return link.check('*', { lic }); }
      return verdict;
    });
    if (decision.why === 'outage') console.warn('[license-gate]', { why: 'outage', reason: decision.reason ?? 'error' });
    if (decision.block) console.info('[license-gate]', { why: 'blocked', reason: decision.reason });
    return decision;
  } catch {
    return { block: false, why: 'outage' };
  }
}

/** Role lookup (service role; the profile row is the source of truth for admin). Null on any error. */
export async function profileRole(userId: string): Promise<string | null> {
  try {
    const { data } = await createAdminClient().from('profiles').select('role').eq('id', userId).maybeSingle();
    return typeof data?.role === 'string' ? data.role : null;
  } catch { return null; }
}

/** No default: until the parent site has a public NuraWell purchase page, the button is hidden. */
export function purchaseUrl(env: Record<string, string | undefined> = process.env): string | null {
  const u = env.PLATFORM_PURCHASE_URL ?? '';
  return /^https:\/\/[a-z0-9.-]+(\/[\w./?=&%-]*)?$/i.test(u) ? u : null;
}
