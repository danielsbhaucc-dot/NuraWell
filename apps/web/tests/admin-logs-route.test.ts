import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from './helpers/fake-supabase';

const state = vi.hoisted(() => ({ client: null as never, denied: false }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => state.client }));
vi.mock('@/lib/api/require-ops-api-admin', () => ({
  requireOpsApiAdmin: async () => (state.denied ? { ok: false, response: new Response('{}', { status: 403 }) } : { ok: true, user: { id: 'admin-1' } }),
}));
vi.mock('@/lib/api/rate-limit', () => ({ consumeMultiRateLimits: async () => ({ ok: true }), rateLimitResponse: () => new Response('{}', { status: 429 }) }));

import { GET, POST } from '@/app/api/v1/admin/logs/route';
import { permissionFor } from '@/lib/platform/route-permissions';

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const url = 'https://ops.test/api/v1/admin/logs';
const post = (body: unknown) => POST(new Request(url, { method: 'POST', body: JSON.stringify(body) }));
type Fake = ReturnType<typeof createFakeSupabase>;
let fake: Fake;

function use(seed: Parameters<typeof createFakeSupabase>[0], broken?: string) {
  fake = createFakeSupabase(seed);
  const base = fake.client as unknown as { from: (t: string) => Record<string, unknown> };
  state.client = {
    from: (t: string) => {
      const q = base.from(t);
      q.not = () => q;
      if (t === broken) q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'db down' } }).then(res);
      return q;
    },
  } as never;
}

const errorRow = (id: string, min: number, message = 'fetch timed out for dana@example.com') => ({ id, created_at: ago(min), severity: 'error', source: 'ai/chat', route: null, message, user_id: 'user-1' });

beforeEach(() => {
  state.denied = false;
  use({
    admin_audit_log: [
      { id: 1, created_at: ago(30), actor_id: 'admin-1', method: 'SECURITY', path: 'ops_login_pending', facts: null, detail: { id: 'req-1', label: 'Chrome', code: '123456', email: 'dana@example.com' } },
      { id: 2, created_at: ago(29), actor_id: 'admin-1', method: 'SECURITY', path: 'ops_login_approved', facts: null, detail: { id: 'req-1' } },
    ],
    delivery_log: [{ id: 7, created_at: ago(20), channel: 'email', purpose: 'login', ok: false, provider_id: null, error: 'rejected' }],
    error_events: [errorRow('e1', 10), errorRow('e2', 5)],
    error_issue_state: [],
    ceo_dev_forwards: [],
  });
});

describe('admin logs route', () => {
  it('serves the activity feed the screen reads, redacted', async () => {
    const res = await GET(new Request(`${url}?range=24h`));
    const j = await res.json();
    expect(res.status).toBe(200);
    expect(j.events.map((e: { event: string }) => e.event)).toEqual(['email:login', 'ops_login_approved', 'ops_login_pending']);
    expect(j.summary).toMatchObject({ total: 3, byStatus: { failed: 1 } });
    expect(j.stories).toHaveLength(1);
    expect(Array.isArray(j.anomalies)).toBe(true);
    expect(JSON.stringify(j)).not.toMatch(/dana@example\.com|123456|admin-1|req-1/);
  });

  it('groups errors without exposing the raw message or the user', async () => {
    const j = await (await GET(new Request(`${url}?view=errors`))).json();
    expect(j.issues).toHaveLength(1);
    expect(j.issues[0]).toMatchObject({ source: 'ai/chat', count: 2, users: 1, status: 'new' });
    expect(JSON.stringify(j)).not.toMatch(/dana@example\.com|user-1/);
  });

  it('a failed read is an error, never an empty "all quiet" screen', async () => {
    use({}, 'error_events');
    expect((await GET(new Request(`${url}?view=errors`))).status).toBe(500);
    use({}, 'delivery_log');
    expect((await GET(new Request(`${url}?range=1h`))).status).toBe(500);
  });

  it('rejects unknown ranges, bad bodies and non-admins', async () => {
    expect((await GET(new Request(`${url}?range=toString`))).status).toBe(400);
    expect((await post({ action: 'error_status', fp: 'x', status: 'resolved' })).status).toBe(400);
    state.denied = true;
    expect((await GET(new Request(url))).status).toBe(403);
    expect((await post({ action: 'forward', fp: 'a'.repeat(16) })).status).toBe(403);
  });

  it('saves a status, forwards once, and says when it was already forwarded', async () => {
    const fp = (await (await GET(new Request(`${url}?view=errors`))).json()).issues[0].fingerprint as string;
    expect((await post({ action: 'error_status', fp, status: 'resolved' })).status).toBe(200);
    expect((await (await GET(new Request(`${url}?view=errors`))).json()).issues[0].status).toBe('resolved');

    expect(await (await post({ action: 'forward', fp })).json()).toEqual({ ok: true, already: false });
    expect(await (await post({ action: 'forward', fp })).json()).toEqual({ ok: true, already: true });
    expect(fake.db.ceo_dev_forwards).toHaveLength(1);
    expect(fake.db.error_issue_state[0]).toMatchObject({ fingerprint: fp, status: 'in_progress', forward_id: fake.db.ceo_dev_forwards[0].id });
    expect(String(fake.db.ceo_dev_forwards[0].body)).not.toContain('dana@example.com');

    const gone = await post({ action: 'forward', fp: 'a'.repeat(16) });
    expect(gone.status).toBe(404);
    expect((await gone.json()).error).toMatch(/[א-ת]/);
  });

  it('needs the logs permission, not owner step-up', () => {
    expect(permissionFor('/api/v1/admin/logs', 'GET')).toBe('logs.read');
    expect(permissionFor('/api/v1/admin/logs', 'POST')).toBe('logs.read');
  });
});
