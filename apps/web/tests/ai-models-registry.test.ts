import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MODEL_DEFAULTS, allDefaultModelSlugs, modelSlug } from '@/lib/ai/models';
import { MEMORY_RECONCILE_LLM_CONFIG } from '@/lib/ai/user-memories/memory-reconcile-decision';

describe('central model registry', () => {
  it('env override wins only when non-empty', () => {
    expect(modelSlug('chatRouter', {})).toBe(MODEL_DEFAULTS.chatRouter.slug);
    expect(modelSlug('chatRouter', { AI_CHAT_ROUTER_MODEL: '  ' })).toBe(MODEL_DEFAULTS.chatRouter.slug);
    expect(modelSlug('chatRouter', { AI_CHAT_ROUTER_MODEL: 'x/y' })).toBe('x/y');
    expect(modelSlug('replyQc', { REPLY_QC: 'x/y' })).toBe(MODEL_DEFAULTS.replyQc.slug);
  });
  it('memory reconcile no longer uses the retired gpt-4o-mini', () => {
    expect(MEMORY_RECONCILE_LLM_CONFIG.model).not.toMatch(/gpt-4o/);
  });
  it('every default is a provider/model slug, and the check script can parse them all', () => {
    for (const s of allDefaultModelSlugs()) expect(s).toMatch(/^~?[a-z0-9-]+\/[a-z0-9.:_-]+$/);
    const src = readFileSync(new URL('../lib/ai/models.ts', import.meta.url), 'utf8');
    const parsed = [...src.matchAll(/^\s*(\w+):\s*\{\s*slug:\s*'([^']+)',\s*env:\s*(?:'([^']+)'|null)\s*\}/gm)];
    expect(parsed.length).toBe(Object.keys(MODEL_DEFAULTS).length);
  });
});
