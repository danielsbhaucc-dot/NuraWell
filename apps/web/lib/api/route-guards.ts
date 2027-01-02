import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { createSupabaseForApiRoute } from '../supabase/api-route-client';
import { hasActiveDemoAccessSession } from '../demo-access/active-session';

export type AuthenticatedApiResult = {
  supabase: Awaited<ReturnType<typeof createSupabaseForApiRoute>>['supabase'];
  user: User;
};

type GuardFail = { ok: false; response: NextResponse };
type SessionOk = { ok: true } & AuthenticatedApiResult;

/**
 * אימות אחיד ל-route handlers: עוגיות SSR או `Authorization: Bearer`.
 * מאפשר אפליקציית מובייל / סקריפטים בלי לשבור את הדפדפן.
 */
/** Session only (no license check). Admin routes use this: admins are never license-blocked. */
const resolveApiSession = async (request: Request): Promise<SessionOk | GuardFail> => {
  const { supabase, user, authError } = await createSupabaseForApiRoute(request);
  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }
  return { ok: true, supabase, user };
};

/**
 * Routes an UNLICENSED signed-in user must still reach: privacy rights (export / delete / consents / security),
 * buying a license, ending a demo, step-up approval, churn feedback, push unsubscribe.
 * Everything else that uses requireApiSession is product functionality and needs an active parent license.
 */
const LICENSE_EXEMPT_PREFIXES = [
  '/api/v1/account/',
  '/api/v1/billing/',
  '/api/v1/demo-access/',
  '/api/v1/stepup/',
  '/api/v1/churn-feedback',
  '/api/v1/push/',
  // privacy rights: a user without a licence can still see, move to the vault and delete their own sensitive details
  '/api/v1/secure-vault',
] as const;

export const licenseExemptPath = (pathname: string): boolean =>
  LICENSE_EXEMPT_PREFIXES.some((prefix) => pathname === prefix.replace(/\/$/, '') || pathname.startsWith(prefix));

const pathOf = (request: Request): string | null => {
  try { return new URL(request.url).pathname; } catch { return null; }
};

const LICENSE_REQUIRED = () => NextResponse.json({ error: 'license_required' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });

/**
 * Parent-license enforcement at the API layer (default deny for product routes), same gate as the dashboard
 * layout: armed only by env PLATFORM_LICENSE_MODE=enforce AND the DB kill switch; admins never blocked; fail-open
 * on parent outage. Without this, an unlicensed account blocked from the pages could still call product APIs directly.
 */
// skipcq: JS-R1005 -- three guard clauses + try/catch fail-open; splitting further hurts readability
const licenseRefusal = async (request: Request, user: User): Promise<NextResponse | null> => {
  const path = process.env.PLATFORM_LICENSE_MODE === 'enforce' ? pathOf(request) : null;
  if (path === null || licenseExemptPath(path)) return null;
  try {
    const { licenseGate, profileRole } = await import('@/lib/central/license-gate');
    const gate = await licenseGate(user, await profileRole(user.id));
    return gate.block ? LICENSE_REQUIRED() : null;
  } catch {
    return null; // same fail-open policy as licenseGate itself
  }
};

// skipcq: JS-0067 -- ES module export (route guard used by every user API route), not a global
export async function requireApiSession(request: Request): Promise<SessionOk | GuardFail> {
  const session = await resolveApiSession(request);
  if (!session.ok) return session;
  const parent = await parentSessionRefusal(request, session.supabase, session.user);
  if (parent) return { ok: false, response: parent };
  const refused = await licenseRefusal(request, session.user);
  if (refused) return { ok: false, response: refused };
  return session;
}

async function parentSessionRefusal(request: Request, supabase: AuthenticatedApiResult['supabase'], user: User): Promise<NextResponse | null> {
  const { accessClosed, signinMode } = await import('@/lib/central/parent-signin');
  if (!accessClosed(await signinMode())) return null;
  const { refuseParentSession } = await import('@/lib/central/parent-data-plane');
  const refused = await refuseParentSession(request, supabase, user);
  return refused ? (refused as NextResponse) : null;
}


