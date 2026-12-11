/**
 * Central registry of OpenRouter model slugs used by the AI code (lib/ai + AI routes).
 *
 * Every slug lives here once, with its env override. Swapping a model = one env var or one line.
 * `node scripts/check-model-slugs.mjs` validates the defaults (and any set overrides) against
 * GET https://openrouter.ai/api/v1/models — run it before a deploy that touches models.
 *
 * The chat writer fleet keeps its own per-writer env vars (lib/ai/chat-writer-fleet.ts) but reads its
 * defaults from here. Groq-lane ids (`AI_MODELS` in lib/ai/client.ts) are mirrored here for the check.
 */

export type ModelKey = keyof typeof MODEL_DEFAULTS;

/** default slug + the env var that overrides it (null = no override) */
export const MODEL_DEFAULTS = {
  /** chat writers (routing: lib/ai/routing-v3.ts, fleet: lib/ai/chat-writer-fleet.ts) */
  chatWriterTerra: { slug: 'openai/gpt-5.6-terra', env: 'AI_CHAT_WRITER_TERRA' },
  chatWriterClaude: { slug: 'anthropic/claude-sonnet-5', env: 'AI_CHAT_WRITER_CLAUDE5' },
  chatWriterGrok: { slug: 'x-ai/grok-4.5', env: 'AI_CHAT_WRITER_GROK' },
  /** everyday / cheap lane, test accounts, trivial turns, soft-cap lane, context condenser */
  chatWriterEveryday: { slug: 'openai/gpt-5.6-luna', env: 'AI_CHAT_WRITER_LLAMA4' },
  chatHaiku: { slug: 'anthropic/claude-haiku-5.5', env: 'AI_CHAT_WRITER_HAIKU' },
  /** context router + per-turn conversation summary */
  chatRouter: { slug: 'meta-llama/llama-4-maverick', env: 'AI_CHAT_ROUTER_MODEL' },
  /** short user-facing cards: dashboard brief, adaptive next step, trend insight, lesson feedback */
  cheapCard: { slug: 'openai/gpt-5-mini', env: null },
  /** background structured work (memory, summaries, notifications, onboarding) */
  backgroundStrong: { slug: 'openai/gpt-oss-120b', env: 'GROQ_STRONG_MODEL' },
  backgroundLight: { slug: 'openai/gpt-oss-20b', env: 'GROQ_BACKGROUND_MODEL' },
  /** memory reconcile on session close (was the retired openai/gpt-4o-mini) */
  memoryReconcile: { slug: 'openai/gpt-5-mini', env: 'MEMORY_RECONCILE_MODEL' },
  critical: { slug: 'openai/gpt-5', env: null },
  replyQc: { slug: 'google/gemini-3.1-flash-lite', env: null },
  embedding: { slug: 'openai/text-embedding-3-small', env: null },
} as const satisfies Record<string, { slug: string; env: string | null }>;

/** Slug for `key`: env override when set (non-empty), else the default. */
export function modelSlug(key: ModelKey, env: Record<string, string | undefined> = process.env): string {
  const def = MODEL_DEFAULTS[key];
  const override = def.env ? env[def.env]?.trim() : '';
  return override || def.slug;
}

/** Default slugs (for the OpenRouter availability check). */
export function allDefaultModelSlugs(): string[] {
  return [...new Set(Object.values(MODEL_DEFAULTS).map((d) => d.slug))];
}
