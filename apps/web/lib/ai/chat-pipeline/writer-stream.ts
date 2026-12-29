/**
 * Chat pipeline — writer stage. Streams the Almog reply from OpenRouter as text/plain chunks.
 *
 * Guarantees (each covered by tests/chat-writer-stream.test.ts):
 *  - onFinish runs exactly once per stream: on success, on a read error (with the text the user saw),
 *    and on client abort / writer timeout (finishReason 'aborted' / 'timeout').
 *  - the upstream fetch is tied to an AbortController: client disconnect (request.signal or stream
 *    cancel) and a hard timeout abort it, so a reply nobody reads is not generated to the end.
 *  - no empty-retry after an abort; controller.close() is never called on a cancelled stream.
 *  - at most CHAT_WRITER_MAX_ATTEMPTS calls per model (one retry), then the route's single fallback.
 */
import { meteredFetch } from '@/lib/ai/usage-meter';
import { openRouterChatFetch } from '@/lib/ai/openrouter-relay';
import { extractOpenRouterDeltaText } from '@/lib/ai/openrouter-delta-text';
import {
  looksLikeBracketOnlyReply,
  looksLikeLeakedThinking,
  preferSanitizedWriterOutput,
  shouldHoldStreamForThinking,
} from '@/lib/ai/sanitize-writer-output';
import type { PiiShield } from '@/lib/ai/privacy/pii-shield';
import { openAiLongCacheBreakpoint } from '@/lib/ai/prompt-cache';
import { looksLikeCompleteHebrewMessage } from '@/lib/ai/almog-message-complete';
import { chatWriterFallbackSlugs, isGpt5FamilySlug, resolveChatSafetyNetModel } from '@/lib/ai/chat-writer-fleet';
import { publicAppUrlForAiReferer } from '@/lib/public-app-url';
import {
  CHAT_PROMPT_CACHE_TTL,
  CHAT_PROVIDER_SORT,
  CHAT_ROUTER_PROVIDER_ONLY,
  CHAT_WRITER_MAX_ATTEMPTS,
  CHAT_WRITER_TIMEOUT_MS,
  MIN_STREAM_PREFIX_CHARS,
  normalizeLine,
} from './config';

export const CHAT_SAFETY_NET_MODEL = resolveChatSafetyNetModel();

export type StreamFinishPayload = {
  text: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    cacheReadInputTokens?: number;
    cacheCreationInputTokens?: number;
    costUsd?: number;
  };
  /** 'stop' | 'length' | provider value | 'error' (read failed) | 'aborted' (client left) | 'timeout' */
  finishReason?: string;
};

export type TextChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type OpenRouterReasoning =
  | { max_tokens: number; exclude: boolean }
  | { effort: 'none' | 'low' | 'medium' | 'high'; exclude?: boolean };

/** finishReason values that mean the reply was cut before the model finished. */
export const INTERRUPTED_FINISH_REASONS = new Set(['error', 'aborted', 'timeout']);

/** Thrown when the writer was aborted (client left / timeout) before a stream was opened — no fallback. */
export class WriterAbortedError extends Error {
  constructor(message = 'writer_aborted') {
    super(message);
    this.name = 'WriterAbortedError';
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Random seed per request: some Llama providers sample with a fixed default seed, so the same input
 * returned the exact same reply. The seed affects sampling only, not the prompt-cache key.
 */
export function randomSamplingSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000);
}

export function isStubModelReply(text: string): boolean {
  const t = normalizeLine(text);
  if (!t) return false;
  // catches stalls like "ווא" / "או"; a real reply is never that short without punctuation
  return t.length <= 4 && !/[.!?؟…]$/.test(t);
}

export function isClaudeSonnet5(slug: string): boolean {
  const s = slug.toLowerCase();
  return s.includes('claude-sonnet-5') || s.includes('claude-5-sonnet');
}

/** Sonnet 5.5 and later always think: OpenRouter lists reasoning as mandatory and rejects `effort: 'none'`. */
export function claudeMustThink(slug: string): boolean {
  return /claude-sonnet-(?:5[.-]\d(?!\d)|[6-9])/i.test(slug);
}

