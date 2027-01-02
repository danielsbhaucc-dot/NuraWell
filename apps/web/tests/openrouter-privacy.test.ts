import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { privateProviderPrefs } from '@/lib/ai/openrouter-privacy';
import { meteredFetch } from '@/lib/ai/usage-meter';
import { generateChatSummaryInsight } from '@/lib/ai/chat-memory/chat-summary-llm';

type Sent = { url: string; body: Record<string, unknown> };
const recorder = (reply: unknown) => {
  const sent: Sent[] = [];
  const fake = vi.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.body) sent.push({ url: String(url), body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return { sent, fake: fake as unknown as typeof fetch };
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('which OpenRouter hosts may see user text', () => {
  it('blocks GMI Cloud and storing hosts, and keeps what the caller asked for', () => {
    expect(privateProviderPrefs(undefined)).toEqual({ ignore: ['gmicloud'], data_collection: 'deny' });
    expect(privateProviderPrefs({ only: ['groq'], sort: 'price', ignore: ['other', 'gmicloud'] })).toEqual({
      only: ['groq'], sort: 'price', ignore: ['other', 'gmicloud'], data_collection: 'deny',
    });
  });
  it('the emergency switch reopens storing hosts, never GMI Cloud', () => {
    vi.stubEnv('OPENROUTER_DATA_COLLECTION', 'allow');
    expect(privateProviderPrefs({})).toEqual({ ignore: ['gmicloud'] });
  });
  it.each(['chat/completions', 'embeddings'])('%s goes out with the rule', async (path) => {
    const { sent, fake } = recorder({ usage: { cost: 0 } });
    await meteredFetch(fake, { feature: 'test' })(`https://openrouter.ai/api/v1/${path}`, { method: 'POST', body: JSON.stringify({ model: 'x/y', input: 'א' }) });
    expect(sent[0]!.body.provider).toMatchObject({ ignore: ['gmicloud'], data_collection: 'deny' });
  });
  it('the batch request, which does not pass through the meter, carries the same rule', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
    vi.stubEnv('CHAT_SUMMARY_USE_BATCH', '1');
    const { sent, fake } = recorder({});
    vi.stubGlobal('fetch', fake);
    await generateChatSummaryInsight({ type: 'daily', periodKey: '2027-01-02', firstName: 'נועה', sourceBlock: '' }).catch(() => null);
    const batch = sent.find(({ url }) => url.endsWith('/batches'));
    const [inner] = batch!.body.requests as Array<{ body: Record<string, unknown> }>;
    expect(inner!.body.provider).toMatchObject({ ignore: ['gmicloud'], data_collection: 'deny' });
  });
  it('the embeddings backfill script sends the same rule', () => {
    const script = readFileSync(join(__dirname, '../scripts/backfill-insight-vectors-upstash.mjs'), 'utf8');
    expect(script).toContain("provider: { ignore: ['gmicloud'], data_collection: 'deny' }");
  });
});
