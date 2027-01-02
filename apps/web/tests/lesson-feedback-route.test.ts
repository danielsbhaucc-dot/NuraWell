import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ generate: vi.fn(), insert: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('ai', () => ({ generateText: m.generate }));
vi.mock('@/lib/ai/provider-factory', () => ({ createAiProvider: () => ({ chat: (slug: string) => slug }) }));
vi.mock('@/lib/ai/ai-route-guard', () => ({ aiRouteGuard: async () => null }));
vi.mock('@/lib/ai/usage-meter', () => ({ enterAiUsage: vi.fn(), meteredFetch: () => fetch }));
vi.mock('@/lib/ai/memory', () => ({ buildUserContext: async () => ({ contextString: 'ctx', raw: { aiContext: {} } }) }));
vi.mock('@/lib/ai/almog-coaching-style', () => ({ buildCoachingStylePromptBlock: () => '' }));
vi.mock('@/lib/ai/insert-ai-interaction', () => ({ insertAiInteraction: m.insert }));
vi.mock('@/lib/api/route-guards', () => ({ requireApiSession: async () => ({ ok: true, user: { id: 'u' }, supabase: {} }) }));

import { POST } from '@/app/api/v1/ai/lesson-feedback/route';

const send = async () => {
  const res = await POST(
    new Request('http://localhost/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ interaction_type: 'quiz', score: 90 }) })
  );
  return { status: res.status, body: (await res.json()) as { reply: string } };
};

describe('POST ai/lesson-feedback', () => {
  beforeEach(() => {
    m.generate.mockReset();
    m.insert.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  it('sends the event to the model and saves its answer', async () => {
    m.generate.mockResolvedValue({ text: ' יפה מאוד ', usage: { totalTokens: 7 } });
    expect(await send()).toMatchObject({ status: 200, body: { reply: 'יפה מאוד' } });
    expect(m.generate.mock.calls[0]![0].messages[0].content).toBe('סוג אינטראקציה: quiz\nציון: 90');
    expect(m.insert.mock.calls[1]![1]).toMatchObject({ role: 'assistant', tokens_used: 7, metadata: { fallback_used: false } });
  });
  it('a failed or empty answer becomes the canned text, marked as such', async () => {
    m.generate.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ text: '' });
    for (let i = 0; i < 2; i += 1) {
      expect((await send()).body.reply).toContain('חידון');
      expect(m.insert.mock.calls.at(-1)![1]).toMatchObject({ metadata: { fallback_used: true } });
    }
  });
});