export async function requireApiAdmin(request: Request, opts: { skipDeviceGate?: boolean } = {}): Promise<SessionOk | GuardFail> {
  // The recovery route stays reachable from a blocked IP (it still needs admin + step-up + a recovery code),
  // so a mistaken "זה לא אני" on the owner's own network can never lock him out.
  const blocked = !isRecoverPath(request) && (await adminIpBlocked(request));
  if (blocked) return { ok: false, response: NextResponse.json({ error: 'יותר מדי ניסיונות. נסה שוב בעוד חצי שעה.', code: 'ip_temporarily_blocked' }, { status: 429 }) };
  const res = await requireApiAdminInner(request, opts);
  if (!res.ok && (res.response.status === 401 || res.response.status === 403)) {
    await noteAdminDenial(request, res.response.status, null);
  }
  return res;
}

function isRecoverPath(request: Request): boolean {
  try { return new URL(request.url).pathname === '/api/v1/ops/security/recover'; } catch { return false; }
}

async function adminIpBlocked(request: Request): Promise<boolean> {
  try {
    const { createAdminClient } = await import('@/lib/supabase/admin');
    const { isIpBlocked, isIpRangeBlocked, hashIp, requestIp } = await import('@/lib/logs/signals');
    const db = createAdminClient();
    const ip = requestIp(request);
    return (await isIpBlocked(db, hashIp(ip))) || (await isIpRangeBlocked(db, ip));
  } catch {
    return false;
  }
}

async function noteAdminDenial(request: Request, status: number, actorId: string | null): Promise<void> {
  try {
    const { createAdminClient } = await import('@/lib/supabase/admin');
    const { recordAdminDenial } = await import('@/lib/logs/signals');
    await recordAdminDenial(createAdminClient(), request, status, actorId);
  } catch {
    /* best-effort */
  }
}

async function requireApiAdminInner(request: Request, opts: { skipDeviceGate?: boolean }): Promise<SessionOk | GuardFail> {
  const session = await resolveApiSession(request);
  if (!session.ok) return session;
  const parent = await parentSessionRefusal(request, session.supabase, session.user);
  if (parent) return { ok: false, response: parent };

  const { supabase, user } = session;

  // DB check — לא תלוי בעוגיית nw_demo (שעלולה לא להגיע ל-Ops subdomain)
  if (await hasActiveDemoAccessSession(user.id)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden — demo access' }, { status: 403 }),
    };
  }

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (error || !profile || profile.role !== 'admin') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    };
  }
  const { data: sess } = await supabase.auth.getSession();
  const accessToken = sess.session?.access_token ?? null;
  if (!opts.skipDeviceGate) {
    const { opsDeviceGate } = await import('@/lib/ops/device-gate');
    const { DEVICE_COOKIE } = await import('@/lib/ops/device-trust');
    const { createAdminClient } = await import('@/lib/supabase/admin');
    const gate = await opsDeviceGate(createAdminClient(), user.id, readCookie(request, DEVICE_COOKIE), accessToken, request.headers.get('user-agent'));
    if (!gate.ok) {
      return { ok: false, response: NextResponse.json({ error: 'נדרש אישור מכשיר', code: 'device_unverified' }, { status: 403 }) };
    }
  }
  const locked = await lockdownRefusal(request, user.id, accessToken);
  if (locked) return { ok: false, response: locked };
  const rotation = await rotationRefusal(request, user.id);
  if (rotation) return { ok: false, response: rotation };
  const iamDenied = await iamRefusal(request, user.id);
  if (iamDenied) return { ok: false, response: iamDenied };
  await auditAdminApiAccess(request, user.id, accessToken);
  return { ok: true, supabase, user };
}

/**
 * After a break-glass reset, only the device-approval and password routes work until a new password is set
 * (docs/security/INCIDENT_RESPONSE.he.md). The Ops layout showed the password screen, but the API itself kept answering.
 * Fails closed, like `passwordRotationRequired`.
 */
const rotationRefusal = async (request: Request, userId: string): Promise<NextResponse | null> => {
  const { rotationExempt, passwordRotationRequired } = await import('@/lib/ops/password-rotation');
  if (rotationExempt(pathOf(request) ?? '')) return null;
  try {
    const { createAdminClient } = await import('@/lib/supabase/admin');
    if (!(await passwordRotationRequired(createAdminClient(), userId))) return null;
  } catch {
    /* unknown state: refuse below */
  }
  return NextResponse.json({ error: 'יש להגדיר סיסמה חדשה לפני כל פעולה בפאנל.', code: 'password_rotation_required' }, { status: 403 });
};