function readTokenDetail(raw: unknown, keys: string[]): number | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const row = raw as Record<string, unknown>;
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return undefined;
}

export function normalizeOpenRouterUsage(raw: unknown): StreamFinishPayload['usage'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const row = raw as Record<string, unknown>;
  const promptTokens = typeof row.prompt_tokens === 'number' ? row.prompt_tokens : undefined;
  const completionTokens =
    typeof row.completion_tokens === 'number' ? row.completion_tokens : undefined;
  const totalTokens = typeof row.total_tokens === 'number' ? row.total_tokens : undefined;
  const details = row.prompt_tokens_details ?? row.input_token_details;
  const costRaw = row.cost ?? row.total_cost;
  const costUsd = typeof costRaw === 'number' && Number.isFinite(costRaw) && costRaw > 0 ? costRaw : undefined;

  return {
    inputTokens: promptTokens,
    outputTokens: completionTokens,
    totalTokens,
    cacheReadInputTokens:
      readTokenDetail(details, ['cached_tokens', 'cache_read', 'cache_read_input_tokens']) ??
      readTokenDetail(row, ['cache_read_input_tokens', 'cached_tokens']),
    cacheCreationInputTokens:
      readTokenDetail(details, ['cache_creation', 'cache_creation_input_tokens']) ??
      readTokenDetail(row, ['cache_creation_input_tokens', 'cache_creation']),
    costUsd,
  };
}

export function openRouterMessagesWithCachedSystem(
  staticSystemPrompt: string,
  dynamicSystemPrompt: string,
  recentMessages: TextChatMessage[],
  supportsPromptCache: boolean,
  cacheTtlSupported = true
) {
  /** One system message: with two, GPT-5/Grok keep only one and lose Voice DNA or the personal context. */
  if (supportsPromptCache) {
    return [
      {
        role: 'system',
        content: [
          {
            type: 'text',
            text: staticSystemPrompt,
            cache_control: staticSystemPrompt && cacheTtlSupported
              ? { type: 'ephemeral', ttl: CHAT_PROMPT_CACHE_TTL }
              : { type: 'ephemeral' },
            // OpenAI drops cache_control.ttl; its own breakpoint carries the long TTL (see prompt-cache.ts)
            ...(!cacheTtlSupported ? openAiLongCacheBreakpoint() : {}),
          },
          { type: 'text', text: dynamicSystemPrompt },
        ],
      },
      ...recentMessages,
    ];
  }

  return [
    { role: 'system', content: `${staticSystemPrompt}\n\n${dynamicSystemPrompt}` },
    ...recentMessages,
  ];
}

function looksLikeCompleteReply(text: string): boolean {
  const t = text.replace(/⟦[^⟧]*⟧/g, '').trim();
  return looksLikeCompleteHebrewMessage(t) || /\p{Extended_Pictographic}️?$/u.test(t);
}

type WriterFetch = (body: string, headers: Record<string, string>, signal?: AbortSignal) => Promise<Response>;

