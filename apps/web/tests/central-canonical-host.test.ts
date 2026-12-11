/**
 * The parent link from config, not hard-coded hosts. Defaults: nurawell.vercel.app (canonical, serves the app today)
 * and nurawell.ai (owned domain, callback registered by platform-core 000091). Every flow (connect, sign-in, QR,
 * callback) runs on both with that host's own callback. The request host is only matched against the allowlist; an
 * unlisted host is moved to the canonical origin before a cookie is set, and never reaches /id/token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';

const user = { id: 'u-1', app_metadata: {} };
const updates: Array<{ id: string; meta: Record<string, unknown> }> = [];
vi.mock('@/lib/supabase/server', () => ({ createClient: () => Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user } }), signOut: () => Promise.resolve({}) } }) }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        getUserById: () => Promise.resolve({ data: { user } }),
        updateUserById: (id: string, body: { app_metadata: Record<string, unknown> }) => { updates.push({ id, meta: body.app_metadata }); return Promise.resolve({ error: null }); },
      },
    },
  }),
}));
vi.mock('@/lib/central/parent-signin', async (importOriginal) => ({ ...(await importOriginal<object>()), signinMode: () => Promise.resolve('all') }));

import {
  appOriginForRequest, appOrigins, canonicalAppOrigin, CLIENT_ID, DEFAULT_APP_ORIGINS, ISSUER, onCanonicalOrigin, packTx, parentOrigin,
  PARENT, pkceChallenge, redirectUriFor, strictOrigin, TX_COOKIE, SIGNIN_COOKIE, unpackSigninTx, unpackTx,
} from '@/lib/central/parent-connect';
import { GET as connectGET } from '@/app/api/v1/central/connect/route';
import { GET as signinGET } from '@/app/api/v1/central/signin/route';
import { GET as callbackGET } from '@/app/api/v1/central/callback/route';
import { POST as qrPOST } from '@/app/api/v1/central/qr/route';

const HOSTS = ['https://nurawell.vercel.app', 'https://nurawell.ai', 'https://www.nurawell.ai'] as const;
const SECRET = 'x'.repeat(40);
const b64u = (b: Uint8Array | string) => Buffer.from(b).toString('base64url');

const cookieValue = (res: Response, name: string): string | undefined => {
  const all = (res.headers as Headers & { getSetCookie(): string[] }).getSetCookie();
  const line = all.find((c) => c.startsWith(`${name}=`));
  return line ? decodeURIComponent(line.slice(name.length + 1).split(';')[0] ?? '') : undefined;
};

describe('allowlisted product origins', () => {
  it('defaults to nurawell.vercel.app (canonical) and the owned nurawell.ai / www.nurawell.ai, nothing else', () => {
    expect(appOrigins({})).toEqual(['https://nurawell.vercel.app', 'https://nurawell.ai', 'https://www.nurawell.ai']);
    expect(canonicalAppOrigin({})).toBe('https://nurawell.vercel.app');
    expect(parentOrigin({})).toBe('https://platform-core-preview.vercel.app');
    for (const other of ['https://nurawell.co.il', 'https://ops.nurawell.ai', 'https://app.nurawell.ai']) expect(appOriginForRequest(`${other}/x`, {}), other).toBeNull();
  });

  it('reads PLATFORM_ID_APP_ORIGINS and PLATFORM_PARENT_ORIGIN, and falls back as a whole on any bad entry', () => {
    expect(appOrigins({ PLATFORM_ID_APP_ORIGINS: 'https://a.example.com, https://b.example.com' })).toEqual(['https://a.example.com', 'https://b.example.com']);
    expect(appOrigins({ PLATFORM_ID_APP_ORIGINS: 'https://a.example.com,https://b.example.com/path' })).toEqual([...DEFAULT_APP_ORIGINS]);
    expect(appOrigins({ PLATFORM_ID_APP_ORIGINS: 'https://1.example,https://2.example,https://3.example,https://4.example,https://5.example,https://6.example' })).toEqual([...DEFAULT_APP_ORIGINS]);
    expect(parentOrigin({ PLATFORM_PARENT_ORIGIN: 'https://id.example.com' })).toBe('https://id.example.com');
    expect(parentOrigin({ PLATFORM_PARENT_ORIGIN: 'http://id.example.com' })).toBe('https://platform-core-preview.vercel.app');
  });

  it('accepts only bare https origins; loopback http only outside production', () => {
    for (const bad of ['http://nurawell.ai', 'https://nurawell.ai:8443', 'https://u:p@nurawell.ai', 'https://nurawell.ai/x', 'https://nurawell.ai?x=1',
      'https://nurawell.ai#x', ['java', 'script:alert(1)'].join(''), 'https://localhost', 'https://127.0.0.1', 'https://NURAWELL.ai', '', 'nurawell.ai']) {
      expect(strictOrigin(bad, {}), bad).toBeNull();
    }
    expect(strictOrigin('https://nurawell.ai/', {})).toBe('https://nurawell.ai');
    expect(strictOrigin('http://localhost:3000', { NODE_ENV: 'test' })).toBe('http://localhost:3000');
    expect(strictOrigin('http://localhost:3000', { NODE_ENV: 'production' })).toBeNull();
  });

  it('matches the request origin exactly and never echoes an unlisted host', () => {
    const env = {};
    for (const host of HOSTS) expect(appOriginForRequest(`${host}/api/v1/central/connect`, env)).toBe(host);
    for (const bad of ['https://nurawell.vercel.app.evil.example/x', 'https://evil.example/x', 'http://nurawell.vercel.app/x', 'https://nurawell.vercel.app:444/x',
      'https://nurawell-git-x.vercel.app/x', 'https://ops.nurawell.ai/x', 'https://nurawell.co.il/x', 'not a url']) {
      expect(appOriginForRequest(bad, env), bad).toBeNull();
    }
    expect(onCanonicalOrigin('https://nurawell-git-x.vercel.app/api/v1/central/signin?intent=signup', {})).toBe('https://nurawell.vercel.app/api/v1/central/signin?intent=signup');
    expect(redirectUriFor('https://nurawell.vercel.app')).toBe('https://nurawell.vercel.app/api/v1/central/callback');
  });
});

describe.each(HOSTS)('parent flows on %s', (host) => {
  const callback = `${host}/api/v1/central/callback`;
  const fetches: Array<{ url: string; body: Record<string, unknown> | null }> = [];
  let keys: CryptoKeyPair;
  let jwk: JsonWebKey;

  beforeEach(async () => {
    vi.stubEnv('PLATFORM_ID_CLIENT_SECRET', SECRET);
    updates.length = 0; fetches.length = 0;
    keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  const sign = async (claims: Record<string, unknown>) => {
    const header = b64u(JSON.stringify({ alg: 'ES256', kid: 'id1', typ: 'at+jwt' }));
    const payload = b64u(JSON.stringify(claims));
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, new TextEncoder().encode(`${header}.${payload}`)));
    return `${header}.${payload}.${b64u(sig)}`;
  };

  /** Parent token endpoint: exact redirect_uri, PKCE S256 and the client secret, else invalid_grant. */
  const token = async (want: { redirectUri: string; challenge: string }, body: Record<string, unknown> | null) => {
    const ok = body?.redirect_uri === want.redirectUri && body?.client_secret === SECRET
      && await pkceChallenge(String(body?.code_verifier)) === want.challenge;
    if (!ok) return new Response('{"error":"invalid_grant"}', { status: 400 });
    const now = Math.floor(Date.now() / 1000);
    return Response.json({ access_token: await sign({ iss: ISSUER, aud: CLIENT_ID, sub: 'sub_1', lic: 'lic_comp_nw_1111', iat: now, exp: now + 300 }) });
  };

  /** Fake parent: the token endpoint enforces exact redirect_uri and PKCE like platform-core does. */
  const parent = (want: { redirectUri: string; challenge: string }) => vi.fn((input: RequestInfo | URL, init?: RequestInit): Promise<Response> | Response => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    fetches.push({ url, body });
    if (url === `${PARENT}/id/token`) return token(want, body);
    if (url === `${PARENT}/id/jwks`) return Response.json({ keys: [{ ...jwk, kid: 'id1' }] });
    if (url === `${PARENT}/id/ceremony`) return Response.json({ url: `${PARENT}/account/approve/?t=${'t'.repeat(24)}`, expires_at: new Date(Date.now() + 120_000).toISOString(), poll_token: 'p'.repeat(43) });
    return new Response('not found', { status: 404 });
  });

  it('connect sends this host\'s callback with S256 and sets the host-only transaction cookie', async () => {
    const res = await connectGET(new Request(`${host}/api/v1/central/connect`));
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.origin + location.pathname).toBe(`${PARENT}/id/authorize`);
    expect(location.searchParams.get('redirect_uri')).toBe(callback);
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    const tx = unpackTx(cookieValue(res, TX_COOKIE));
    expect(tx?.state).toBe(location.searchParams.get('state'));
    expect(await pkceChallenge(tx?.verifier ?? '')).toBe(location.searchParams.get('code_challenge'));
    const setCookie = (res.headers as Headers & { getSetCookie(): string[] }).getSetCookie().join('\n');
    expect(setCookie).not.toMatch(/domain=/i);
    expect(setCookie).toMatch(/httponly/i);
    expect(setCookie).toMatch(/secure/i);
  });

  it('sign-in sends this host\'s callback and binds state, verifier and nonce', async () => {
    const res = await signinGET(new Request(`${host}/api/v1/central/signin?intent=signup`));
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.searchParams.get('redirect_uri')).toBe(callback);
    expect(location.searchParams.get('screen')).toBe('signup');
    const tx = unpackSigninTx(cookieValue(res, SIGNIN_COOKIE));
    expect(tx?.state).toBe(location.searchParams.get('state'));
    expect(tx?.nonce).toBe(location.searchParams.get('nonce'));
    expect(await pkceChallenge(tx?.verifier ?? '')).toBe(location.searchParams.get('code_challenge'));
  });

  it('QR ceremony registers this host\'s callback', async () => {
    const fake = parent({ redirectUri: callback, challenge: '' });
    vi.stubGlobal('fetch', fake);
    const res = await qrPOST(new NextRequest(`${host}/api/v1/central/qr`, { method: 'POST', body: JSON.stringify({ op: 'start' }) }));
    expect(res.status).toBe(200);
    expect(fetches.find((f) => f.url.endsWith('/id/ceremony'))?.body?.redirect_uri).toBe(callback);
  });

  it('callback redeems the code with the same redirect_uri and verifier, then stores the license', async () => {
    const state = 's'.repeat(43), verifier = 'v'.repeat(64);
    vi.stubGlobal('fetch', parent({ redirectUri: callback, challenge: await pkceChallenge(verifier) }));
    const res = await callbackGET(new NextRequest(`${callback}?code=${'c'.repeat(32)}&state=${state}`, { headers: { cookie: `${TX_COOKIE}=${packTx(state, verifier)}` } }));
    expect(res.headers.get('location')).toBe(`${host}/home`);
    expect(fetches[0]?.body).toMatchObject({ redirect_uri: callback, code_verifier: verifier, client_id: CLIENT_ID });
    expect(updates).toEqual([{ id: 'u-1', meta: { pl_lic: 'lic_comp_nw_1111', pl_sub: 'sub_1' } }]);
  });

  it('callback refuses a wrong state before any parent call', async () => {
    vi.stubGlobal('fetch', parent({ redirectUri: callback, challenge: '' }));
    const res = await callbackGET(new NextRequest(`${callback}?code=${'c'.repeat(32)}&state=${'z'.repeat(43)}`, { headers: { cookie: `${TX_COOKIE}=${packTx('s'.repeat(43), 'v'.repeat(64))}` } }));
    expect(res.headers.get('location')).toBe(`${host}/license-required`);
    expect(fetches).toEqual([]);
    expect(updates).toEqual([]);
  });

  it('a code minted for the other host cannot be redeemed here (exact redirect_uri on the parent)', async () => {
    const other = HOSTS.find((h) => h !== host)!;
    const state = 's'.repeat(43), verifier = 'v'.repeat(64);
    vi.stubGlobal('fetch', parent({ redirectUri: redirectUriFor(other), challenge: await pkceChallenge(verifier) }));
    const res = await callbackGET(new NextRequest(`${callback}?code=${'c'.repeat(32)}&state=${state}`, { headers: { cookie: `${TX_COOKIE}=${packTx(state, verifier)}` } }));
    expect(res.headers.get('location')).toBe(`${host}/license-required`);
    expect(updates).toEqual([]);
  });
});

