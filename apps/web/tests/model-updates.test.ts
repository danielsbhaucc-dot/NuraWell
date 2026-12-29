import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { applyUpdates, parseSlug, planUpdates, readEntries, report } from '../../../scripts/model-updates.mjs';
import { adaptGroqChatBody } from '@/lib/ai/groq-compat';
import { resolveModelPricing } from '@/lib/admin/cost-model';

const NOW = Date.parse('2026-12-29T00:00:00Z');
const model = (id: string, prompt: number, completion: number, o: Record<string, unknown> = {}) => ({
  id, created: Date.parse(id.includes('4.5') || id.includes('5.6') ? '2026-07-01' : '2026-10-01') / 1000, context_length: 400_000, expiration_date: null,
  pricing: { prompt: String(prompt / 1e6), completion: String(completion / 1e6) },
  supported_parameters: ['tools', 'response_format'], architecture: { input_modalities: ['text'] }, ...o,
});
const plan = (slug: string, list: unknown[]) => planUpdates([{ key: 'k', slug }], [model(slug, 2, 10), ...list] as never, NOW);

describe('weekly model updates', () => {
  it('reads family and version from the name', () => {
    expect(parseSlug('openai/gpt-5.6-terra')).toEqual({ family: 'openai/gpt-*-terra', version: [5, 6] });
    expect(parseSlug('anthropic/claude-sonnet-5')).toEqual({ family: 'anthropic/claude-sonnet-*', version: [5] });
    for (const s of ['openai/gpt-oss-120b', '~openai/gpt-sol-latest', 'openai/gpt-6-luna:batch', 'openai/text-embedding-3-small']) {
      expect(parseSlug(s)?.family === 'openai/gpt-*-luna' || parseSlug(s) === null || s.includes('embedding')).toBe(true);
    }
  });
  it('takes the newest version of the same family at the same price', () => {
    const p = plan('openai/gpt-5.6-terra', [model('openai/gpt-6-terra', 2, 10), model('openai/gpt-6.1-terra', 1, 5), model('openai/gpt-7-sol', 1, 5), model('openai/gpt-6.2-terra-pro', 1, 5)]);
    expect(p.updates.map((u: { to: string }) => u.to)).toEqual(['openai/gpt-6.1-terra']);
  });
  it('only reports a pricier version, and skips fresh, retiring or less capable ones', () => {
    const p = plan('x-ai/grok-4.5', [
      model('x-ai/grok-4.6', 9, 9),
      model('x-ai/grok-4.7', 2, 6, { created: NOW / 1000 - 3 * 86_400 }),
      model('x-ai/grok-4.8', 2, 6, { expiration_date: '2027-02-01' }),
      model('x-ai/grok-4.9', 2, 6, { supported_parameters: ['tools'] }),
    ]);
    expect(p.updates).toEqual([]);
    expect(p.pricier.map((u: { to: string }) => u.to)).toEqual(['x-ai/grok-4.6']);
    expect(report(p)).toContain('עולות יותר');
  });
  it('never prepares a version that rejects the thinking level we ask for', () => {
    const can = { reasoning: { mandatory: false, supported_efforts: ['high', 'low', 'none'] } };
    const must = { reasoning: { mandatory: true, supported_efforts: ['high', 'low'] } };
    const check = (from: object, to: object) =>
      planUpdates([{ key: 'k', slug: 'anthropic/claude-sonnet-5' }], [model('anthropic/claude-sonnet-5', 2, 10, { created: 1, ...from }), model('anthropic/claude-sonnet-5.5', 2, 10, to)] as never, NOW);
    const blocked = check(can, must);
    expect(blocked.updates).toEqual([]);
    expect(blocked.manual.map((u: { to: string }) => u.to)).toEqual(['anthropic/claude-sonnet-5.5']);
    expect(report(blocked)).toContain('דורשות התאמה בקוד');
    expect(check(must, must).updates).toHaveLength(1);
    expect(check(can, can).updates).toHaveLength(1);
  });
  it('goes by release date too: grok-4.20 is older than grok-4.5', () => {
    const old = { created: Date.parse('2026-03-01') / 1000 };
    expect(plan('x-ai/grok-4.5', [model('x-ai/grok-4.20', 1, 2, old)]).updates).toEqual([]);
  });
  it('warns before a model is retired and rewrites only the matching line', () => {
    expect(planUpdates([{ key: 'k', slug: 'openai/gpt-5' }], [model('openai/gpt-5', 1, 1, { expiration_date: '2027-02-09' })] as never, NOW).retiring).toHaveLength(1);
    const src = "  a: { slug: 'x-ai/grok-4.5', env: 'A' },\n  b: { slug: 'x-ai/grok-4.5', env: null },";
    const out = applyUpdates(src, [{ key: 'b', from: 'x-ai/grok-4.5', to: 'x-ai/grok-4.7' }] as never);
    expect(readEntries(out).map((e: { slug: string }) => e.slug)).toEqual(['x-ai/grok-4.5', 'x-ai/grok-4.7']);
  });
});

describe('newer OpenAI names keep the same request handling and price', () => {
  it('adds hidden low reasoning and headroom', () => {
    for (const m of ['~openai/gpt-sol-latest', 'openai/gpt-6.2-sol', 'openai/gpt-7-mini']) {
      expect(adaptGroqChatBody({ model: m, max_tokens: 600 }, { viaOpenRouter: true }).reasoning).toEqual({ effort: 'low', exclude: true });
    }
    for (const m of ['openai/gpt-6-chat', 'openai/gpt-4o-mini', 'openai/gpt-5.6-luna']) {
      expect(adaptGroqChatBody({ model: m, max_tokens: 600 }, { viaOpenRouter: true }).reasoning).toBeUndefined();
    }
  });
  it('knows the price of the always-latest name', () => {
    expect(resolveModelPricing('~openai/gpt-sol-latest').output).toBe(10);
    expect(resolveModelPricing('openai/gpt-6.2-sol').output).toBe(10);
  });
});
