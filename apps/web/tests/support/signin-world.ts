import { generateKeyPairSync, sign as signRaw } from 'node:crypto';
import { CLIENT_ID, ISSUER, PARENT, packSigninTx, packTx, SIGNIN_COOKIE, TX_COOKIE } from '@/lib/central/parent-connect';
import { packParentSession, PARENT_SESSION_COOKIE, QR_POLL_COOKIE } from '@/lib/central/parent-session';

/**
 * An in-memory world for the sign-in contract (tests/signin-contract.test.ts): accounts, session grants, the sign-in
 * switch and a pretend parent identity. No network, no database, synthetic people only.
 * The fakes sit at the edges (Supabase client, fetch, cookies, mail), so the real sign-in code runs in between.
 */
export type Mode = 'off' | 'test' | 'all' | 'unreadable';
export const MODES: Mode[] = ['off', 'test', 'all', 'unreadable'];
export const HOST = 'https://nurawell.vercel.app';
export const SECRET = 'x'.repeat(40);
export const PASSWORD = 'Synthetic-pass-4821';

type Meta = Record<string, unknown>;
type Person = { id: string; email: string; email_confirmed_at: string | null; app_metadata: Meta };
type Grant = { user_id: string; session_id: string; parent_sub: string; expires_at: string; revoked_at: string | null; entitlement_revoked_at: string | null };
type Jar = Map<string, string>;

const people = (): Person[] => [
  { id: 'u-plain', email: 'plain@example.test', email_confirmed_at: '2026-01-01', app_metadata: {} },
  { id: 'u-flagged', email: 'flagged@example.test', email_confirmed_at: '2026-01-01', app_metadata: { pl_enforce_test: true, pl_sub: 'sub-flagged', pl_lic: 'lic_flagged_1' } },
  { id: 'u-linked', email: 'linked@example.test', email_confirmed_at: '2026-01-01', app_metadata: { pl_sub: 'sub-somebody-else' } },
  { id: 'u-unconfirmed', email: 'unconfirmed@example.test', email_confirmed_at: null, app_metadata: {} },
];

const fresh = () => ({
  mode: 'off' as Mode,
  people: people(),
  grants: [] as Grant[],
  /** What the grant store does: records, or fails like a database without the migration. */
  grantStore: 'ok' as 'ok' | 'failing',
  license: 'active',
  claim: 'claimed:11111111-1111-4111-8111-111111111111',
  /** Parent answer to /id/password, /id/token, /id/password/set, /id/product/leave. */
  parent: 'ok' as 'ok' | 'down' | string,
  claims: { emailVerified: true, wrongNonce: false },
  signedIn: null as string | null,
  sessionId: 'sess-1',
  jar: new Map() as Jar,
  /** Everything that happened to the outside world, in order. */
  effects: [] as string[],
});
export const world = fresh();
export function resetWorld(patch: Partial<ReturnType<typeof fresh>> = {}): void {
  Object.assign(world, fresh(), patch);
}

const note = (line: string) => { world.effects.push(line); };
const byId = (id: string | null) => world.people.find((p) => p.id === id) ?? null;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
// amr = fresh sign-in, so step-up-gated actions (account delete/export) pass as they do right after login.
const accessToken = (sessionId: string) => `${b64({ alg: 'none' })}.${b64({ session_id: sessionId, amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }] })}.sig`;

/* ───────────── Supabase: service role ───────────── */
function table(name: string) {
  const filters: Record<string, unknown> = {};
  const row = async (): Promise<{ data: unknown; error: { code?: string; message: string } | null }> => {
    if (name === 'platform_link_settings') {
      return world.mode === 'unreadable' ? { data: null, error: { message: 'unreadable' } } : { data: { signin: world.mode }, error: null };
    }
    if (name === 'parent_session_grants') {
      if (world.grantStore === 'failing') return { data: null, error: { code: '42P01', message: 'parent_session_grants does not exist' } };
      return { data: world.grants.find((g) => g.user_id === filters.user_id && g.session_id === filters.session_id) ?? null, error: null };
    }
    if (name === 'profiles') return { data: { role: 'user' }, error: null };
    return { data: null, error: null };
  };
  const list = Promise.resolve({ data: [], error: null, count: 0 });
  const q: Record<string, unknown> = {
    eq: (column: string, value: unknown) => { filters[column] = value; return q; },
    maybeSingle: row,
    insert: async () => ({ error: null }),
    update: () => q,
    upsert: async () => ({ error: null }),
    then: list.then.bind(list),
  };
  for (const same of ['select', 'order', 'limit', 'is', 'in', 'gt', 'lt']) q[same] = () => q;
  return q;
}

