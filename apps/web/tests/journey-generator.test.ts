import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/v1/admin/journey/ai-generate/route';

const h = vi.hoisted(() => ({ create: vi.fn(), failStations: new Set<string>(), failSteps: new Set<string>() }));
vi.mock('@/lib/module-api/agent/lib-ai-client', () => ({
  AI_MODELS: { critical: 'm', background_groq_strong: 'g' },
  openrouter: { chat: { completions: { create: h.create } } },
  groq: { chat: { completions: { create: h.create } } },
}));
vi.mock('@/lib/module-api/agent/lib-ai-groq-compat', () => ({ isGroqLaneAvailable: () => false }));
vi.mock('@/lib/api/require-ops-api-admin', () => ({ requireOpsApiAdmin: async () => ({ ok: true, user: { id: 'u' } }) }));
vi.mock('@/lib/api/rate-limit', () => ({ consumeMultiRateLimits: async () => ({ ok: true }), rateLimitResponse: () => new Response() }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
      insert: (row: { title: string }) => ({
        select: () => ({
          single: async () =>
            (table === 'journey_stations' ? h.failStations : h.failSteps).has(row.title)
              ? { data: null, error: { message: 'insert failed' } }
              : { data: { id: row.title }, error: null },
        }),
      }),
    }),
  }),
}));

const blueprint = {
  journey_title: 'מ',
  stations: [
    { title: 'א', steps: [{ title: 'א1' }, { title: 'א2' }] },
    { title: 'ב', steps: [{ title: 'ב1' }] },
  ],
};
const run = async () => {
  const res = await POST(
    new Request('http://localhost/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'מסע לשינה טובה', persist: true }) })
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};

describe('POST journey/ai-generate', () => {
  beforeEach(() => {
    h.create.mockReset().mockResolvedValue({ choices: [{ message: { content: JSON.stringify(blueprint) } }] });
    h.failStations.clear();
    h.failSteps.clear();
    vi.stubEnv('OPENROUTER_API_KEY', 'k');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  it('reports what was not saved', async () => {
    h.failStations.add('ב');
    h.failSteps.add('א2');
    expect((await run()).json).toMatchObject({ created: { stations: 1, steps: 1 }, failed: { stations: 1, steps: 2 } });
  });
  it('is an error when nothing was saved', async () => {
    h.failStations.add('א').add('ב');
    const r = await run();
    expect(r.status).toBe(500);
    expect(String(r.json.error)).toMatch(/לשמור/);
  });
  it('does not save a journey with foreign letters', async () => {
    h.create.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ ...blueprint, journey_title: 'מסע ظاهر' }) } }] });
    const r = await run();
    expect(h.create).toHaveBeenCalledTimes(2);
    expect(r.status).toBe(502);
    expect(String(r.json.error)).toContain('שפה זרה');
  });
});