/** `partial` is the raw (still tokenised) model text: the continuation request never carries real PII. */
async function continueTruncatedReply(
  requestBody: string,
  partial: string,
  apiKey: string,
  referer: string,
  fetchImpl: WriterFetch,
  signal: AbortSignal
): Promise<string> {
  const body = JSON.parse(requestBody) as Record<string, unknown> & { messages: unknown[] };
  const res = await fetchImpl(
    JSON.stringify({
      ...body,
      stream: false,
      stream_options: undefined,
      max_tokens: 800,
      messages: [...body.messages, { role: 'assistant', content: partial }, { role: 'user', content: 'המשך בדיוק מהנקודה שנעצרת, בלי לחזור על מה שנכתב. סיים את המחשבה בקצרה.' }],
    }),
    { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': referer, 'X-Title': 'NuraWell' },
    signal
  );
  if (!res.ok) return '';
  const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return (j.choices?.[0]?.message?.content ?? '').trim();
}

export type OpenRouterTextStreamOptions = {
  apiKey: string;
  referer: string;
  model: string;
  staticSystemPrompt: string;
  dynamicSystemPrompt: string;
  recentMessages: TextChatMessage[];
  maxOutputTokens: number;
  temperature: number;
  headers: HeadersInit;
  onFinish: (payload: StreamFinishPayload) => Promise<void> | void;
  /** One fallback generation when the stream ended empty/stub. Receives the writer's abort signal. */
  onEmptyRetry?: (signal: AbortSignal) => Promise<string>;
  piiShield?: PiiShield | null;
  reasoning: OpenRouterReasoning | null;
  supportsPromptCache: boolean;
  providerOnly?: readonly string[];
  /** Stable per-conversation id → x-grok-conv-id (sticky xAI server = prefix cache hits). */
  cacheConvId?: string | null;
  /** Client disconnect (route passes request.signal). */
  signal?: AbortSignal;
  timeoutMs?: number;
  maxAttempts?: number;
  /** Test seam; defaults to the metered OpenRouter fetch. */
  fetchImpl?: WriterFetch;
};

export async function createOpenRouterTextStreamResponse({
  apiKey,
  referer,
  model,
  staticSystemPrompt,
  dynamicSystemPrompt,
  recentMessages,
  maxOutputTokens,
  temperature,
  headers,
  onFinish,
  onEmptyRetry,
  piiShield,
  reasoning,
  supportsPromptCache,
  providerOnly,
  cacheConvId,
  signal,
  timeoutMs = CHAT_WRITER_TIMEOUT_MS,
  maxAttempts = CHAT_WRITER_MAX_ATTEMPTS,
  fetchImpl = openRouterChatFetch,
}: OpenRouterTextStreamOptions): Promise<Response> {
  const perfT0 = Date.now();
  let perfGenId: string | null = null;

  /** Abort wiring: client disconnect + hard timeout → one controller for fetch, retry and continuation. */
  const ac = new AbortController();
  let abortKind: 'aborted' | 'timeout' | null = null;
  const abortWriter = (kind: 'aborted' | 'timeout') => {
    if (ac.signal.aborted) return;
    abortKind = kind;
    ac.abort(new Error(kind === 'timeout' ? 'writer_timeout' : 'client_aborted'));
  };
  const onExternalAbort = () => abortWriter('aborted');
  if (signal?.aborted) onExternalAbort();
  else signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => abortWriter('timeout'), timeoutMs);
  const releaseAbortWiring = () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  };

  const tokenizedStatic = staticSystemPrompt;
  const tokenizedDynamic = piiShield ? piiShield.tokenizeText(dynamicSystemPrompt) : dynamicSystemPrompt;
  const tokenizedMessages = piiShield
    ? piiShield.tokenizeMessages(recentMessages)
    : recentMessages;

  const claude5 = isClaudeSonnet5(model);
  /** Haiku 5.5 etc. think by default too; thinking ate ~75% of a 700 budget in the blind test → cut mid-sentence. */
  const claudeLike = /anthropic\/claude/i.test(model);
  const alwaysThinks = claudeMustThink(model);
  const gpt5 = isGpt5FamilySlug(model);
  const llamaLike = /llama/i.test(model);
  /** GPT / Claude think by default; without effort:none all tokens go to thinking and content is empty. */
  /** Grok can't disable thinking; effort low cuts its first token from ~8s to ~3s with the same voice. */
  const grokLike = /x-ai\/grok/i.test(model);
  const effectiveReasoning: OpenRouterReasoning | null =
    gpt5 || (claudeLike && !alwaysThinks) ? { effort: 'none' } : grokLike || alwaysThinks ? ({ effort: 'low' } as OpenRouterReasoning) : reasoning;
  const reasoningBudget =
    effectiveReasoning && 'max_tokens' in effectiveReasoning ? effectiveReasoning.max_tokens : 0;
  /** Grok and Sonnet 5.5+ can't turn thinking off and reasoning tokens count against max_tokens → headroom. */
  const effectiveMaxTokens = claudeLike
    ? Math.max(maxOutputTokens, 2500) + (alwaysThinks ? 2048 : 0)
    : grokLike
      ? maxOutputTokens + 2048
      : reasoningBudget
      ? maxOutputTokens + reasoningBudget
      : maxOutputTokens;

  const sampling = gpt5
    ? { temperature: 1 }
    : claude5
      ? {}
      : {
          temperature,
          top_p: 0.95,
          ...(llamaLike ? { seed: randomSamplingSeed() } : {}),
        };

  const lockWriterLane = /(?:x-ai\/grok|anthropic\/claude-sonnet-5)/i.test(model);
  const fallbackModels = lockWriterLane ? [] : chatWriterFallbackSlugs(model);
  const buildBody = (includeReasoning: boolean, lockProvider: boolean) =>
    JSON.stringify({
      model,
      ...(fallbackModels.length ? { models: fallbackModels } : {}),
      ...sampling,
      max_tokens: effectiveMaxTokens,
      ...(includeReasoning && effectiveReasoning ? { reasoning: effectiveReasoning } : {}),
      ...(CHAT_PROVIDER_SORT || (lockProvider && providerOnly?.length)
        ? {
            provider: {
              ...(CHAT_PROVIDER_SORT ? { sort: CHAT_PROVIDER_SORT } : {}),
              ...(lockProvider && providerOnly?.length ? { only: [...providerOnly] } : {}),
            },
          }
        : {}),
      // explicit sticky key: the dynamic tail changes every turn, so OpenRouter's default
      // (hash of first system + first user message) would not keep a session on one warm cache
      ...(cacheConvId ? { session_id: String(cacheConvId).slice(0, 256) } : {}),
      stream: true,
      stream_options: { include_usage: true },
      usage: { include: true },
      messages: openRouterMessagesWithCachedSystem(
        tokenizedStatic,
        tokenizedDynamic,
        tokenizedMessages,
        supportsPromptCache,
        model.startsWith('anthropic/')
      ),
    });

  let requestBody = buildBody(true, Boolean(providerOnly?.length));
  if (piiShield) {
    piiShield.assertNoRawPii(`${tokenizedDynamic}\n${JSON.stringify(tokenizedMessages)}`);
  }

  const perfPrepMs = Date.now() - perfT0;
  let upstream: Response | null = null;
  let lastErrorText = '';
  const attempts = Math.max(1, Math.floor(maxAttempts));
  try {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const perfFetchAt = Date.now();
      upstream = await fetchImpl(
        requestBody,
        {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': referer,
          'X-Title': 'NuraWell',
          'X-OpenRouter-Cache': 'false',
          ...(grokLike && cacheConvId ? { 'x-grok-conv-id': `nw-${cacheConvId}` } : {}),
        },
        ac.signal
      );
      console.info('[ai/chat]', { stage: 'writer_upstream_open', model, attempt, status: upstream.status, prep_ms: perfPrepMs, fetch_ms: Date.now() - perfFetchAt, body_chars: requestBody.length });
      if (upstream.ok) break;

      lastErrorText = await upstream.text().catch(() => '');
      const invalidReasoning =
        Boolean(effectiveReasoning) && (upstream.status === 400 || upstream.status === 422);
      if (invalidReasoning && attempt === 1 && attempt < attempts && !(gpt5 || claude5)) {
        requestBody = buildBody(false, Boolean(providerOnly?.length));
        continue;
      }
      const retriable = upstream.status === 429 || upstream.status >= 500;
      if (!retriable || attempt === attempts) break;
      await sleep(300 * attempt);
      if (ac.signal.aborted) break;
    }
  } catch (fetchErr) {
    releaseAbortWiring();
    if (ac.signal.aborted) throw new WriterAbortedError(abortKind ?? 'aborted');
    throw fetchErr;
  }

  if (ac.signal.aborted) {
    releaseAbortWiring();
    void upstream?.body?.cancel().catch(() => {});
    throw new WriterAbortedError(abortKind ?? 'aborted');
  }
  if (!upstream?.ok) {
    releaseAbortWiring();
    throw new Error(
      `OpenRouter chat failed (${upstream?.status ?? 'no_response'}): ${lastErrorText.slice(0, 500) || upstream?.statusText || 'unknown'}`
    );
  }
  if (!upstream.body) {
    releaseAbortWiring();
    throw new Error('OpenRouter chat failed: empty response body');
  }
  const upstreamBody = upstream.body;

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let accumulated = '';
  let visibleTextBuffer = '';
  let emittedVisibleLength = 0;
  /** cleaned text the client has actually received (what we save when the stream is cut) */
  let emittedText = '';
  let streamStarted = false;
  let finishReason = 'stop';
  let usage: StreamFinishPayload['usage'];
  const streamDetokenizer = piiShield?.createStreamDetokenizer();

  /** client cancelled the response body → never enqueue/close again */
  let cancelled = false;
  let finished = false;
  const finishOnce = (payload: StreamFinishPayload) => {
    if (finished) return;
    finished = true;
    releaseAbortWiring();
    void Promise.resolve()
      .then(() => onFinish(payload))
      .catch((finishErr) => {
        console.warn('[ai/chat]', {
          stage: 'on_finish_background_failed',
          error: finishErr instanceof Error ? finishErr.message : String(finishErr),
        });
      });
  };

  const safeEnqueue = (controller: ReadableStreamDefaultController<Uint8Array>, text: string) => {
    if (cancelled || !text) return;
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      cancelled = true;
    }
  };
  const safeClose = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (cancelled) return;
    try {
      controller.close();
    } catch {
      /* already closed / cancelled */
    }
  };

  const emitSanitizedVisibleDelta = (
    controller: ReadableStreamDefaultController<Uint8Array>
  ) => {
    if (shouldHoldStreamForThinking(visibleTextBuffer)) return;

    const cleaned = preferSanitizedWriterOutput(visibleTextBuffer);
    if (!cleaned) return;

    if (!streamStarted && normalizeLine(cleaned).length < MIN_STREAM_PREFIX_CHARS) return;

    const delta = cleaned.slice(emittedVisibleLength);
    if (!delta) return;

    streamStarted = true;
    emittedVisibleLength = cleaned.length;
    emittedText = cleaned;
    safeEnqueue(controller, delta);
  };

  const enqueueModelText = (
    content: string,
    controller: ReadableStreamDefaultController<Uint8Array>
  ) => {
    if (!content) return;
    const clientText = streamDetokenizer ? streamDetokenizer.push(content) : content;
    if (!clientText) return;

    visibleTextBuffer += clientText;
    emitSanitizedVisibleDelta(controller);
  };

  const processDataLine = (
    data: string,
    controller: ReadableStreamDefaultController<Uint8Array>
  ) => {
    if (!data || data === '[DONE]') return;
    try {
      const parsed = JSON.parse(data) as {
        choices?: Array<{
          delta?: {
            content?: string | Array<{ type?: string; text?: string }>;
            text?: string;
          };
          message?: { content?: string };
          finish_reason?: string | null;
        }>;
        usage?: unknown;
      };
      if (!perfGenId && typeof (parsed as { id?: unknown }).id === 'string') {
        perfGenId = (parsed as { id: string }).id;
        console.info('[ai/chat]', { stage: 'writer_gen', gen: perfGenId, since_prep_ms: Date.now() - perfT0 });
      }
      const choice = parsed.choices?.[0];
      const content = extractOpenRouterDeltaText(choice);
      if (content.length > 0) {
        accumulated += content;
        enqueueModelText(content, controller);
      }
      if (typeof choice?.finish_reason === 'string') {
        finishReason = choice.finish_reason;
      }
      if (parsed.usage) {
        usage = normalizeOpenRouterUsage(parsed.usage);
      }
    } catch {
      /* malformed SSE line — keep going rather than drop the whole stream */
    }
  };

  const runEmptyRetry = async (): Promise<string> => {
    if (!onEmptyRetry || ac.signal.aborted) return '';
    let retryText = (await onEmptyRetry(ac.signal).catch(() => '')).trim();
    if (ac.signal.aborted) return '';
    if (retryText && piiShield) retryText = piiShield.detokenizeText(retryText);
    return preferSanitizedWriterOutput(retryText);
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstreamBody.getReader();
      try {
        let perfFirstChunkLogged = false;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!perfFirstChunkLogged && accumulated) {
            perfFirstChunkLogged = true;
            console.info('[ai/chat]', { stage: 'writer_first_content', model, since_prep_ms: Date.now() - perfT0 });
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            processDataLine(line.slice(5).trim(), controller);
          }
        }
        // a cancel can end the read loop with done=true (no throw) — treat it as the abort it is
        if (ac.signal.aborted) throw new WriterAbortedError(abortKind ?? 'aborted');

        buffer += decoder.decode();
        for (const line of buffer.split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue;
          processDataLine(line.slice(5).trim(), controller);
        }

        // detokenise BEFORE sanitising: the shield may use [[USER_FIRST_NAME]], which the sanitiser strips as
        // bracket meta — the saved reply lost the name the client had seen
        accumulated = preferSanitizedWriterOutput(piiShield ? piiShield.detokenizeText(accumulated) : accumulated);
        const accumulatedTrimmed = accumulated.trim();
        if (
          !accumulatedTrimmed ||
          isStubModelReply(accumulatedTrimmed) ||
          looksLikeBracketOnlyReply(accumulatedTrimmed) ||
          looksLikeLeakedThinking(accumulatedTrimmed)
        ) {
          const retryText = await runEmptyRetry();
          if (retryText) {
            accumulated = retryText;
            finishReason = 'stop';
            visibleTextBuffer = retryText;
            emittedVisibleLength = 0;
            streamStarted = false;
            emitSanitizedVisibleDelta(controller);
          }
        }

        /** Haiku once stopped mid-sentence in the blind test → one non-streamed continuation, streamed on. */
        if (/claude-haiku/i.test(model) && accumulated.trim() && !ac.signal.aborted && (finishReason !== 'stop' || !looksLikeCompleteReply(accumulated))) {
          const partialForModel = piiShield ? piiShield.tokenizeText(accumulated) : accumulated;
          const piece = await continueTruncatedReply(requestBody, partialForModel, apiKey, referer, fetchImpl, ac.signal).catch(() => '');
          console.info('[ai/chat]', { stage: 'writer_truncation_guard', model, finish: finishReason, added_chars: piece.length });
          if (piece) {
            const glued = /\s$/.test(accumulated) ? piece : ` ${piece}`;
            accumulated += glued;
            enqueueModelText(glued, controller);
          }
        }

        if (streamDetokenizer) {
          const tail = streamDetokenizer.flush();
          if (tail) {
            visibleTextBuffer += tail;
            emitSanitizedVisibleDelta(controller);
          }
        }

        if (!streamStarted) {
          emitSanitizedVisibleDelta(controller);
        }

        const finalText = piiShield ? piiShield.detokenizeText(accumulated) : accumulated;

        /** close right away — persistence continues in the background (the route keeps the function alive via after()). */
        finishOnce({ text: finalText, usage, finishReason });
        safeClose(controller);
      } catch (err) {
        const aborted = ac.signal.aborted;
        console.warn('[ai/chat]', {
          stage: aborted ? `openrouter_stream_${abortKind ?? 'aborted'}` : 'openrouter_stream_read_failed',
          error: err instanceof Error ? err.message : String(err),
        });
        let savedText = emittedText;
        if (!aborted && !streamStarted) {
          const retryText = await runEmptyRetry();
          if (retryText) {
            savedText = retryText;
            safeEnqueue(controller, retryText);
          }
        }
        /** save + meter what the user actually saw (partial text, or the retry), exactly once */
        finishOnce({
          text: savedText,
          usage,
          finishReason: aborted ? (abortKind ?? 'aborted') : savedText && savedText !== emittedText ? 'stop' : 'error',
        });
        safeClose(controller);
      } finally {
        try {
          reader.releaseLock();
        } catch {
          /* pending read after cancel */
        }
      }
    },
    cancel() {
      cancelled = true;
      abortWriter('aborted');
    },
  });

  // network path of the writer call (edge relay vs direct) → chat_perf_timings.llm_path
  const outHeaders = new Headers(headers);
  if (upstream.headers.get('x-nw-relayed') === '1') outHeaders.set('x-nw-relayed', '1');
  return new Response(stream, {
    status: 200,
    headers: outHeaders,
  });
}

