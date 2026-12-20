import { registerCacheablePrefix } from '../prompt-cache';
/**
 * סטרימינג צ'אט עם כלי recall — Vercel AI SDK streamText + stopWhen מרובה-שלבים.
 * מחזיר UI message stream כדי שהלקוח יראה tool parts (recall_past_memory).
 */

import 'server-only';
import { createUIMessageStreamResponse, isStepCount, streamText, type LanguageModel, type ToolSet, type UIMessageChunk } from 'ai';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { PiiShield } from '../privacy/pii-shield';
import {
  looksLikeLeakedThinking,
  preferSanitizedWriterOutput,
  shouldHoldStreamForThinking,
} from '../sanitize-writer-output';
import { CHAT_WRITER_TIMEOUT_MS } from '../chat-pipeline/config';
import { buildRecallPastMemoryTools } from './recall-tool';
import { buildTaskLevelTools } from '../task-level-tool';
import { AGENT_CHAT_TOOL_PROMPT, buildAgentChatTools } from '../agent/chat-tools';
import { createAdminClient } from '../../supabase/admin';
import { MEMORY_RECALL_TOOL_PROMPT } from './prompt';
import { createRecallToolTelemetry } from './recall-telemetry';

const RECALL_TOOL_NAME = 'recall_past_memory';

export type MemoryRecallStreamFinishPayload = {
  text: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  finishReason?: string;
};

type TextChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export async function createMemoryRecallStreamResponse(params: {
  model: LanguageModel;
  staticSystemPrompt: string;
  dynamicSystemPrompt: string;
  recentMessages: TextChatMessage[];
  userId: string;
  supabase: SupabaseClient;
  temperature: number;
  maxOutputTokens: number;
  headers: HeadersInit;
  piiShield?: PiiShield | null;
  /** chat session id → OpenRouter sticky routing key (x-session-id) */
  sessionId?: string | null;
  providerOptions?: Record<string, Record<string, string>>;
  debugId?: string;
  /** client disconnect (route passes request.signal); combined with the writer timeout */
  abortSignal?: AbortSignal;
  onFinish: (payload: MemoryRecallStreamFinishPayload) => Promise<void> | void;
  onEmptyRetry?: (signal: AbortSignal) => Promise<string>;
  /** Almog as an agent: write tools (add task, reminders, goal) for this turn */
  agent?: boolean;
  /** recall_past_memory only when the recall feature decided this turn needs it */
  includeRecall?: boolean;
}): Promise<Response> {
  const ac = new AbortController();
  const abortRecall = () => ac.abort();
  if (params.abortSignal?.aborted) abortRecall();
  else params.abortSignal?.addEventListener('abort', abortRecall, { once: true });
  const timer = setTimeout(abortRecall, CHAT_WRITER_TIMEOUT_MS);
  const releaseAbort = () => {
    clearTimeout(timer);
    params.abortSignal?.removeEventListener('abort', abortRecall);
  };
  const signal = ac.signal;

  const includeRecall = params.includeRecall !== false;
  const agentOn = Boolean(params.agent);
  const staticPart = [
    params.staticSystemPrompt,
    ...(includeRecall ? [MEMORY_RECALL_TOOL_PROMPT] : []),
    'כלי adjust_task_level: כשהמשתמש אומר במפורש שמשימה בתוכנית קשה לו מדי ("קשה לי") או קלה מדי — הקל/הקשה ברמה אחת בלבד, ואז ספר לו בחום מה המשימה החדשה. אל תשתמש בו בלי בקשה ברורה.',
    ...(agentOn ? [AGENT_CHAT_TOOL_PROMPT] : []),
  ].join('\n\n');
  // byte-identical text; the transport splits it here so the static part is prompt-cached (see prompt-cache.ts)
  registerCacheablePrefix(`${staticPart}\n\n`);
  const systemContent = [
    staticPart,
    params.piiShield
      ? params.piiShield.tokenizeText(params.dynamicSystemPrompt)
      : params.dynamicSystemPrompt,
  ].join('\n\n');

  const tokenizedSystem = systemContent;
  const tokenizedMessages = params.piiShield
    ? params.piiShield.tokenizeMessages(params.recentMessages)
    : params.recentMessages;

  const telemetry = createRecallToolTelemetry();
  const tools = buildRecallPastMemoryTools({
    supabase: params.supabase,
    userId: params.userId,
    telemetry,
  });
  const admin = createAdminClient();
  const allTools: ToolSet = {
    ...(includeRecall ? tools : {}),
    ...buildTaskLevelTools({ admin, userId: params.userId }),
    ...(agentOn
      ? buildAgentChatTools({
          admin,
          userId: params.userId,
          sessionId: params.sessionId,
          detok: params.piiShield ? (t) => params.piiShield!.detokenizeText(t) : null,
        })
      : {}),
  };

  const result = streamText({
    model: params.model,
    system: tokenizedSystem,
    messages: tokenizedMessages,
    tools: allTools,
    toolChoice: 'auto',
    // agent turns may act (1 step) then recall/act once more before the final text
    stopWhen: isStepCount(agentOn ? 3 : 2),
    temperature: params.temperature,
    maxOutputTokens: params.maxOutputTokens,
    providerOptions: params.providerOptions,
    abortSignal: signal,
    // OpenRouter sticky routing per chat session (keeps the prompt cache warm across turns)
    ...(params.sessionId ? { headers: { 'x-session-id': String(params.sessionId).slice(0, 256) } } : {}),
    onStepFinish: (step) => {
      const recallCalls = (step.toolCalls ?? []).filter(
        (tc) => tc.toolName === RECALL_TOOL_NAME
      );
      if (!recallCalls.length) return;

      const executions = telemetry.peek();
      for (let i = 0; i < recallCalls.length; i += 1) {
        const tc = recallCalls[i]!;
        const matchedResult = step.toolResults?.find((tr) => tr.toolCallId === tc.toolCallId);
        const output = matchedResult?.output as
          | { found: boolean; memories?: unknown[] }
          | undefined;
        const resultCount = output?.found ? (output.memories?.length ?? 0) : 0;
        const exec = executions[i];

        console.info('[ai/chat]', {
          debug_id: params.debugId,
          stage: 'memory_recall_tool',
          stepType: step.finishReason ?? 'tool-step',
          toolName: RECALL_TOOL_NAME,
          arguments: tc.input ?? exec?.arguments,
          resultCount: exec?.resultCount ?? resultCount,
          searchMode: exec?.searchMode,
        });
      }
      telemetry.drain();
    },
  });

  return createUIMessageStreamResponse({
    headers: {
      ...Object.fromEntries(new Headers(params.headers).entries()),
      'x-ai-writer': 'memory-recall-tools',
    },
    stream: result
      .toUIMessageStream()
      .pipeThrough(
        createRecallUiChunkTransform({
          piiShield: params.piiShield,
          abortSignal: signal,
          onEmptyRetry: params.onEmptyRetry,
          usage: async () => {
            const usage = await result.usage;
            return usage
              ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalTokens: usage.totalTokens }
              : undefined;
          },
          onFinish: params.onFinish,
          onDone: releaseAbort,
        })
      ),
  });
}

type RecallUiChunk = UIMessageChunk;

/**
 * Sits between streamText's UI chunks and the client:
 *  - text deltas are detokenised (PII shield, split tokens handled by the stream detokenizer) and sanitised
 *    (leaked thinking / bracket meta held back) before they leave the server;
 *  - an empty/stub reply triggers onEmptyRetry once, and the retry text is streamed (not only saved);
 *  - onFinish runs exactly once: normal finish, stream error, or abort (client left / timeout) — with the
 *    text the client actually received.
 */
