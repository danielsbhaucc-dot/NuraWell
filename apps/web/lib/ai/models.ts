/**
 * Central registry of OpenRouter model slugs used by the AI code (lib/ai + AI routes).
 *
 * Every slug lives here once, with its env override. Swapping a model = one env var or one line.
 * `node scripts/check-model-slugs.mjs` validates the defaults (and any set overrides) against
 * GET https://openrouter.ai/api/v1/models — run it before a deploy that touches models.
 * `scripts/model-updates.mjs` (repo root) runs every week and proposes newer versions of the same family at the same price or less.
 *
 * The chat writer fleet keeps its own per-writer env vars (lib/ai/chat-writer-fleet.ts) but reads its
 * defaults from here. Groq-lane ids (`AI_MODELS` in lib/ai/client.ts) are mirrored here for the check.
 */

export type ModelKey = keyof typeof MODEL_DEFAULTS;

/** default slug + the env var that overrides it (null = no override) */
export const MODEL_DEFAULTS = {
  /** chat writers (routing: lib/ai/routing-v3.ts, fleet: lib/ai/chat-writer-fleet.ts) */
  chatWriterTerra: { slug: 'openai/gpt-6.1-terra', env: 'AI_CHAT_WRITER_TERRA' },
  /** content engine: research, fact check, editor, judge. Kept apart from `critical`: its checks were tested on this model (2026-12-29) */
  contentChecker: { slug: 'openai/gpt-5', env: 'CONTENT_CHECKER_MODEL' },
  /** content engine: a second fact checker, from another maker than both the writer and `contentChecker` */
  contentSecond: { slug: 'x-ai/grok-4.5', env: 'CONTENT_SECOND_MODEL' },
  chatWriterClaude: { slug: 'anthropic/claude-sonnet-5.5', env: 'AI_CHAT_WRITER_CLAUDE5' },
  chatWriterGrok: { slug: 'x-ai/grok-4.7', env: 'AI_CHAT_WRITER_GROK' },
  /** everyday / cheap lane, test accounts, trivial turns, soft-cap lane, context condenser */
  chatWriterEveryday: { slug: 'openai/gpt-6-luna', env: 'AI_CHAT_WRITER_LLAMA4' },
  chatHaiku: { slug: 'anthropic/claude-haiku-5.5', env: 'AI_CHAT_WRITER_HAIKU' },
  /** lane classifier for every chat turn (lib/ai/almog-lanes.ts): fast, cheap, good Hebrew (~0.5s, ~25 output tokens) */
  /**
   * Llama 3.3 70B pinned to Groq (AI_CHAT_LANE_PROVIDER, default Groq): ~0.3s, good-enough Hebrew for a
   * 7-way label. On OpenRouter Groq hosts only Llama 3.3 70B / 3.1 8B (checked 2026-12-19; no Llama 4),
   * and 8B is too weak in Hebrew. Swap to the fallback model by setting AI_CHAT_LANE_MODEL to compare.
   */
  chatLaneClassifier: { slug: 'meta-llama/llama-3.3-70b-instruct', env: 'AI_CHAT_LANE_MODEL' },
  /** second try when Groq errors or is slow: fast, strong Hebrew */
  chatLaneFallback: { slug: 'google/gemini-3.1-flash-lite', env: 'AI_CHAT_LANE_FALLBACK_MODEL' },
  /** per-turn conversation summary + session titles (was also the router until 2026-12-19) */
  chatRouter: { slug: 'google/gemini-3.1-flash-lite', env: 'AI_CHAT_ROUTER_MODEL' },
  /** lesson AI fill + its clarification questions: long Hebrew JSON (google/gemini-2.5-flash left OpenRouter, checked 2026-12-29) */
  stepFill: { slug: 'google/gemini-3.1-flash-lite', env: 'STEP_AIFILL_MODEL' },
  /** the opening interview of the 14-day challenge (user-facing Hebrew) */
  challengeInterview: { slug: 'google/gemini-3.1-flash-lite', env: 'OPENROUTER_MODEL_FAST' },
  /** nightly analysis of the last 24h per user (JSON patch for ai_context) */
  dailyAnalysis: { slug: 'google/gemini-3.1-flash-lite', env: 'OPENROUTER_ANALYSIS_MODEL' },
  /** nightly merge of duplicate tasks */
  taskMerge: { slug: 'openai/gpt-5.4-mini', env: 'ALMOG_MERGE_MODEL' },
  /** short user-facing cards: dashboard brief, adaptive next step, trend insight, lesson feedback */
  cheapCard: { slug: 'openai/gpt-5-mini', env: null },
  /** background structured work (memory, summaries, notifications, onboarding) */
  backgroundStrong: { slug: 'openai/gpt-oss-120b', env: 'GROQ_STRONG_MODEL' },
  backgroundLight: { slug: 'openai/gpt-oss-20b', env: 'GROQ_BACKGROUND_MODEL' },
  /** memory reconcile on session close (was the retired openai/gpt-4o-mini) */
  memoryReconcile: { slug: 'openai/gpt-5-mini', env: 'MEMORY_RECONCILE_MODEL' },
  /** Gideon, the ops AI (lib/ceo/llm.ts): everyday turns / analysis, content and digests */
  gideonChat: { slug: 'openai/gpt-5.4-mini', env: 'CEO_CHAT_MODEL' },
  gideonStrong: { slug: 'openai/gpt-5.4-mini', env: 'CEO_STRONG_MODEL' },
  /** admin lesson blueprint (a person reviews the draft). `~…-latest` always points to the newest Sol version, so it never retires */
  critical: { slug: '~openai/gpt-sol-latest', env: 'AI_CRITICAL_MODEL' },
  replyQc: { slug: 'google/gemini-3.1-flash-lite', env: null },
  /** Hebrew alt text from an image (needs a model that reads images) */
  altText: { slug: 'google/gemini-3.1-flash-lite', env: 'AI_ALT_TEXT_MODEL' },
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
