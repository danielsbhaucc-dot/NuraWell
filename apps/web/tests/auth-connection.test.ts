/**
 * The internal connection answers exactly like the code it wraps, in all four switch positions, and the shared face
 * knows nothing about who is behind it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/supabase/admin', async () => (await import('./support/signin-world')).adminModule());
vi.mock('@/lib/supabase/server', async () => { const w = await import('./support/signin-world'); return { createClient: async () => w.browserClient }; });
vi.mock('next/headers', async () => (await import('./support/signin-world')).headersModule());
vi.mock('next/navigation', async () => { const w = await import('./support/signin-world'); return { redirect: (to: string) => { throw new w.Redirected(to); } }; });
vi.mock('@/lib/central/license-gate', async (original) => ({ ...(await original<object>()), licenseReasonFor: async () => (await import('./support/signin-world')).world.license }));
vi.mock('@/lib/api/rate-limit', () => ({ consumeRateLimit: async () => ({ ok: true }) }));
vi.mock('@/lib/auth/password-policy', async (original) => ({ ...(await original<object>()), checkPasswordPolicy: async () => ({ ok: true }) }));
vi.mock('@/lib/privacy/delete-user-account', async () => {
  const w = await import('./support/signin-world');
  return { deleteUserAccountCompletely: async () => { w.world.effects.push('account data deleted'); return { ok: true, vectorsRemoved: 3 }; } };
});

import { adminModule, browserClient, cookieHeader, fakeFetch, HOST, MODES, observe, PASSWORD, resetWorld, SECRET, signedIn, world } from './support/signin-world';
import { internalConnection as connection } from '@/lib/central/auth-connection';
import { internalConnectionText } from '@/lib/central/auth-connection-text';
import { resetSigninModeCache, signinMode } from '@/lib/central/parent-signin';
import { localMethodAllowed } from '@/lib/central/parent-provision';
import { centralPasswordLogin } from '@/lib/central/parent-password';
import { changePassword } from '@/lib/central/parent-password-change';
import { deleteWithParent } from '@/lib/central/parent-leave';
import { allowUserServerAction, enforceParentSessionPage, refuseParentSession, rememberParentSession, revokeBrowserParentSession } from '@/lib/central/parent-data-plane';
import { PARENT } from '@/lib/central/parent-connect';
import { PARENT_PURCHASES_HREF } from '@/lib/central/parent-links';
import { NO_LICENSE_HREF, SIGNIN_ERRORS } from '@/lib/central/parent-signin-text';

const request = (path: string, body?: unknown) =>
  new NextRequest(`${HOST}${path}`, { method: body ? 'POST' : 'GET', headers: { cookie: cookieHeader(), origin: HOST }, body: body ? JSON.stringify(body) : undefined });
const me = () => world.people.find((p) => p.id === world.signedIn)!;
const admin = () => adminModule().createAdminClient() as never;
const people = ['plain', 'flagged'] as const;
const proofs = ['none', 'valid', 'revoked'] as const;

/** name → [today's code, the connection]. Each side starts from the same new world. */
const pairs: Record<string, [() => Promise<unknown>, () => Promise<unknown>]> = {};
for (const who of people) {
  for (const parent of ['ok', 'credentials', 'down']) {
    const sign = () => { world.parent = parent; return request('/api/v1/central/password', { email: `${who}@example.test`, password: PASSWORD }); };
    pairs[`password, ${who}, parent ${parent}`] = [() => centralPasswordLogin(sign()), () => connection.signInWithPassword(sign())];
    const change = () => { world.parent = parent; signedIn(`u-${who}`); return request('/api/v1/account/password', { current: 'Old-synthetic-1', password: PASSWORD }); };
    pairs[`change password, ${who}, parent ${parent}`] = [() => changePassword(change()), () => connection.changePassword(change())];
  }
  for (const proof of proofs) {
    const enter = () => signedIn(`u-${who}`, proof);
    pairs[`page, ${who}, proof ${proof}`] = [async () => { enter(); await enforceParentSessionPage(me()); }, async () => { enter(); await connection.session.enforcePage(me()); }];
    pairs[`api, ${who}, proof ${proof}`] = [() => { enter(); return refuseParentSession(request('/x'), browserClient, me()); }, () => { enter(); return connection.session.refuseRequest(request('/x'), browserClient, me()); }];
    pairs[`action, ${who}, proof ${proof}`] = [() => { enter(); return allowUserServerAction(); }, () => { enter(); return connection.session.allowAction(); }];
    pairs[`renew, ${who}, proof ${proof}`] = [
      async () => { enter(); const r = NextResponse.next(); await rememberParentSession(request('/x'), r, browserClient, me()); return r; },
      async () => { enter(); const r = NextResponse.next(); await connection.session.renew(request('/x'), r, browserClient, me()); return r; },
    ];
  }
}
pairs['sign out'] = [() => { signedIn('u-flagged', 'valid'); return revokeBrowserParentSession(); }, () => { signedIn('u-flagged', 'valid'); return connection.session.end(); }];

