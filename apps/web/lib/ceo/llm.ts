import type OpenAI from 'openai';
import { AI_MODELS, deepseek, groq, openrouter } from '@/lib/module-api/agent/lib-ai-client';
import { modelSlug } from '@/lib/module-api/agent/lib-ai-models';

/**
 * LLM routing for the CEO agent.
 *  - sensitive (default): anything that may contain user data / chats / health → OpenRouter only (gpt-oss-120b, Groq provider).
 *  - technical: aggregated, anonymous numbers or code/log text → DeepSeek direct when DEEPSEEK_API_KEY is set,
 *    with automatic fallback to OpenRouter on 402/insufficient balance/any error (same request, no work lost).
 * The guard below re-checks the payload; if it looks personal it is silently downgraded to "sensitive".
 */
export type Sensitivity = 'technical' | 'sensitive';
type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;

/** All conversational turns: gpt-5.4-mini (smart, cheap, reliable tool calls). gpt-oss stays for memory summaries only. */
export const CEO_CHAT_MODEL = modelSlug('gideonChat');
/** Complex reasoning/analysis/planning turns. Best cost/quality on OpenRouter for Hebrew + tool use. */
export const CEO_STRONG_MODEL = modelSlug('gideonStrong');
export const CEO_CONTENT_MODEL = process.env.CEO_CONTENT_MODEL?.trim() || CEO_STRONG_MODEL;
const DEEPSEEK_MODEL = process.env.CEO_DEEPSEEK_MODEL?.trim() || 'deepseek-chat';
const EXHAUSTED_TTL_MS = 6 * 3600_000;
/** Default ceiling for one complete() call: every attempt and the DeepSeek fallback together. */
export const CALL_TIMEOUT_MS = 45_000;

const PERSONAL = [
  /[\w.+-]+@[\w-]+\.[\w.]+/, // email
  /(?:\+?972|0)5\d[-\s]?\d{3}[-\s]?\d{4}/, // IL phone
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i, // user/row ids
  /"(?:full_name|gender|content|body|main_goal|main_obstacle|health_conditions|weight|current_weight_kg|birth_date|phone)"\s*:/i,
];

/** Data-classification guard: true only if the text is safe to leave our trusted providers. */
export function isTechnicalSafe(text: string): boolean {
  return !PERSONAL.some((re) => re.test(text));
}

let deepseekExhaustedUntil = 0;
export function _resetDeepseekState() {
  deepseekExhaustedUntil = 0;
}

function isQuotaError(e: unknown): boolean {
  const err = e as { status?: number; message?: string; code?: string };
  return err?.status === 402 || /insufficient|balance|quota/i.test(`${err?.code ?? ''} ${err?.message ?? ''}`);
}

export type CompleteOpts = {
  messages: Msg[];
  sensitivity?: Sensitivity;
  model?: string;
  tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
  clients?: { deepseek?: OpenAI; openrouter?: OpenAI; groq?: OpenAI };
  /** Ceiling for this call, all attempts included (default CALL_TIMEOUT_MS). */
  timeoutMs?: number;
};

export type Completion = { message: OpenAI.Chat.Completions.ChatCompletionMessage; provider: string; usage?: OpenAI.CompletionUsage; finish_reason?: string | null };

function firstChoice(r: OpenAI.Chat.Completions.ChatCompletion): Pick<Completion, 'message' | 'finish_reason'> {
  const c = r.choices?.[0];
  if (!c?.message) throw new Error('model returned no message');
  return { message: c.message, finish_reason: c.finish_reason };
}

export async function complete(o: CompleteOpts): Promise<Completion> {
  const total = o.timeoutMs ?? CALL_TIMEOUT_MS;
  const deadline = Date.now() + total;
  const ds = o.clients?.deepseek ?? deepseek;
  const gq = o.clients?.groq ?? groq;
  const or = o.clients?.openrouter ?? openrouter;
  const technical =
    o.sensitivity === 'technical' &&
    !!process.env.DEEPSEEK_API_KEY?.trim() &&
    Date.now() >= deepseekExhaustedUntil &&
    isTechnicalSafe(o.messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? ''))).join('\n'));

  if (technical) {
    try {
      const r = await ds.chat.completions.create({ model: DEEPSEEK_MODEL, messages: o.messages, ...(o.tools ? { tools: o.tools } : {}) }, { timeout: Math.min(30_000, Math.ceil(total / 2)), maxRetries: 0 });
      return { ...firstChoice(r), provider: 'deepseek', usage: r.usage };
    } catch (e) {
      // credits out → stop trying for a few hours (one cheap re-probe after TTL); other errors → just fall back this time
      if (isQuotaError(e)) deepseekExhaustedUntil = Date.now() + EXHAUSTED_TTL_MS;
    }
  }
  const model = o.model ?? CEO_CHAT_MODEL;
  const client = model.startsWith('openai/gpt-oss') ? gq : or;
  // the signal also covers the SDK's retry, so a slow provider can't double the wait
  const left = Math.max(1, deadline - Date.now());
  const r = await client.chat.completions.create({ model, messages: o.messages, ...(o.tools ? { tools: o.tools } : {}) }, { timeout: left, maxRetries: 1, signal: AbortSignal.timeout(left) });
  return { ...firstChoice(r), provider: client === gq ? 'openrouter-groq' : 'openrouter', usage: r.usage };
}
