/**
 * How sign-in behaves today, written down.
 * Every case runs the real code in all four switch positions and compares the full answer (status, redirect, cookies,
 * body) and everything that happened behind it with tests/fixtures/signin-contract.json.
 * A refactor must leave that file untouched. Only an intended change of behaviour may update it:
 *   UPDATE_SIGNIN_CONTRACT=1 npx vitest run tests/signin-contract.test.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/supabase/admin', async () => (await import('./support/signin-world')).adminModule());
vi.mock('@/lib/supabase/server', async () => { const w = await import('./support/signin-world'); return { createClient: async () => w.browserClient }; });
vi.mock('@/lib/supabase/api-route-client', async () => {
  const w = await import('./support/signin-world');
  return { createSupabaseForApiRoute: async () => ({ supabase: w.browserClient, user: (await w.browserClient.auth.getUser()).data.user, authError: null }) };
});
vi.mock('next/headers', async () => (await import('./support/signin-world')).headersModule());
vi.mock('next/navigation', async () => { const w = await import('./support/signin-world'); return { redirect: (to: string) => { throw new w.Redirected(to); } }; });
/** Work a route leaves for after its answer. A case is over only when this is done too. */
const background = vi.hoisted(() => ({ jobs: [] as Promise<unknown>[] }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: (job: () => unknown) => { background.jobs.push(Promise.resolve(job())); } }));
vi.mock('@/lib/central/license-gate', async (original) => {
  const w = await import('./support/signin-world');
  return { ...(await original<object>()), licenseReasonFor: async () => w.world.license };
});
vi.mock('@/lib/central/signup-claim-email', () => ({ sealSignupEmailBinding: async () => ({ sealed: 'enc:v2:x', bidx: 'x'.repeat(22) }) }));
vi.mock('@/lib/api/rate-limit', () => {
  const ok = async () => ({ ok: true, limit: 9, remaining: 8, resetAt: 0 });
  return { consumeRateLimit: ok, consumeMultiRateLimits: ok, rateLimitResponse: () => new Response(null, { status: 429 }) };
});
vi.mock('@/lib/email/resend', async () => {
  const w = await import('./support/signin-world');
  return { sendResendEmail: async (mail: { purpose: string; text: string }) => { w.world.effects.push(`mail sent: ${mail.purpose}, link=${/https:\/\/[^\s?#]+/.exec(mail.text)?.[0] ?? 'none'}`); return { ok: true }; } };
});
vi.mock('@/lib/public-app-url', () => ({ publicAppBaseNoSlashFromServer: async () => 'https://nurawell.vercel.app', publicAppOriginSync: () => 'https://nurawell.vercel.app' }));
vi.mock('@/lib/auth/password-policy', async (original) => ({ ...(await original<object>()), checkPasswordPolicy: async () => ({ ok: true }) }));
vi.mock('@supabase/supabase-js', async (original) => {
  const w = await import('./support/signin-world');
  return { ...(await original<object>()), createClient: () => w.browserClient };
});
// Fixed answer times (against guessing which addresses exist) are not part of the record; without them the run is quick.
vi.mock('@/lib/auth/http', async (original) => ({ ...(await original<object>()), sleepUntil: async () => undefined }));
vi.mock('@/lib/security/session-trail-seal', () => ({ sealSessionTrailFor: async () => undefined }));
vi.mock('@/lib/demo-access/server', () => ({ assertNotDemoAccessSession: async () => ({ ok: true }) }));
vi.mock('@/lib/privacy/delete-user-account', async () => {
  const w = await import('./support/signin-world');
  return { deleteUserAccountCompletely: async () => { w.world.effects.push('account data deleted'); return { ok: true, vectorsRemoved: 3 }; } };
});
// Registration side work that has nothing to do with who signs the person in.
vi.mock('@/lib/crypto/pii-seal', () => ({ sealProfilePatch: async (patch: object) => patch }));
vi.mock('@/lib/module-api/agent/lib-ai-ingest-onboarding-vector-memory', () => ({ ingestOnboardingIntoVectorMemory: async () => undefined }));
vi.mock('@/lib/module-api/privacy-retention/lib-privacy-record-consent', () => ({ recordRegistrationConsents: async () => ({ ok: true }) }));
vi.mock('@/lib/module-api/privacy-retention/lib-privacy-subscription-retention', () => ({ recordRetentionChoice: async () => ({ ok: true }) }));
vi.mock('@/lib/module-api/legal/lib-legal-record-evidence', () => ({ validateSubmission: () => null, recordConsentEvidence: async () => ({ ok: true }) }));
vi.mock('@/lib/module-api/journey/lib-challenge-gate-cookie', () => ({ clearChallengeGateCookie: async () => undefined }));