describe('internal connection', () => {
  beforeEach(() => {
    vi.stubEnv('PLATFORM_ID_CLIENT_SECRET', SECRET);
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const inMode = (mode: (typeof MODES)[number]) => { resetWorld({ mode }); resetSigninModeCache(); };

  it.each(Object.keys(pairs))('same answer and same effects: %s', async (name) => {
    const [today, wrapped] = pairs[name]!;
    for (const mode of MODES) {
      inMode(mode);
      const expected = await observe(today);
      inMode(mode);
      expect(await observe(wrapped), mode).toEqual(expected);
    }
  });

  it.each(MODES)('credentials belong outside exactly when the own methods are closed (%s)', async (mode) => {
    inMode(mode);
    expect(await connection.credentialsOwner()).toBe(localMethodAllowed(await signinMode()) ? 'product' : 'external');
  });

  it('password reset: outside only for accounts that need the outside proof', async () => {
    const seen: Record<string, string[]> = {};
    for (const mode of MODES) {
      inMode(mode);
      seen[mode] = [];
      for (const id of ['u-plain', 'u-flagged']) {
        const r = await connection.passwordReset(world.people.find((p) => p.id === id)!);
        if (r.owner === 'external') expect(r.url).toBe(`${PARENT}/account/reset/`);
        seen[mode].push(r.owner);
      }
    }
    expect(seen).toEqual({ off: ['product', 'product'], test: ['product', 'external'], all: ['external', 'external'], unreadable: ['product', 'product'] });
  });

  it.each(['ok', 'down'])('account deletion carries the same facts (parent %s)', async (parent) => {
    resetWorld({ mode: 'all', parent });
    const today = await deleteWithParent(admin(), 'u-plain', 'plain@example.test');
    const effects = [...world.effects];
    resetWorld({ mode: 'all', parent });
    const wrapped = await connection.deleteAccount({ admin: admin(), userId: 'u-plain', email: 'plain@example.test' });
    expect(world.effects).toEqual(effects);
    expect(wrapped).toEqual(today.ok ? { ok: true, removed: { vectors: today.vectorsRemoved }, external: { state: today.parent, deletionAt: today.scheduledFor } } : today);
    expect(wrapped.ok).toBe(parent === 'ok');
  });

  it('texts and links are the ones on the screens today', () => {
    expect(internalConnectionText.errors).toBe(SIGNIN_ERRORS);
    expect(internalConnectionText.noMembership?.href).toBe(NO_LICENSE_HREF);
    expect(internalConnectionText.account?.href).toBe(PARENT_PURCHASES_HREF);
  });
});

describe('the shared face', () => {
  it('does not name the outside identity, the product or a framework', () => {
    const root = join(__dirname, '../../../packages/@platform/auth');
    for (const file of readdirSync(join(root, 'src'))) {
      const source = readFileSync(join(root, 'src', file), 'utf8');
      expect(source, file).not.toMatch(/parent|central|nurawell|platform-core/i);
      expect(source, file).not.toMatch(/from ['"](next|@supabase|@\/)/);
      expect(source, file).not.toMatch(/process\.env/);
    }
  });
});