async function rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message: string } | null }> {
  const key = (g: Grant) => g.user_id === args.p_user && g.session_id === args.p_session;
  const lease = () => new Date(Date.now() + 120_000).toISOString();
  switch (name) {
    case 'parent_session_issue': {
      if (world.grantStore === 'failing') return { data: null, error: { code: '42P01', message: 'parent_session_grants does not exist' } };
      note(`grant issued to ${String(args.p_user)}`);
      return { data: lease(), error: null };
    }
    case 'parent_session_renew': {
      const g = world.grants.find(key);
      const ok = Boolean(g) && !g!.revoked_at && args.p_eligible === true;
      note(ok ? 'grant renewed' : 'grant not renewed');
      return { data: ok ? lease() : null, error: null };
    }
    case 'parent_session_revoke': note(`grant revoked for ${String(args.p_user)}`); return { data: null, error: null };
    case 'auth_user_id_by_email': return { data: world.people.find((p) => p.email === args.p_email)?.id ?? null, error: null };
    case 'parent_signup_begin': return { data: world.claim, error: null };
    case 'parent_signup_user': return { data: null, error: null };
    case 'parent_signup_note_user': return { data: true, error: null };
    case 'parent_signup_finish': note('signup claim finished'); return { data: true, error: null };
    case 'parent_signup_fail': note('signup claim released'); return { data: true, error: null };
    default: return { data: null, error: null };
  }
}

export const adminModule = () => ({
  createAdminClient: () => ({
    from: table,
    rpc,
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: world.people }, error: null }),
        getUserById: async (id: string) => ({ data: { user: byId(id) }, error: null }),
        updateUserById: async (id: string, change: { app_metadata?: Meta; password?: string; email_confirm?: boolean }) => {
          note(`account ${id} updated: ${Object.keys(change).sort().join(', ')}`);
          const person = byId(id);
          if (person && change.app_metadata) person.app_metadata = change.app_metadata;
          return { data: { user: person }, error: null };
        },
        generateLink: async ({ type, email }: { type: string; email: string }) => ({
          data: { properties: { hashed_token: `${type}-for-${world.people.find((p) => p.email === email)?.id ?? 'nobody'}` } }, error: null,
        }),
        createUser: async (input: { email: string; email_confirm: boolean; app_metadata?: Meta }) => {
          if (world.people.some((p) => p.email === input.email)) return { data: { user: null }, error: { code: 'email_exists', message: 'already registered' } };
          const person: Person = { id: 'u-created', email: input.email, email_confirmed_at: input.email_confirm ? '2026-01-02' : null, app_metadata: input.app_metadata ?? {} };
          world.people.push(person);
          note(`account created: confirmed=${String(input.email_confirm)}, linked=${String(Boolean(input.app_metadata))}`);
          return { data: { user: { ...person } }, error: null };
        },
        signOut: async (_token: string, scope: string) => { note(`signed out everywhere (${scope})`); return { error: null }; },
      },
    },
  }),
});

/* ───────────── Supabase: this browser ───────────── */
export const browserClient = {
  from: table,
  auth: {
    getUser: async () => ({ data: { user: byId(world.signedIn) }, error: null }),
    getSession: async () => ({ data: { session: world.signedIn ? { access_token: accessToken(world.sessionId) } : null } }),
    signOut: async ({ scope }: { scope: string }) => { note(`product session dropped (${scope})`); return { error: null }; },
    resend: async () => { note('confirmation mail sent'); return { error: null }; },
    verifyOtp: async ({ token_hash }: { token_hash: string }) => {
      const id = token_hash.replace(/^.*-for-/, '');
      note(`product session opened for ${id}`);
      return { data: { user: byId(id), session: { access_token: accessToken('sess-new') } }, error: null };
    },
  },
};