export function createRecallUiChunkTransform(p: {
  piiShield?: PiiShield | null;
  abortSignal?: AbortSignal;
  onEmptyRetry?: (signal: AbortSignal) => Promise<string>;
  usage?: () => Promise<MemoryRecallStreamFinishPayload['usage']>;
  onFinish: (payload: MemoryRecallStreamFinishPayload) => Promise<void> | void;
  onDone?: () => void;
}): TransformStream<RecallUiChunk, RecallUiChunk> {
  const detok = p.piiShield?.createStreamDetokenizer() ?? null;
  /** raw (detokenised) text across all text parts, and how much of its cleaned form was sent */
  let visibleRaw = '';
  let sentClean = '';
  let openTextId: string | null = null;
  let errored = false;
  let finished = false;
  const neverAbort = new AbortController().signal;

  const finishOnce = (text: string, finishReason: string, withUsage: boolean) => {
    if (finished) return;
    finished = true;
    p.onDone?.();
    void (async () => {
      const usage = withUsage && p.usage ? await Promise.race([p.usage().catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500))]) : undefined;
      await p.onFinish({ text, usage, finishReason });
    })().catch((err) => {
      console.warn('[ai/chat]', { stage: 'memory_recall_on_finish_failed', error: err instanceof Error ? err.message : String(err) });
    });
  };
  const onAbort = () => finishOnce(sentClean, 'aborted', false);
  if (p.abortSignal?.aborted) onAbort();
  else p.abortSignal?.addEventListener('abort', onAbort, { once: true });

  /** next delta for the client: cleaned(visibleRaw) minus what was already sent */
  const takeDelta = (): string => {
    if (shouldHoldStreamForThinking(visibleRaw)) return '';
    const cleaned = preferSanitizedWriterOutput(visibleRaw);
    if (!cleaned.startsWith(sentClean)) return ''; // sanitizer rewrote earlier text — never resend
    const delta = cleaned.slice(sentClean.length);
    sentClean = cleaned;
    return delta;
  };

  return new TransformStream<RecallUiChunk, RecallUiChunk>({
    async transform(chunk, controller) {
      if (chunk.type === 'text-start') {
        openTextId = chunk.id;
        controller.enqueue(chunk);
        return;
      }
      if (chunk.type === 'text-delta') {
        visibleRaw += detok ? detok.push(chunk.delta) : chunk.delta;
        const delta = takeDelta();
        if (delta) controller.enqueue({ ...chunk, delta });
        return;
      }
      if (chunk.type === 'text-end') {
        if (detok) visibleRaw += detok.flush();
        const delta = takeDelta();
        if (delta) controller.enqueue({ type: 'text-delta', id: chunk.id, delta });
        openTextId = null;
        controller.enqueue(chunk);
        return;
      }
      if (chunk.type === 'error') {
        errored = true;
        controller.enqueue(chunk);
        return;
      }
      if (chunk.type === 'abort') {
        finishOnce(sentClean, 'aborted', false);
        controller.enqueue(chunk);
        return;
      }
      if (chunk.type === 'finish') {
        let text = sentClean.trim();
        let finishReason = String(chunk.finishReason ?? 'stop');
        if ((!text || looksLikeLeakedThinking(text)) && p.onEmptyRetry && !p.abortSignal?.aborted) {
          const retry = preferSanitizedWriterOutput((await p.onEmptyRetry(p.abortSignal ?? neverAbort).catch(() => '')).trim());
          if (retry) {
            const id = `${openTextId ?? 'retry'}-retry`;
            controller.enqueue({ type: 'text-start', id });
            controller.enqueue({ type: 'text-delta', id, delta: retry });
            controller.enqueue({ type: 'text-end', id });
            text = retry;
            finishReason = 'stop';
          }
        }
        finishOnce(text, errored && !text ? 'error' : finishReason, true);
        controller.enqueue(chunk);
        return;
      }
      controller.enqueue(chunk);
    },
    flush() {
      // stream ended without a finish chunk (provider error) — save what the client saw
      finishOnce(sentClean.trim(), errored ? 'error' : 'stop', true);
    },
  });
}
