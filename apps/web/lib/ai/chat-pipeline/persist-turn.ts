/**
 * Chat pipeline — persistence stage.
 *
 * createTurnFinisher: the route registers `after(finisher.settled)` BEFORE it returns the streaming
 * Response, so the function stays alive until the assistant turn is stored — including when the client
 * aborts or the writer fails mid-stream. `finish` runs the handler at most once, whoever calls it first.
 *
 * persistAssistantTurn: stores the reply (one row per bubble, in order) and bumps the session.
 * Interrupted turns (error/abort/timeout) store exactly the text the user saw, or nothing if they saw nothing.
 * Dependencies are injected so the stage is unit-testable without Supabase.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiInteractionInsert } from '../insert-ai-interaction';
import { INTERRUPTED_FINISH_REASONS } from './writer-stream';

export type TurnFinisher<P> = {
  /** Run the handler once; later calls are ignored. Never throws. */
  finish: (payload: P) => Promise<void>;
  /** The writer never started (e.g. every model failed before streaming) — release the keep-alive. */
  abandon: () => void;
  /** Resolves when the handler finished, was abandoned, or the safety timeout passed. */
  settled: Promise<void>;
  readonly called: boolean;
};

export function createTurnFinisher<P>(
  handler: (payload: P) => Promise<void> | void,
  opts: { timeoutMs?: number; onError?: (err: unknown) => void } = {}
): TurnFinisher<P> {
  let called = false;
  let resolveSettled!: () => void;
  const settled = new Promise<void>((resolve) => {
    resolveSettled = resolve;
  });
  const timer = setTimeout(() => resolveSettled(), opts.timeoutMs ?? 120_000);
  (timer as { unref?: () => void }).unref?.();
  const done = () => {
    clearTimeout(timer);
    resolveSettled();
  };
  return {
    async finish(payload: P) {
      if (called) return;
      called = true;
      try {
        await handler(payload);
      } catch (err) {
        opts.onError?.(err);
      } finally {
        done();
      }
    },
    abandon() {
      if (called) return;
      called = true;
      done();
    },
    settled,
    get called() {
      return called;
    },
  };
}

export type AssistantBubble = { text: string; quoteN: number | null };

export type PersistTurnDeps = {
  insert: (supabase: SupabaseClient, payload: AiInteractionInsert) => Promise<void>;
  bump: (supabase: SupabaseClient, p: { sessionId: string; userId: string; preview: string }) => Promise<void>;
  resolveQuote: (supabase: SupabaseClient, p: { userId: string; sessionId: string; n: number }) => Promise<string | null>;
};

export function isInterruptedFinish(finishReason: string | undefined | null): boolean {
  return INTERRUPTED_FINISH_REASONS.has(String(finishReason ?? ''));
}

/** Rows to store for this turn; an interrupted turn with no visible text stores nothing. */
export function assistantRowsToPersist(
  bubbles: AssistantBubble[],
  finishReason: string | undefined | null
): AssistantBubble[] {
  const nonEmpty = bubbles.filter((b) => b.text.trim());
  if (isInterruptedFinish(finishReason)) return nonEmpty;
  return nonEmpty.length ? nonEmpty : bubbles.slice(0, 1);
}

export async function persistAssistantTurn(
  supabase: SupabaseClient,
  deps: PersistTurnDeps,
  p: {
    userId: string;
    sessionId: string;
    bubbles: AssistantBubble[];
    assistantText: string;
    modelName: string;
    totalTokens?: number;
    finishReason: string;
    writer: string;
    /** metadata for the last row (flags of this turn) */
    lastMeta: Record<string, unknown>;
    onError?: (stage: string, err: unknown) => void;
  }
): Promise<{ rows: number }> {
  const rows = assistantRowsToPersist(p.bubbles, p.finishReason);
  const interrupted = isInterruptedFinish(p.finishReason);
  let stored = 0;
  try {
    // one stored row per bubble, in order (sequential inserts keep created_at ordering)
    for (let bi = 0; bi < rows.length; bi += 1) {
      const bubble = rows[bi]!;
      const replyToMessageId =
        bubble.quoteN != null
          ? await deps.resolveQuote(supabase, { userId: p.userId, sessionId: p.sessionId, n: bubble.quoteN }).catch(() => null)
          : null;
      const last = bi === rows.length - 1;
      await deps.insert(supabase, {
        user_id: p.userId,
        session_id: p.sessionId,
        role: 'assistant',
        content: bubble.text,
        ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
        model_name: p.modelName,
        ...(last ? { tokens_used: p.totalTokens } : {}),
        metadata: !last
          ? { edge: true, streamed: true, bubble_index: bi, bubble_count: rows.length, writer: p.writer }
          : {
              ...(rows.length > 1 ? { bubble_index: bi, bubble_count: rows.length } : {}),
              ...p.lastMeta,
              ...(interrupted ? { interrupted: p.finishReason } : {}),
            },
      } as AiInteractionInsert);
      stored += 1;
    }
  } catch (err) {
    p.onError?.('persist_assistant', err);
  }

  if (rows.length > 0) {
    try {
      await deps.bump(supabase, { sessionId: p.sessionId, userId: p.userId, preview: p.assistantText });
    } catch {
      /* non-blocking */
    }
  }
  return { rows: stored };
}
