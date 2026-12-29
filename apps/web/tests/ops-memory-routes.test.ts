import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ admin: true, code: null as string | null, preview: vi.fn() }));
const guard = vi.hoisted(() => async () => (h.admin ? { ok: true, user: { id: 'admin-1' } } : { ok: false, response: new Response('{}', { status: 403 }) }));
vi.mock('@/lib/api/route-guards', () => ({ requireApiAdmin: guard, requireApiSession: async () => ({ ok: true, user: { id: 'member-1' } }) }));
vi.mock('@/lib/api/require-ops-api-admin', () => ({ requireOpsApiAdmin: guard }));
vi.mock('@/lib/api/rate-limit', () => ({ consumeMultiRateLimits: async () => ({ ok: true }), rateLimitResponse: () => new Response('{}', { status: 429 }) }));
vi.mock('@/lib/platform/access/pii-access', () => ({ requirePiiGrant: async () => null }));
vi.mock('@/lib/ai/vector-memory-ingest', () => ({ previewVectorMemoryIngest: h.preview, ingestUserMessageIntoVectorMemory: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit']) q[m] = () => q;
      const answer = t === 'almog_blockers' && h.code ? { data: null, error: { code: h.code, message: 'x' } } : { data: [], error: null };
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(answer).then(res);
      return q;
    },
  }),
}));

import { GET as almog } from '@/app/api/v1/admin/users/[userId]/almog/route';
import { GET as status } from '@/app/api/v1/ai/rag-debug/status/route';
import { POST as selfTest } from '@/app/api/v1/ai/rag-self-test/route';

beforeEach(() => {
  h.admin = true;
  h.code = null;
  h.preview.mockReset().mockResolvedValue({ extraction: { facts: [] } });
  vi.stubEnv('RAG_SELF_TEST_SECRET', '');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('almog commitments route', () => {
  const get = () => almog(new Request('https://ops.test/x'), { params: Promise.resolve({ userId: 'u' }) });
  it.each(['42P01', 'PGRST205'])('%s means the table is not there yet', async (code) => {
    h.code = code;
    const res = await get();
    expect([res.status, (await res.json()).tables_ready]).toEqual([200, false]);
  });
  it('any other database error is an error, not an empty list', async () => {
    h.code = '57014';
    expect((await get()).status).toBe(500);
  });
});

describe('memory self-test route', () => {
  const post = (headers: Record<string, string> = {}) => selfTest(new Request('https://ops.test/x', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ message: 'בדיקה' }) }));
  it('refuses a signed-in member who is not an admin', async () => {
    h.admin = false;
    expect((await post()).status).toBe(403);
    expect(h.preview).not.toHaveBeenCalled();
  });
  it('still enforces the secret when one is configured', async () => {
    vi.stubEnv('RAG_SELF_TEST_SECRET', 'test-code');
    const res = await post();
    expect([res.status, (await res.json()).code]).toEqual([403, 'secret_required']);
    expect((await post({ 'x-rag-self-test-secret': 'wrong' })).status).toBe(403);
    expect((await post({ 'x-rag-self-test-secret': 'test-code' })).status).toBe(200);
  });
  it('explains a failing vector service', async () => {
    h.preview.mockRejectedValue(new Error('Upstash 401'));
    const res = await post();
    expect([res.status, (await res.json()).hint]).toEqual([502, 'Upstash 401']);
  });
});

describe('connection status', () => {
  it('a broken knowledge index is not reported as healthy', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'k');
    vi.stubEnv('UPSTASH_VECTOR_REST_URL', 'https://users.test');
    vi.stubEnv('UPSTASH_VECTOR_REST_TOKEN', 't');
    vi.stubEnv('UPSTASH_SYSTEM_VECTOR_REST_URL', 'https://system.test');
    vi.stubEnv('UPSTASH_SYSTEM_VECTOR_REST_TOKEN', 't');
    vi.stubGlobal('fetch', async (u: string) => new Response('nope', { status: String(u).startsWith('https://system.test') ? 401 : 200 }));
    expect(await (await status(new Request('https://ops.test/x'))).json()).toMatchObject({ ok: false, upstash_reachable: true, system_env_configured: true, system_reachable: false });
  });
});
