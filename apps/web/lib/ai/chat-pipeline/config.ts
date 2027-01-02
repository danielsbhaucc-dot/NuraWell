/**
 * Chat pipeline — shared env-derived settings (read once per instance).
 * Stage modules: gate → context (context-router.ts) → prompt (crisis-prompt.ts) → writer (writer-stream.ts) → persist (persist-turn.ts).
 * The route (app/api/v1/ai/chat/route.ts) wires them together and keeps runtime/maxDuration/preferredRegion.
 */

/** Characters of cleaned text held back before the first visible delta (avoids flashing stub replies). */
export const MIN_STREAM_PREFIX_CHARS = 4;

/**
 * Optional OpenRouter provider sort for the writer (same model, faster provider).
 * `AI_CHAT_PROVIDER_SORT=throughput|latency|price`; unset = OpenRouter default.
 */
export const CHAT_PROVIDER_SORT = (() => {
  const raw = process.env.AI_CHAT_PROVIDER_SORT?.trim().toLowerCase();
  return raw === 'throughput' || raw === 'latency' || raw === 'price' ? raw : null;
})();

/** Prompt-cache TTL for the static system block (Anthropic: 1h write ×2, read ×0.1). `AI_CHAT_PROMPT_CACHE_TTL`. */
export const CHAT_PROMPT_CACHE_TTL = process.env.AI_CHAT_PROMPT_CACHE_TTL?.trim() || '1h';

/** Optional provider pin for the context router / cheap writer, e.g. `AI_CHAT_ROUTER_PROVIDER_ONLY=Groq`. */
export const CHAT_ROUTER_PROVIDER_ONLY = (() => {
  const raw = process.env.AI_CHAT_ROUTER_PROVIDER_ONLY?.trim();
  if (!raw) return [] as string[];
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
})();

/**
 * Hard ceiling for one writer call (open + stream). maxDuration is 60s and context building takes a few
 * seconds, so the writer is aborted before the platform kills the function — that way the partial reply is
 * still saved. `AI_CHAT_WRITER_TIMEOUT_MS` (10s–58s, default 45s).
 */
export const CHAT_WRITER_TIMEOUT_MS = (() => {
  const n = Number(process.env.AI_CHAT_WRITER_TIMEOUT_MS?.trim());
  return Number.isFinite(n) && n >= 10_000 && n <= 58_000 ? Math.floor(n) : 45_000;
})();

/**
 * Writer attempts per model: 1 call + at most 1 retry (429/5xx or a rejected reasoning param).
 * After that the route uses one fallback model (safety net) with a single attempt.
 */
export const CHAT_WRITER_MAX_ATTEMPTS = 2;

export function normalizeLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Text of a `useChat` UI message (string content or text parts). */
export function uiMessageText(msg: unknown): string {
  if (!msg || typeof msg !== 'object') return '';
  if ('content' in msg && typeof (msg as { content: unknown }).content === 'string') {
    return (msg as { content: string }).content;
  }
  if ('parts' in msg && Array.isArray((msg as { parts: unknown }).parts)) {
    return ((msg as { parts: unknown[] }).parts ?? [])
      .map((p) => {
        if (!p || typeof p !== 'object') return '';
        const type = (p as { type?: unknown }).type;
        const text = (p as { text?: unknown }).text;
        if (type === 'text' && typeof text === 'string') return text;
        return '';
      })
      .join('');
  }
  return '';
}

export function uiMessageRole(msg: unknown): 'system' | 'user' | 'assistant' | null {
  if (!msg || typeof msg !== 'object') return null;
  const r = (msg as { role?: unknown }).role;
  return r === 'system' || r === 'user' || r === 'assistant' ? r : null;
}