/* ───────────── next/headers, next/navigation ───────────── */
type CookieOpts = { httpOnly?: boolean; secure?: boolean; sameSite?: string; path?: string; maxAge?: number };
export const describeCookie = (name: string, value: string, o: CookieOpts = {}) =>
  `${name}=${value === '' ? '(cleared)' : '(set)'}; ${[o.httpOnly && 'HttpOnly', o.secure && 'Secure', o.sameSite && `SameSite=${o.sameSite.toLowerCase()}`, `Path=${o.path ?? '-'}`, `Max-Age=${o.maxAge ?? '-'}`].filter(Boolean).join('; ')}`;
export const cookieStore = {
  get: (name: string) => (world.jar.has(name) ? { name, value: world.jar.get(name) as string } : undefined),
  getAll: () => [...world.jar].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string, options?: CookieOpts) => { note(`cookie ${describeCookie(name, value, options)}`); },
};
export const headersModule = () => ({ cookies: async () => cookieStore, headers: async () => new Headers({ 'x-real-ip': '203.0.113.9' }) });
export class Redirected extends Error {
  constructor(public readonly to: string) { super(`redirect ${to}`); }
}

/* ───────────── the pretend parent identity ───────────── */
const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'id1' };
const token = (claims: Meta) => {
  const body = `${b64({ alg: 'ES256', kid: 'id1', typ: 'at+jwt' })}.${b64(claims)}`;
  return `${body}.${signRaw('sha256', Buffer.from(body), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};
/** Nonce the browser transaction holds; the token endpoint echoes it like the real one. */
export const TX = { state: 's'.repeat(43), verifier: 'v'.repeat(64), nonce: 'n'.repeat(32), code: 'c'.repeat(32) };
let arrivingEmail = 'plain@example.test';
export const setArriving = (email: string) => { arrivingEmail = email; };

const claimsFor = (email: string, nonce: string) => {
  const now = Math.floor(Date.now() / 1000);
  const name = email.split('@')[0];
  return { iss: ISSUER, aud: CLIENT_ID, sub: `sub-${name}`, lic: `lic_${name}_1`, iat: now, exp: now + 300, email, email_verified: world.claims.emailVerified, nonce: world.claims.wrongNonce ? 'w'.repeat(32) : nonce };
};

export async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (!url.startsWith(`${PARENT}/`)) throw new Error(`unexpected request in the sign-in contract: ${url}`);
  const path = url.slice(PARENT.length).replace(/\/$/, '');
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
  note(`parent called: ${path}`);
  if (world.parent === 'down') throw new Error('parent down');
  if (path === '/id/jwks') return Response.json({ keys: [jwk] });
  if (world.parent !== 'ok') return Response.json({ error: world.parent }, { status: world.parent === 'credentials' ? 401 : world.parent === 'locked' ? 423 : 403 });
  switch (path) {
    case '/id/password': return Response.json({ access_token: token(claimsFor(String(body.email), String(body.nonce))) });
    case '/id/token': return Response.json({ access_token: token(claimsFor(arrivingEmail, TX.nonce)) });
    case '/id/password/set': return Response.json({ ok: true });
    case '/id/product/leave': return Response.json({ parent: 'scheduled', scheduledFor: '2027-01-29' });
    case '/id/ceremony': return Response.json({ url: `${PARENT}/account/approve/?t=${'t'.repeat(24)}`, expires_at: new Date(Date.now() + 120_000).toISOString(), poll_token: 'p'.repeat(43) });
    case '/id/ceremony/poll': return Response.json({ status: 'approved', code: TX.code });
    default: return new Response('not found', { status: 404 });
  }
}

/* ───────────── what a browser already holds ───────────── */
export const holds = {
  signinTx: (intent: 'login' | 'signup' = 'login') => `${SIGNIN_COOKIE}=${packSigninTx(TX.state, TX.verifier, TX.nonce, intent)}`,
  connectTx: () => `${TX_COOKIE}=${packTx(TX.state, TX.verifier)}`,
  pollToken: () => `${QR_POLL_COOKIE}=${'p'.repeat(43)}`,
};

/** Signs a person in, optionally with a session proof and a matching grant row. */
export function signedIn(id: string, proof: 'none' | 'valid' | 'revoked' | 'other-session' | 'expired' = 'none'): void {
  world.signedIn = id;
  if (proof === 'none') return;
  const person = byId(id);
  const sub = `sub-${id.slice(2)}`;
  if (person) person.app_metadata = { ...person.app_metadata, pl_sub: sub, pl_lic: `lic_${id.slice(2)}_1` };
  const now = Math.floor(Date.now() / 1000);
  const old = proof === 'expired';
  const cookie = packParentSession({ product: 'nurawell', userId: id, sessionId: proof === 'other-session' ? 'sess-other' : world.sessionId, parentSub: sub, iat: now - (old ? 7200 : 10), exp: now + (old ? -3600 : 3600) }, SECRET);
  world.jar.set(PARENT_SESSION_COOKIE, cookie as string);
  world.grants = [{ user_id: id, session_id: world.sessionId, parent_sub: sub, expires_at: new Date(Date.now() + (old ? -3_600_000 : 100_000)).toISOString(), revoked_at: proof === 'revoked' ? new Date().toISOString() : null, entitlement_revoked_at: null }];
}

/** A finished parent check for a new account, held in the browser's cookie. */
export async function holdsProvision(email: string): Promise<void> {
  // Loaded here, not at the top: it reaches the database client, whose stand-in is built from this file.
  const { packProvision, PROVISION_COOKIE } = await import('@/lib/central/parent-provision');
  world.jar.set(PROVISION_COOKIE, packProvision({ product: 'nurawell', sub: 'sub-new', lic: 'lic_new_1', email, exp: Math.floor(Date.now() / 1000) + 600, nonce: TX.nonce, verified: true }, SECRET) as string);
}

export const cookieHeader = (...extra: string[]) => [...[...world.jar].map(([n, v]) => `${n}=${v}`), ...extra].join('; ');

/* ───────────── what is written down ───────────── */
const RANDOM = new Set(['state', 'nonce', 'code_challenge']);
const neutral = (text: string) => text.split(PARENT).join('<parent>');

function location(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const url = new URL(raw);
  for (const name of [...url.searchParams.keys()]) if (RANDOM.has(name)) url.searchParams.set(name, '*');
  return neutral(url.toString().replace(HOST, '').replace(encodeURIComponent(HOST), '<app>'));
}

const setCookies = (res: Response) => (res.headers as Headers & { getSetCookie(): string[] }).getSetCookie().map((line) => {
  const [pair = '', ...attrs] = line.split('; ');
  const eq = pair.indexOf('=');
  const attr = new Map(attrs.map((a) => { const [k = '', v = 'true'] = a.split('='); return [k.toLowerCase(), v] as const; }));
  return describeCookie(pair.slice(0, eq), pair.slice(eq + 1), {
    httpOnly: attr.has('httponly'), secure: attr.has('secure'), sameSite: attr.get('samesite'), path: attr.get('path'), maxAge: attr.has('max-age') ? Number(attr.get('max-age')) : undefined,
  });
});

/** One observed behaviour: the answer the browser gets, plus everything that happened behind it. */
export async function observe(run: () => Promise<unknown>): Promise<Record<string, unknown>> {
  let out: Record<string, unknown>;
  try {
    const value = await run();
    if (value instanceof Response) {
      const text = await value.clone().text();
      let body: unknown = text || undefined;
      try { body = JSON.parse(text); } catch { /* not JSON */ }
      const cookies = setCookies(value);
      out = { status: value.status, location: location(value.headers.get('location')), body, cookies: cookies.length ? cookies : undefined, cache: value.headers.get('cache-control') ?? undefined };
    } else out = { result: value ?? null };
  } catch (error) {
    if (!(error instanceof Redirected)) throw error;
    out = { redirect: error.to };
  }
  if (world.effects.length) out.effects = [...world.effects];
  const plain = JSON.parse(neutral(JSON.stringify(out))) as Record<string, unknown>;
  const body = plain.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object' && 'expires_at' in body) body.expires_at = '*';
  return plain;
}