describe.each(['https://nurawell-git-feature.vercel.app', 'https://nurawell.co.il'])('a host outside the default allowlist: %s', (evil) => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('connect and sign-in restart on the canonical origin and set no cookie', async () => {
    for (const [handler, path] of [[connectGET, '/api/v1/central/connect'], [signinGET, '/api/v1/central/signin?mode=qr']] as const) {
      const res = await handler(new Request(`${evil}${path}`));
      expect(res.headers.get('location')).toBe(`https://nurawell.vercel.app${path}`);
      expect((res.headers as Headers & { getSetCookie(): string[] }).getSetCookie()).toEqual([]);
    }
  });

  it('QR start and the callback never reach the parent', async () => {
    vi.stubEnv('PLATFORM_ID_CLIENT_SECRET', SECRET);
    const fake = vi.fn(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fake);
    const qr = await qrPOST(new NextRequest(`${evil}/api/v1/central/qr`, { method: 'POST', body: JSON.stringify({ op: 'start' }) }));
    expect(qr.status).toBe(403);
    const state = 's'.repeat(43);
    const cb = await callbackGET(new NextRequest(`${evil}/api/v1/central/callback?code=${'c'.repeat(32)}&state=${state}`, { headers: { cookie: `${TX_COOKIE}=${packTx(state, 'v'.repeat(64))}` } }));
    expect(cb.headers.get('location')).toBe(`${evil}/license-required`);
    expect(fake).not.toHaveBeenCalled();
  });
});

describe('client links to the parent account', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it('follow the build-time copy of PLATFORM_PARENT_ORIGIN, and fall back on a bad value', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLATFORM_PARENT_ORIGIN', 'https://id.example.com');
    vi.resetModules();
    expect((await import('@/lib/central/parent-links')).PARENT_PURCHASES_HREF).toBe('https://id.example.com/account/area/');
    expect((await import('@/lib/central/parent-signin-text')).NO_LICENSE_HREF).toBe('https://id.example.com/products/nurawell/');
    vi.stubEnv('NEXT_PUBLIC_PLATFORM_PARENT_ORIGIN', 'https://id.example.com/evil');
    vi.resetModules();
    expect((await import('@/lib/central/parent-links')).PARENT_PURCHASES_HREF).toBe('https://platform-core-preview.vercel.app/account/area/');
  });

  it('next.config.js copies the server setting, not a separate one', () => {
    expect(readFileSync('next.config.js', 'utf8')).toMatch(/NEXT_PUBLIC_PLATFORM_PARENT_ORIGIN:\s*process\.env\.PLATFORM_PARENT_ORIGIN \|\| ''/);
  });
});