import { cookieHeader, fakeFetch, holds, holdsProvision, HOST, type Mode, MODES, observe, PASSWORD, resetWorld, SECRET, setArriving, signedIn, TX, world } from './support/signin-world';
import { resetSigninModeCache } from '@/lib/central/parent-signin';
import { enforceParentSessionPage, rememberParentSession } from '@/lib/central/parent-data-plane';
import { requireApiSession } from '@/lib/api/route-guards';
import { markWelcomeSeen } from '@/lib/actions/mark-welcome-seen';
import { completeOnboarding } from '@/lib/actions/complete-onboarding';
import { confirmPasswordReset, requestPasswordReset } from '@/lib/auth/password-reset';
import { GET as signin } from '@/app/api/v1/central/signin/route';
import { GET as callback } from '@/app/api/v1/central/callback/route';
import { GET as connect } from '@/app/api/v1/central/connect/route';
import { POST as password } from '@/app/api/v1/central/password/route';
import { POST as qr } from '@/app/api/v1/central/qr/route';
import { POST as localPasskey } from '@/app/api/v1/auth/passkey/route';
import { POST as localBackupCode } from '@/app/api/v1/auth/backup-code/route';
import { POST as localQr } from '@/app/api/v1/auth/qr/route';
import { POST as signOut } from '@/app/api/v1/auth/sign-out/route';
import { POST as changePassword } from '@/app/api/v1/account/password/route';
import { POST as deleteAccount } from '@/app/api/v1/account/delete/route';

