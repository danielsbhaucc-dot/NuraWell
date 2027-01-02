import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  role: 'user', grants: [] as object[], stepUp: false, auditError: false,
  deleteAccount: vi.fn(), audit: vi.fn(), select: vi.fn(),
}));
const uid = '11111111-1111-4111-8111-111111111111';
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api/require-ops-api-admin', () => ({ requireOpsApiAdmin: async () => ({
  ok: true, user: { id: 'admin-1' },
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } },
}) }));
vi.mock('@/lib/api/rate-limit', () => ({ consumeMultiRateLimits: async () => ({ ok: true }), rateLimitResponse: vi.fn() }));
vi.mock('@/lib/ops/sensitive-stepup', () => ({ hasSensitiveStepUp: async () => state.stepUp }));
vi.mock('@/lib/platform/access/pii-access', () => ({ requirePiiGrant: vi.fn() }));
vi.mock('@/lib/platform/authorize', () => ({ loadActor: async () => ({ userId: 'admin-1', grants: [], kind: 'human' }) }));
vi.mock('@/lib/crypto/pii-fields', () => ({ decProfileResult: vi.fn() }));
vi.mock('@/lib/admin/build-user-journey-report', () => ({ buildAdminUserJourneyReport: vi.fn() }));
vi.mock('@/lib/admin/update-user-onboarding', () => ({ applyAdminProfilePatch: vi.fn() }));
vi.mock('@/lib/module-api/privacy-retention/lib-privacy-delete-user-account', () => ({
  deleteUserAccountCompletely: (...args: unknown[]) => { state.deleteAccount(...args); return Promise.resolve({ ok: true }); },
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const result = () => table === 'iam_grants' ? state.grants : [{
        id: uid, role: state.role, onboarding_completed: true, created_at: '2026-10-25',
        full_name: 'synthetic name', email: 'synthetic@example.test', health: 'synthetic data',
      }];
      const query = {
        select: (fields: string) => { state.select(fields); return query; },
        eq: () => query, is: () => query, order: () => query,
        limit: async () => ({ data: result(), error: null }),
        maybeSingle: async () => ({ data: result()[0], error: null }),
        insert: async (row: unknown) => { state.audit(row); return { error: state.auditError ? { message: 'down' } : null }; },
      };
      return query;
    },
  }),
}));
import { GET } from '@/app/api/v1/admin/users/route';
import { DELETE } from '@/app/api/v1/admin/users/[userId]/route';
const req = () => new Request('https://example.test/api/v1/admin/users/' + uid, { method: 'DELETE' });
const ctx = () => ({ params: Promise.resolve({ userId: uid }) });
beforeEach(() => {
  state.role = 'user'; state.grants = []; state.stepUp = false; state.auditError = false;
  state.select.mockClear(); state.audit.mockClear(); state.deleteAccount.mockClear();
});
describe('minimal directory', () => {
  it('never returns private fields even if returned unexpectedly by the database', async () => {
    const r = await GET(new Request('https://example.test/api/v1/admin/users'));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ users: [{ id: uid, role: 'user', onboarding_completed: true, created_at: '2026-10-25' }], total: 1, canDelete: false });
    expect(state.select).toHaveBeenCalledWith('id, role, onboarding_completed, created_at');
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('does not perform a name search', async () => {
    const r = await GET(new Request('https://example.test/api/v1/admin/users?q=someone'));
    expect((await r.json()).users).toEqual([]);
    expect(state.select).not.toHaveBeenCalled();
  });
});
describe('account deletion safety beyond the owner route guard', () => {
  it('requires fresh sensitive step-up', async () => {
    expect((await DELETE(req(), ctx())).status).toBe(403);
    expect(state.deleteAccount).not.toHaveBeenCalled();
  });
  it('rejects staff and accounts with IAM grants', async () => {
    state.stepUp = true; state.role = 'admin';
    expect((await DELETE(req(), ctx())).status).toBe(403);
    state.role = 'user'; state.grants = [{ id: 'grant' }];
    expect((await DELETE(req(), ctx())).status).toBe(403);
    expect(state.deleteAccount).not.toHaveBeenCalled();
  });
  it('fails closed when audit intent cannot be stored', async () => {
    state.stepUp = true; state.auditError = true;
    expect((await DELETE(req(), ctx())).status).toBe(503);
    expect(state.deleteAccount).not.toHaveBeenCalled();
  });
  it('records intent and completion around the authorized deletion', async () => {
    state.stepUp = true;
    expect((await DELETE(req(), ctx())).status).toBe(200);
    expect(state.deleteAccount).toHaveBeenCalledOnce();
    expect(state.audit.mock.calls.map(c => c[0].path)).toEqual(['admin/user-delete:intent', 'admin/user-delete:completed']);
    expect(state.audit.mock.invocationCallOrder[0]).toBeLessThan(state.deleteAccount.mock.invocationCallOrder[0]);
  });
});
