import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';

/** stands in for public.rate_limit_consume: one counter per (key, window), as in production */
function fakeRpc() {
  const counts = new Map<string, number>();
  return vi.fn(async (_url: string, init: RequestInit) => {
    const { p_key, p_window_seconds } = JSON.parse(String(init.body)) as { p_key: string; p_window_seconds: number };
    const k = `${p_key}:${p_window_seconds}`;
    const hits = (counts.get(k) ?? 0) + 1;
    counts.set(k, hits);
    return new Response(JSON.stringify([{ hits, reset_at: new Date(Date.now() + p_window_seconds * 1000).toISOString() }]), { status: 200 });
  });
}

describe('consumeMultiRateLimitsParallel', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('RATE_LIMIT_BACKEND', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const run = async (fn: 'consumeMultiRateLimits' | 'consumeMultiRateLimitsParallel', windows: Array<{ limit: number; windowSeconds: number }>, n: number) => {
    vi.resetModules();
    vi.stubGlobal('fetch', fakeRpc());
    const mod = await import('@/lib/api/rate-limit');
    const out = [];
    for (let i = 0; i < n; i++) out.push(await mod[fn]('u1', 'rl_test', windows));
    return out.map((r) => [r.ok, r.limit]);
  };

  it('per-minute window refuses first, same verdicts as the sequential version', async () => {
    const w = [{ limit: 2, windowSeconds: 60 }, { limit: 5, windowSeconds: 3600 }];
    const par = await run('consumeMultiRateLimitsParallel', w, 4);
    expect(par).toEqual(await run('consumeMultiRateLimits', w, 4));
    expect(par).toEqual([[true, 5], [true, 5], [false, 2], [false, 2]]);
  });

  it('hourly window refuses when only it is exhausted, same verdicts as the sequential version', async () => {
    const w = [{ limit: 100, windowSeconds: 60 }, { limit: 2, windowSeconds: 3600 }];
    const par = await run('consumeMultiRateLimitsParallel', w, 3);
    expect(par).toEqual(await run('consumeMultiRateLimits', w, 3));
    expect(par).toEqual([[true, 2], [true, 2], [false, 2]]);
  });

  it('checks the windows at the same time (one round trip of latency, not two)', async () => {
    vi.resetModules();
    let inFlight = 0;
    let maxInFlight = 0;
    const rpc = fakeRpc();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return rpc(url, init);
    }));
    const mod = await import('@/lib/api/rate-limit');
    await mod.consumeMultiRateLimitsParallel('u2', 'rl_test', [{ limit: 5, windowSeconds: 60 }, { limit: 5, windowSeconds: 3600 }]);
    expect(maxInFlight).toBe(2);
  });
});