const get = (path: string, ...cookies: string[]) => new NextRequest(`${HOST}${path}`, { headers: { cookie: cookieHeader(...cookies) } });
const post = (path: string, body: unknown, { cookies = [] as string[], origin = HOST as string | null } = {}) =>
  new NextRequest(`${HOST}${path}`, { method: 'POST', headers: { cookie: cookieHeader(...cookies), 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify(body) });

const typed = (who: string) => () => password(post('/api/v1/central/password', { email: `${who}@example.test`, password: PASSWORD }));
const back = (query: string, ...cookies: string[]) => callback(get(`/api/v1/central/callback?${query}`, ...cookies));
const returned = (who: string, intent: 'login' | 'signup' = 'login') => () => { setArriving(`${who}@example.test`); return back(`code=${TX.code}&state=${TX.state}`, holds.signinTx(intent)); };
const change = () => changePassword(post('/api/v1/account/password', { current: 'Old-synthetic-1', password: PASSWORD }));
const remove = () => deleteAccount(post('/api/v1/account/delete', { confirm_email: 'plain@example.test' }));
const noSecret = () => { vi.stubEnv('PLATFORM_ID_CLIENT_SECRET', ''); };

const register = (email: string) => {
  const form = new FormData();
  const fields = { full_name: 'בדיקה סינתטית', gender: 'male', main_goal: 'healthy_lifestyle', weakest_time_of_day: 'morning', main_obstacle: 'no_time', wake_up_time: '07:00', sleep_time: '23:00', email, password: PASSWORD, date_of_birth: '1990-01-15', health_data_consent: 'true', legal_consent: 'true', post_sub_retention: 'keep_24m' };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return completeOnboarding(null, form);
};

type Proof = NonNullable<Parameters<typeof signedIn>[1]>;
const page = (who: string, proof: Proof) => async () => { signedIn(who, proof); await enforceParentSessionPage(world.people.find((p) => p.id === who)!); return 'page shown'; };
const api = (who: string, proof: Proof) => async () => { signedIn(who, proof); const r = await requireApiSession(get('/api/v1/profile')); return r.ok ? 'request allowed' : r.response; };
const action = (who: string, proof: Proof) => async () => { signedIn(who, proof); return markWelcomeSeen('almog_welcome_seen_at'); };
const slide = (who: string, proof: Proof) => async () => {
  signedIn(who, proof);
  const response = NextResponse.next();
  await rememberParentSession(get('/home'), response, (await import('./support/signin-world')).browserClient, world.people.find((p) => p.id === who)!);
  return response;
};

/** name → what is done. The world is new for every case and every switch position. */
const CASES: Record<string, () => Promise<unknown>> = {
  'login page asks whether the parent signs in': () => signin(get('/api/v1/central/signin?probe=1')),
  'start: plain': () => signin(get('/api/v1/central/signin')),
  'start: face or fingerprint': () => signin(get('/api/v1/central/signin?mode=passkey')),
  'start: code to scan': () => signin(get('/api/v1/central/signin?mode=qr')),
  'start: unknown method': () => signin(get('/api/v1/central/signin?mode=magic')),
  'start: new registration': () => signin(get('/api/v1/central/signin?intent=signup')),

  'password: right, ordinary account': typed('plain'),
  'password: right, account in the test group': typed('flagged'),
  'password: right, account linked to someone else': typed('linked'),
  'password: right, email never confirmed here': typed('unconfirmed'),
  'password: right, no account here': typed('stranger'),
  'password: wrong, ordinary account': () => { world.parent = 'credentials'; return typed('plain')(); },
  'password: wrong, account in the test group': () => { world.parent = 'credentials'; return typed('flagged')(); },
  'password: account locked': () => { world.parent = 'locked'; return typed('plain')(); },
  'password: no licence, account in the test group': () => { world.parent = 'no_license'; return typed('flagged')(); },
  'password: parent down, ordinary account': () => { world.parent = 'down'; return typed('plain')(); },
  'password: parent down, account in the test group': () => { world.parent = 'down'; return typed('flagged')(); },
  'password: parent email not verified': () => { world.claims.emailVerified = false; return typed('flagged')(); },
  'password: answer belongs to another attempt': () => { world.claims.wrongNonce = true; return typed('flagged')(); },
  'password: session cannot be recorded': () => { world.grantStore = 'failing'; return typed('flagged')(); },
  'password: empty': () => password(post('/api/v1/central/password', { email: '', password: '' })),
  'password: from another site': () => password(post('/api/v1/central/password', { email: 'plain@example.test', password: PASSWORD }, { origin: 'https://evil.example' })),
  'password: server secret missing': () => { noSecret(); return typed('plain')(); },

  'return: ordinary account': returned('plain'),
  'return: account in the test group': returned('flagged'),
  'return: account linked to someone else': returned('linked'),
  'return: no account, came to sign in': returned('stranger'),
  'return: no account, came to register, licence active': returned('stranger', 'signup'),
  'return: no account, came to register, no licence': () => { world.license = 'unknown_license'; return returned('stranger', 'signup')(); },
  'return: request expired': () => back(`error=expired&state=${TX.state}`, holds.signinTx()),
  'return: licence refused by the parent': () => back(`error=no_license&state=${TX.state}`, holds.signinTx()),
  'return: state does not match': () => back(`code=${TX.code}&state=${'z'.repeat(43)}`, holds.signinTx()),
  'return: answer belongs to another attempt': () => { world.claims.wrongNonce = true; return returned('flagged')(); },
  'return: parent down': () => { world.parent = 'down'; return returned('flagged')(); },
  'return: session cannot be recorded': () => { world.grantStore = 'failing'; return returned('flagged')(); },
  'return: nothing was started here': () => back(`code=${TX.code}&state=${TX.state}`),

  'connect a purchase: signed in': () => { signedIn('u-plain'); return connect(get('/api/v1/central/connect')); },
  'connect a purchase: signed out': () => connect(get('/api/v1/central/connect')),
  'connect a purchase: return': () => { signedIn('u-plain'); setArriving('plain@example.test'); return back(`code=${TX.code}&state=${TX.state}`, holds.connectTx()); },

  'code to scan: start': () => qr(post('/api/v1/central/qr', { op: 'start' })),
  'code to scan: approved': () => qr(post('/api/v1/central/qr', { op: 'poll' }, { cookies: [holds.signinTx(), holds.pollToken()] })),
  'code to scan: poll without a start': () => qr(post('/api/v1/central/qr', { op: 'poll' })),
  'code to scan: refused by the parent': () => { world.parent = 'unsupported_mode'; return qr(post('/api/v1/central/qr', { op: 'start' })); },
  'code to scan: unknown request': () => qr(post('/api/v1/central/qr', { op: 'x' })),

  // The product's own methods. Past the switch these requests stop at the next check (origin or body), which is enough to see it is open.
  'own passkey is open': () => localPasskey(post('/api/v1/auth/passkey', { step: 'options' }, { origin: null })),
  'own backup code is open': () => localBackupCode(post('/api/v1/auth/backup-code', {}, { origin: null })),
  'own code to scan is open': () => localQr(post('/api/v1/auth/qr', {})),

  'page: password session, ordinary account': page('u-plain', 'none'),
  'page: password session, account in the test group': page('u-flagged', 'none'),
  'page: valid proof': page('u-flagged', 'valid'),
  'page: revoked': page('u-flagged', 'revoked'),
  'page: proof of another session': page('u-flagged', 'other-session'),
  'page: proof expired': page('u-flagged', 'expired'),
  'page: licence ended': () => { world.license = 'expired'; return page('u-flagged', 'valid')(); },
  'page: licence cannot be checked': () => { world.license = 'no_status'; return page('u-flagged', 'valid')(); },
  'api: password session, ordinary account': api('u-plain', 'none'),
  'api: password session, account in the test group': api('u-flagged', 'none'),
  'api: valid proof': api('u-flagged', 'valid'),
  'api: revoked': api('u-flagged', 'revoked'),
  'action: password session, ordinary account': action('u-plain', 'none'),
  'action: password session, account in the test group': action('u-flagged', 'none'),
  'action: valid proof': action('u-flagged', 'valid'),
  'browsing keeps a valid proof fresh': slide('u-flagged', 'valid'),
  'browsing does not revive a revoked proof': slide('u-flagged', 'revoked'),

  'sign out': () => { signedIn('u-flagged', 'valid'); return signOut(); },

  'change password': () => { signedIn('u-plain'); return change(); },
  'change password: current one is wrong': () => { signedIn('u-plain'); world.parent = 'credentials'; return change(); },
  'change password: parent down': () => { signedIn('u-plain'); world.parent = 'down'; return change(); },
  'change password: server secret missing': () => { signedIn('u-plain'); noSecret(); return change(); },
  'change password: signed out': change,

  'forgot password: ordinary account': () => requestPasswordReset(post('/api/v1/auth/password-reset/request', { email: 'plain@example.test' })),
  'forgot password: account in the test group': () => requestPasswordReset(post('/api/v1/auth/password-reset/request', { email: 'flagged@example.test' })),
  'forgot password: unknown address': () => requestPasswordReset(post('/api/v1/auth/password-reset/request', { email: 'stranger@example.test' })),
  'new password from the mail: ordinary account': () => confirmPasswordReset(post('/api/v1/auth/password-reset/confirm', { token: 'recovery-for-u-plain', password: PASSWORD })),
  'new password from the mail: account in the test group': () => confirmPasswordReset(post('/api/v1/auth/password-reset/confirm', { token: 'recovery-for-u-flagged', password: PASSWORD })),

  'delete account': () => { signedIn('u-plain', 'valid'); return remove(); },
  'delete account: parent down': () => { signedIn('u-plain', 'valid'); world.parent = 'down'; return remove(); },
  'delete account: server secret missing': () => { signedIn('u-plain'); noSecret(); return remove(); },

  'register: no parent check': () => register('new@example.test'),
  'register: after a parent check': async () => { await holdsProvision('new@example.test'); return register('new@example.test'); },
  'register: parent checked another email': async () => { await holdsProvision('other@example.test'); return register('new@example.test'); },
  'register: same check used twice at once': async () => { await holdsProvision('new@example.test'); world.claim = 'busy'; return register('new@example.test'); },
  'register: check already used': async () => { await holdsProvision('new@example.test'); world.claim = 'done'; return register('new@example.test'); },
  'register: check rejected': async () => { await holdsProvision('new@example.test'); world.claim = 'rejected'; return register('new@example.test'); },
  'register: address already has an account': async () => { await holdsProvision('plain@example.test'); return register('plain@example.test'); },
  'register: session cannot be recorded': async () => { await holdsProvision('new@example.test'); world.grantStore = 'failing'; return register('new@example.test'); },
};

type Observed = Record<string, unknown>;
type Written = Record<string, Record<string, Observed | string>>;
const FILE = join(__dirname, 'fixtures/signin-contract.json');
const UPDATE = process.env.UPDATE_SIGNIN_CONTRACT === '1';
const written: Written = UPDATE ? {} : (JSON.parse(readFileSync(FILE, 'utf8')) as Written);

/** Switch positions that behave alike are written once: { "all": {...}, "test": "same as all" }. */
function fold(perMode: Record<Mode, Observed>): Record<string, Observed | string> {
  const out: Record<string, Observed | string> = {};
  for (const mode of MODES) {
    const twin = MODES.slice(0, MODES.indexOf(mode)).find((m) => JSON.stringify(perMode[m]) === JSON.stringify(perMode[mode]));
    out[mode] = twin ? `same as ${twin}` : perMode[mode];
  }
  return out;
}

describe('sign-in contract', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  afterAll(() => { if (UPDATE) writeFileSync(FILE, `${JSON.stringify(written, null, 2)}\n`); });

  it.each(Object.keys(CASES))('%s', async (name) => {
    const perMode = {} as Record<Mode, Observed>;
    for (const mode of MODES) {
      vi.stubEnv('PLATFORM_ID_CLIENT_SECRET', SECRET);
      vi.stubEnv('PLATFORM_LICENSE_MODE', '');
      resetWorld({ mode });
      resetSigninModeCache();
      perMode[mode] = await observe(async () => {
        try { return await CASES[name]!(); } finally { await Promise.all(background.jobs.splice(0)); }
      });
    }
    const now = fold(perMode);
    if (UPDATE) written[name] = now;
    else expect(now).toEqual(written[name]);
  });

  it('the written file has exactly these cases', () => {
    expect(Object.keys(written).sort()).toEqual(Object.keys(CASES).sort());
  });

  // The two layouts and the proxy are thin callers of the functions recorded above; keep them wired.
  it('pages and the proxy still ask before showing anything', () => {
    for (const file of ['app/(dashboard)/layout.tsx', 'app/challenge/layout.tsx']) expect(readFileSync(join(__dirname, '..', file), 'utf8'), file).toMatch(/await enforceParentSessionPage\(user\);/);
    expect(readFileSync(join(__dirname, '../proxy.ts'), 'utf8').match(/await slideParentSession\(/g)).toHaveLength(3);
  });
});
