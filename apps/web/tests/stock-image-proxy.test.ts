import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/require-ops-api-admin', () => ({ requireOpsApiAdmin: async () => ({ ok: true, user: { id: 'admin-1' } }) }));
vi.mock('@/lib/api/rate-limit', () => ({ consumeMultiRateLimits: async () => ({ ok: true }), rateLimitResponse: () => new Response('{}', { status: 429 }) }));

import { GET } from '@/app/api/v1/admin/stock-images/proxy/route';

const fetchMock = vi.fn();
const get = (url: string) => GET(new Request(`https://ops.test/x?url=${encodeURIComponent(url)}`));
const requested = () => new URL(String(fetchMock.mock.calls[0]?.[0]));

describe('stock image proxy', () => {
  beforeEach(() => {
    fetchMock.mockReset().mockImplementation(async () => new Response('img', { headers: { 'content-type': 'image/png' } }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('fetches an allowed picture with its path and query', async () => {
    expect((await get('https://images.pexels.com/photos/1/a%20b.png?w=800&h=600')).status).toBe(200);
    expect(requested().href).toBe('https://images.pexels.com/photos/1/a%20b.png?w=800&h=600');
  });
  it.each(['https://pixabay.com//example.com/x.png', 'https://pixabay.com///example.com/x.png', 'https://pixabay.com/\\example.com/x.png'])(
    'stays on the allowed host for %s',
    async (url) => {
      await get(url);
      for (const [target] of fetchMock.mock.calls) expect(new URL(String(target)).hostname).toBe('pixabay.com');
    }
  );
  it.each(['https://example.com/x.png', 'http://pixabay.com/x.png', 'https://pixabay.com.example.com/x.png', 'https://pixabay.com@example.com/x.png'])(
    'refuses %s',
    async (url) => {
      expect((await get(url)).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );
});