/** Non-streamed cheap writer (trivial turns). Same PII handling as the main path. */
export async function createOpenRouterCheapTextResponse({
  apiKey,
  staticSystemPrompt,
  dynamicSystemPrompt,
  recentMessages,
  maxOutputTokens,
  temperature,
  headers,
  onFinish,
  piiShield,
  model,
  restrictProvider = true,
  signal,
}: {
  apiKey: string;
  staticSystemPrompt: string;
  dynamicSystemPrompt: string;
  recentMessages: TextChatMessage[];
  maxOutputTokens: number;
  temperature: number;
  headers: HeadersInit;
  onFinish: (payload: StreamFinishPayload) => Promise<void> | void;
  piiShield?: PiiShield | null;
  model?: string;
  restrictProvider?: boolean;
  signal?: AbortSignal;
}): Promise<Response> {
  /**
   * The shared prompt already carries PII placeholders when the shield is on, so input is tokenised
   * and output detokenised exactly like the main path (otherwise the user would see the placeholder).
   */
  const tokenizedDynamic = piiShield ? piiShield.tokenizeText(dynamicSystemPrompt) : dynamicSystemPrompt;
  const tokenizedSystem = `${staticSystemPrompt}\n\n${tokenizedDynamic}`;
  const tokenizedMessages = piiShield ? piiShield.tokenizeMessages(recentMessages) : recentMessages;

  const postCheap = (groqOnly: boolean) =>
    meteredFetch(fetch, { feature: 'chat_cheap' })('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': publicAppUrlForAiReferer(),
        'X-Title': 'NuraWell',
        'X-OpenRouter-Cache': 'false',
      },
      body: JSON.stringify({
        model: model ?? CHAT_SAFETY_NET_MODEL,
        temperature,
        top_p: 0.95,
        seed: randomSamplingSeed(),
        max_tokens: Math.min(maxOutputTokens, 4000),
        ...(groqOnly && CHAT_ROUTER_PROVIDER_ONLY.length
          ? { provider: { only: [...CHAT_ROUTER_PROVIDER_ONLY] } }
          : {}),
        messages: [
          { role: 'system', content: tokenizedSystem },
          ...tokenizedMessages,
        ],
      }),
    });

  let response = await postCheap(restrictProvider);
  if (!response.ok && restrictProvider) {
    response = await postCheap(false);
  }
  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(
      `OpenRouter cheap writer failed (${response.status}): ${errorText.slice(0, 500) || response.statusText}`
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
    usage?: unknown;
  };
  const rawText = data.choices?.[0]?.message?.content?.trim() ?? '';
  const text = preferSanitizedWriterOutput(piiShield ? piiShield.detokenizeText(rawText) : rawText);
  const safeText = text && !isStubModelReply(text) ? text : '';
  if (!safeText) {
    throw new Error('OpenRouter cheap writer empty');
  }
  void Promise.resolve()
    .then(() =>
      onFinish({
        text: safeText,
        usage: normalizeOpenRouterUsage(data.usage),
        finishReason: data.choices?.[0]?.finish_reason ?? 'stop',
      })
    )
    .catch((finishErr) => {
      console.warn('[ai/chat]', {
        stage: 'cheap_on_finish_background_failed',
        error: finishErr instanceof Error ? finishErr.message : String(finishErr),
      });
    });
  return new Response(safeText, {
    status: 200,
    headers,
  });
}
