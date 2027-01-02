import { describe, expect, it, vi, beforeEach } from 'vitest';

const state = { mode: 'off' as string, verify: { data: { user: null, session: null }, error: { message: 'bad' } } as unknown, updated: vi.fn(), signedOut: vi.fn(), sent: vi.fn() };
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => unknown) => { void fn(); } }));
vi.mock('@/lib/api/rate-limit', () => ({ consumeRateLimit: async () => ({ ok: true, limit: 5, remaining: 4, resetAt: 0 }) }));
vi.mock('@/lib/email/resend', () => ({ sendResendEmail: async (...a: unknown[]) => { state.sent(...a); return { ok: true }; } }));
vi.mock('@/lib/public-app-url', () => ({ publicAppBaseNoSlashFromServer: async () => 'https://nurawell.ai' }));
vi.mock('@/lib/central/parent-signin', () => ({
  signinMode: async () => state.mode,
  sessionProofRequired: (m: string) => m === 'all',
}));
vi.mock('@/lib/auth/password-policy', () => ({
  checkPasswordPolicy: async (p: string) => (p.length >= 12 && /\d/.test(p) ? { ok: true } : { ok: false, error: 'weak' }),
  PASSWORD_ERRORS: { equalsEmail: 'eq' },
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { verifyOtp: async () => state.verify } }) }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async () => ({ data: null }),
    auth: { admin: {
      updateUserById: async (...a: unknown[]) => { state.updated(...a); return { error: null }; },
      signOut: async (...a: unknown[]) => { state.signedOut(...a); return { error: null }; },
    } },
  }),
}));
import { confirmPasswordReset, requestPasswordReset } from '@/lib/auth/password-reset';

const post = (path: string, body: unknown, origin = 'https://nurawell.ai') =>
  new Request(`https://nurawell.ai${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('password reset', () => {
  beforeEach(() => { state.mode = 'off'; state.updated.mockClear(); state.signedOut.mockClear(); state.sent.mockClear(); });

  it('request answers the same for an unknown address and sends nothing', async () => {
    const r = await requestPasswordReset(post('/api/v1/auth/password-reset/request', { email: 'nobody@example.com' }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    await new Promise((res) => setTimeout(res, 10));
    expect(state.sent).not.toHaveBeenCalled();
  });

  it('request refuses a cross-origin call', async () => {
    expect((await requestPasswordReset(post('/x', { email: 'a@b.co' }, 'https://evil.example'))).status).toBe(403);
  });

  it('confirm checks the policy before burning the token', async () => {
    const r = await confirmPasswordReset(post('/x', { token: 'a'.repeat(40), password: 'short' }));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe('password');
  });

  it('confirm rejects an invalid token', async () => {
    state.verify = { data: { user: null, session: null }, error: { message: 'expired' } };
    const r = await confirmPasswordReset(post('/x', { token: 'a'.repeat(40), password: 'GoodPassword123' }));
    expect((await r.json()).error).toBe('token_invalid');
    expect(state.updated).not.toHaveBeenCalled();
  });

  it('confirm sets the password and signs out every session', async () => {
    state.verify = { data: { user: { id: 'u1', email: 'dana@example.com', app_metadata: {} }, session: { access_token: 'at' } }, error: null };
    const r = await confirmPasswordReset(post('/x', { token: 'a'.repeat(40), password: 'GoodPassword123' }));
    expect(r.status).toBe(200);
    expect(state.updated).toHaveBeenCalledWith('u1', { password: 'GoodPassword123' });
    expect(state.signedOut).toHaveBeenCalledWith('at', 'global');
  });

  it('confirm refuses accounts whose password belongs to the parent identity', async () => {
    state.mode = 'all';
    state.verify = { data: { user: { id: 'u1', email: 'dana@example.com', app_metadata: {} }, session: { access_token: 'at' } }, error: null };
    const r = await confirmPasswordReset(post('/x', { token: 'a'.repeat(40), password: 'GoodPassword123' }));
    expect(r.status).toBe(409);
    expect(state.updated).not.toHaveBeenCalled();
    expect(state.signedOut).toHaveBeenCalled();
  });
});