/**
 * Central access log (Privacy Protection (Data Security) Regulations 2017, reg. 10): every authorised
 * admin API call, reads included, records actor, method, path (never query string or body) and IP.
 * Never fails the request.
 */
/** Emergency lockdown (lib/security/ir.ts): IP allowlist for N hours + step-up on every admin call. Fails open on DB errors. */
async function lockdownRefusal(request: Request, userId: string, accessToken: string | null): Promise<NextResponse | null> {
  try {
    const { createAdminClient } = await import('@/lib/supabase/admin');
    const { readLockdown, lockdownDecision } = await import('@/lib/security/ir');
    const db = createAdminClient();
    const ld = await readLockdown(db);
    if (!ld?.active) return null;
    const { hashIp, requestIp } = await import('@/lib/logs/signals');
    const { STEPUP_COOKIE, peekGrant, readCookieFrom } = await import('@/lib/module-api/auth-signup/lib-auth-stepup');
    let path = '';
    try { path = new URL(request.url).pathname; } catch { /* empty */ }
    // explicit grant only — a fresh (server-minted) session is not proof of a passkey/TOTP check
    const steppedUp = (await peekGrant(db, userId, 'ops.sensitive', readCookieFrom(request, STEPUP_COOKIE)));
    const d = lockdownDecision(ld, { path, ipHash: hashIp(requestIp(request)), steppedUp });
    if (!d) return null;
    return NextResponse.json({ error: d.error, code: d.code, stepUp: d.code === 'lockdown_stepup', lockdown: true }, { status: 403 });
  } catch {
    return null;
  }
}

export async function auditAdminApiAccess(request: Request, actorId: string, accessToken?: string | null): Promise<void> {
  try {
    const { createAdminClient } = await import('@/lib/supabase/admin');
    let path = 'unknown';
    try {
      path = new URL(request.url).pathname.slice(0, 300);
    } catch {
      /* keep 'unknown' */
    }
    const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0] || '').trim().slice(0, 64) || null;
    const country = (request.headers.get('x-vercel-ip-country') || '').trim().toUpperCase().slice(0, 4) || null;
    const db = createAdminClient();
    const { sessionIdOf } = await import('@/lib/module-api/auth-signup/lib-auth-stepup');
    const session = sessionIdOf(accessToken);
    const ua = (request.headers.get('user-agent') || '').slice(0, 160) || null;
    const detail: Record<string, unknown> = {};
    if (country) detail.country = country;
    if (session) detail.session = session;
    if (ua) detail.ua = ua;
    const { error } = await db.from('admin_audit_log').insert({ actor_id: actorId, method: request.method, path, ip, detail });
    if (error) console.error('[admin-audit]', error.message);
    const { recordAdminSuccess } = await import('@/lib/logs/signals');
    await recordAdminSuccess(db, request, actorId, session);
  } catch {
    /* best-effort */
  }
}

/**
 * Platform IAM (lib/platform): every admin API call needs a grant for the actual resource product and the route's
 * permission. Fails CLOSED. Step-up for sensitive permissions is enforced by the routes that own those flows
 * and by the IAM routes themselves; here we check the grant only, so existing step-up UX is unchanged.
 */
async function iamRefusal(request: Request, userId: string): Promise<NextResponse | null> {
  try {
    const { createAdminClient } = await import('@/lib/supabase/admin');
    const { authorize, loadActor, selectedProduct } = await import('@/lib/platform/authorize');
    const { permissionFor, adminResourceProduct } = await import('@/lib/platform/route-permissions');
    const { DEFAULT_PRODUCT } = await import('@/lib/platform/catalog');
    const db = createAdminClient();
    const path = new URL(request.url).pathname;
    const product = adminResourceProduct(path, selectedProduct(request), DEFAULT_PRODUCT);
    const r = await authorize(db, await loadActor(db, userId), product, permissionFor(path, request.method), { steppedUp: true, path });
    if (r.allow) return null;
    return NextResponse.json({ error: 'אין לך הרשאה לפעולה הזו במוצר הזה', code: 'iam_denied' }, { status: 403 });
  } catch {
    return NextResponse.json({ error: 'Forbidden', code: 'iam_unavailable' }, { status: 403 });
  }
}

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
