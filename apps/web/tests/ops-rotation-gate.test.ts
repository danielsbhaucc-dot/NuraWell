import { beforeEach, describe, expect, it, vi } from 'vitest';

/** After a break-glass reset the admin API must refuse, not only the Ops screen (docs/security/INCIDENT_RESPONSE.he.md). */
const world = vi.hoisted(() => ({ rotation: false, dbDown: false }));

vi.mock('../lib/supabase/api-route-client', () => ({
  createSupabaseForApiRoute: async () => ({
    supabase: {
      from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { role: 'admin' }, error: null }) }) }) }),
      auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
    },
    user: { id: 'admin-1', app_metadata: {} },
    authError: null,
  }),
}));
vi.mock('../lib/demo-access/active-session', () => ({ hasActiveDemoAccessSession: async () => false }));
vi.mock('@/lib/central/parent-signin', () => ({ signinMode: async () => 'off', centralAuthOn: () => false, accessClosed: () => false }));
vi.mock('@/lib/security/ir', () => ({ readLockdown: async () => null, lockdownDecision: () => null }));
vi.mock('@/lib/logs/signals', () => ({ recordAdminDenial: async () => undefined, hashIp: () => '', requestIp: () => '' }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table !== 'ops_security_state') throw new Error('not in this test');
      const answer = world.dbDown ? { data: null, error: { message: 'down' } } : { data: { password_rotation_required: world.rotation }, error: null };
      return { select: () => ({ eq: () => ({ maybeSingle: async () => answer }) }) };
    },
  }),
}));

import { requireApiAdmin } from '@/lib/api/route-guards';

const codeFor = async (path: string): Promise<string | null> => {
  const result = await requireApiAdmin(new Request(`https://ops.nurawell.ai${path}`), { skipDeviceGate: true });
  if (result.ok) return null;
  return ((await result.response.json()) as { code?: string }).code ?? null;
};

describe('admin API while a password change is pending', () => {
  beforeEach(() => { world.rotation = false; world.dbDown = false; });

  it('refuses admin and Ops routes until a new password is set', async () => {
    world.rotation = true;
    expect(await codeFor('/api/v1/admin/users')).toBe('password_rotation_required');
    expect(await codeFor('/api/v1/ops/iam/products')).toBe('password_rotation_required');
  });
  it('keeps the routes that lead to the new password open', async () => {
    world.rotation = true;
    for (const path of ['/api/v1/ops/security/rotate-password', '/api/v1/ops/device', '/api/v1/ops/stepup/begin']) {
      expect(await codeFor(path)).not.toBe('password_rotation_required');
    }
  });
  it('refuses when the state cannot be read, and never otherwise', async () => {
    expect(await codeFor('/api/v1/admin/users')).not.toBe('password_rotation_required');
    world.dbDown = true;
    expect(await codeFor('/api/v1/admin/users')).toBe('password_rotation_required');
  });
});
