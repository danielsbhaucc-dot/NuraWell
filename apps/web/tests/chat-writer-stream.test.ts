import { describe, expect, it, vi } from 'vitest';
import type { UIMessageChunk } from 'ai';
import {
  createOpenRouterTextStreamResponse,
  WriterAbortedError,
  type StreamFinishPayload,
} from '@/lib/ai/chat-pipeline/writer-stream';
import {
  assistantRowsToPersist,
  createTurnFinisher,
  persistAssistantTurn,
  type PersistTurnDeps,
} from '@/lib/ai/chat-pipeline/persist-turn';
import { CRISIS_SAFETY_SYSTEM_PROMPT, buildCrisisTurnPrompt } from '@/lib/ai/chat-pipeline/crisis-prompt';
import { createRecallUiChunkTransform } from '@/lib/ai/memory-recall/stream-with-tools';
import { createPiiShield } from '@/lib/ai/privacy/pii-shield';

const enc = new TextEncoder();
const sse = (content: string) => `data: ${JSON.stringify({ id: 'gen-1', choices: [{ delta: { content } }] })}\n\n`;
const sseFinish = (reason = 'stop') => `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: reason }] })}\n\ndata: [DONE]\n\n`;

/** Fake OpenRouter: streams `parts`, then either ends, errors, or hangs until the fetch signal aborts. */
function fakeFetch(parts: string[], end: 'close' | 'hang' | 'error' = 'close') {
  const calls: Array<{ body: string; signal?: AbortSignal }> = [];
  const impl = vi.fn(async (body: string, _h: Record<string, string>, signal?: AbortSignal) => {
    calls.push({ body, signal });
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const p of parts) controller.enqueue(enc.encode(p));
        if (end === 'close') controller.close();
        if (end === 'error') setTimeout(() => controller.error(new Error('socket hang up')), 5);
        if (end === 'hang') {
          signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')), { once: true });
        }
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  return { impl, calls };
}

function baseOpts(fetchImpl: ReturnType<typeof fakeFetch>['impl'], onFinish: (p: StreamFinishPayload) => void) {
  return {
    apiKey: 'test-key',
    referer: 'http://localhost',
    model: 'openai/gpt-5.6-terra',
    staticSystemPrompt: 'static',
    dynamicSystemPrompt: 'dynamic',
    recentMessages: [{ role: 'user' as const, content: 'היי' }],
    maxOutputTokens: 400,
    temperature: 0.9,
    headers: {},
    reasoning: null,
    supportsPromptCache: false,
    fetchImpl,
    onFinish,
  };
}

async function readAll(res: Response): Promise<string> {
  return await res.text();
}

const flush = () => new Promise((r) => setTimeout(r, 20));

describe('chat writer stream (lib/ai/chat-pipeline/writer-stream.ts)', () => {
  it('normal stream → text streamed and onFinish exactly once with the full text', async () => {
    const { impl } = fakeFetch([sse('שלום, '), sse('מה שלומך היום?'), sseFinish()]);
    const onFinish = vi.fn();
    const res = await createOpenRouterTextStreamResponse(baseOpts(impl, onFinish));
    expect(await readAll(res)).toBe('שלום, מה שלומך היום?');
    await flush();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ text: 'שלום, מה שלומך היום?', finishReason: 'stop' });
  });

  it.each([
    ['openai/gpt-6.1-terra', 'none', 400],
    ['openai/gpt-6-luna', 'none', 400],
    ['x-ai/grok-4.7', 'low', 2448],
    ['anthropic/claude-sonnet-5', 'none', 2500],
    ['anthropic/claude-haiku-5.5', 'none', 2500],
    // thinking is mandatory here: 'none' would be rejected, and thinking needs its own room
    ['anthropic/claude-sonnet-5.5', 'low', 4548],
    ['anthropic/claude-sonnet-5.6', 'low', 4548],
  ])('%s is asked for reasoning effort %s with %i tokens', async (model, effort, maxTokens) => {
    const { impl, calls } = fakeFetch([sse('שלום, מה שלומך היום?'), sseFinish()]);
    await readAll(await createOpenRouterTextStreamResponse({ ...baseOpts(impl, vi.fn()), model }));
    expect(calls).toHaveLength(1);
    const [body] = calls.map((c) => JSON.parse(c.body)) as { reasoning: { effort: string }; max_tokens: number; temperature?: number }[];
    expect(body.reasoning).toEqual({ effort });
    expect(body.max_tokens).toBe(maxTokens);
    if (model.includes('sonnet')) expect(body.temperature).toBeUndefined();
  });

  it('client cancels the body mid-stream → upstream aborted, no retry, exactly one save of what was shown', async () => {
    const { impl, calls } = fakeFetch([sse('אני כאן איתך, '), sse('בוא נדבר רגע.')], 'hang');
    const onFinish = vi.fn();
    const onEmptyRetry = vi.fn(async () => 'retry');
    const res = await createOpenRouterTextStreamResponse({ ...baseOpts(impl, onFinish), onEmptyRetry });
    const reader = res.body!.getReader();
    let shown = '';
    const dec = new TextDecoder();
    while (!shown.includes('נדבר')) shown += dec.decode((await reader.read()).value);
    await reader.cancel('client left');
    await flush();
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(onEmptyRetry).not.toHaveBeenCalled();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ text: shown, finishReason: 'aborted' });
  });

  it('request signal aborts mid-stream → one save with finishReason aborted', async () => {
    const { impl } = fakeFetch([sse('טקסט חלקי שנשלח')], 'hang');
    const onFinish = vi.fn();
    const ac = new AbortController();
    const res = await createOpenRouterTextStreamResponse({ ...baseOpts(impl, onFinish), signal: ac.signal });
    const reader = res.body!.getReader();
    await reader.read();
    ac.abort();
    while (!(await reader.read()).done) { /* drain */ }
    await flush();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0].finishReason).toBe('aborted');
    expect(onFinish.mock.calls[0]![0].text).toBe('טקסט חלקי שנשלח');
  });

  it('writer timeout → partial text saved once as timeout', async () => {
    const { impl } = fakeFetch([sse('התחלה של תשובה')], 'hang');
    const onFinish = vi.fn();
    const res = await createOpenRouterTextStreamResponse({ ...baseOpts(impl, onFinish), timeoutMs: 30 });
    expect(await readAll(res)).toBe('התחלה של תשובה');
    await flush();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ finishReason: 'timeout', text: 'התחלה של תשובה' });
  });

  it('read error before any text → one retry, retry text is streamed AND saved', async () => {
    const { impl } = fakeFetch([], 'error');
    const onFinish = vi.fn();
    const onEmptyRetry = vi.fn(async () => 'תשובת גיבוי מלאה.');
    const res = await createOpenRouterTextStreamResponse({ ...baseOpts(impl, onFinish), onEmptyRetry });
    expect(await readAll(res)).toBe('תשובת גיבוי מלאה.');
    await flush();
    expect(onEmptyRetry).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ text: 'תשובת גיבוי מלאה.', finishReason: 'stop' });
  });

  it('read error after partial text → partial saved once (finishReason error), no retry', async () => {
    const { impl } = fakeFetch([sse('חצי תשובה שכבר הוצגה')], 'error');
    const onFinish = vi.fn();
    const onEmptyRetry = vi.fn(async () => 'x');
    const res = await createOpenRouterTextStreamResponse({ ...baseOpts(impl, onFinish), onEmptyRetry });
    expect(await readAll(res)).toBe('חצי תשובה שכבר הוצגה');
    await flush();
    expect(onEmptyRetry).not.toHaveBeenCalled();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ text: 'חצי תשובה שכבר הוצגה', finishReason: 'error' });
  });

  it('5xx → one retry only (2 calls), then throws for the single fallback', async () => {
    const impl = vi.fn(async () => new Response('busy', { status: 503 }));
    await expect(createOpenRouterTextStreamResponse(baseOpts(impl, vi.fn()))).rejects.toThrow(/503/);
    expect(impl).toHaveBeenCalledTimes(2);
    const one = vi.fn(async () => new Response('busy', { status: 503 }));
    await expect(createOpenRouterTextStreamResponse({ ...baseOpts(one, vi.fn()), maxAttempts: 1 })).rejects.toThrow();
    expect(one).toHaveBeenCalledTimes(1);
  });

  it('already-aborted request → WriterAbortedError, no fallback', async () => {
    const ac = new AbortController();
    ac.abort();
    const impl = vi.fn(async (_b: string, _h: Record<string, string>, signal?: AbortSignal) => {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return new Response('');
    });
    await expect(createOpenRouterTextStreamResponse({ ...baseOpts(impl, vi.fn()), signal: ac.signal })).rejects.toBeInstanceOf(WriterAbortedError);
  });

  it('PII shield: model sees a pseudonym, client and saved text see the real name', async () => {
    const shield = createPiiShield({ full_name: 'דנה כהן' });
    const pseudo = shield.firstNamePlaceholder!;
    const { impl, calls } = fakeFetch([sse(`היי ${pseudo}, `), sse('איך עבר היום?'), sseFinish()]);
    const onFinish = vi.fn();
    const res = await createOpenRouterTextStreamResponse({
      ...baseOpts(impl, onFinish),
      piiShield: shield,
      dynamicSystemPrompt: 'השם: דנה',
      recentMessages: [{ role: 'user', content: 'אני דנה' }],
    });
    expect(await readAll(res)).toBe('היי דנה, איך עבר היום?');
    expect(calls[0]!.body).not.toContain('דנה');
    await flush();
    expect(onFinish.mock.calls[0]![0].text).toBe('היי דנה, איך עבר היום?');
  });
});

describe('chat persistence stage (lib/ai/chat-pipeline/persist-turn.ts)', () => {
  it('turn finisher runs the handler once and settles', async () => {
    const handler = vi.fn(async () => {});
    const f = createTurnFinisher(handler);
    await Promise.all([f.finish({ a: 1 }), f.finish({ a: 2 })]);
    await f.finish({ a: 3 });
    await f.settled;
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ a: 1 });
  });

  it('abandon releases the keep-alive without running the handler', async () => {
    const handler = vi.fn();
    const f = createTurnFinisher(handler);
    f.abandon();
    await f.settled;
    await f.finish({});
    expect(handler).not.toHaveBeenCalled();
  });

  it('handler errors are reported, never thrown, and still settle', async () => {
    const onError = vi.fn();
    const f = createTurnFinisher(async () => { throw new Error('db down'); }, { onError });
    await expect(f.finish({})).resolves.toBeUndefined();
    await f.settled;
    expect(onError).toHaveBeenCalledTimes(1);
  });

  function fakeDeps() {
    const insert = vi.fn(async () => {});
    const bump = vi.fn(async () => {});
    const resolveQuote = vi.fn(async () => null);
    return { deps: { insert, bump, resolveQuote } as unknown as PersistTurnDeps, insert, bump };
  }
  const base = { userId: 'u1', sessionId: 's1', modelName: 'm', writer: 'terra', lastMeta: { edge: true } };

  it('abort → writer stream + finisher + persistence store exactly one row', async () => {
    const { deps, insert, bump } = fakeDeps();
    const finisher = createTurnFinisher<StreamFinishPayload>(async (p) => {
      await persistAssistantTurn({} as never, deps, {
        ...base,
        bubbles: [{ text: p.text, quoteN: null }],
        assistantText: p.text,
        finishReason: p.finishReason ?? 'stop',
      });
    });
    const { impl } = fakeFetch([sse('חלק ראשון של התשובה')], 'hang');
    const res = await createOpenRouterTextStreamResponse({ ...baseOpts(impl, finisher.finish) });
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    // a second, late finish (e.g. request.signal) must not store again
    await finisher.finish({ text: 'late', finishReason: 'aborted' });
    await finisher.settled;
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]![1]).toMatchObject({ content: 'חלק ראשון של התשובה', metadata: { interrupted: 'aborted' } });
    expect(bump).toHaveBeenCalledTimes(1);
  });

  it('interrupted turn with nothing shown stores nothing', async () => {
    const { deps, insert, bump } = fakeDeps();
    const r = await persistAssistantTurn({} as never, deps, { ...base, bubbles: [{ text: '', quoteN: null }], assistantText: '', finishReason: 'aborted' });
    expect(r.rows).toBe(0);
    expect(insert).not.toHaveBeenCalled();
    expect(bump).not.toHaveBeenCalled();
  });

  it('normal multi-bubble turn keeps order and puts turn metadata on the last row', async () => {
    const { deps, insert } = fakeDeps();
    await persistAssistantTurn({} as never, deps, {
      ...base,
      bubbles: [{ text: 'א', quoteN: null }, { text: 'ב', quoteN: null }],
      assistantText: 'א\n\nב',
      finishReason: 'stop',
      totalTokens: 12,
    });
    expect(insert.mock.calls.map((c) => (c as unknown[])[1] as { content: string })).toMatchObject([{ content: 'א' }, { content: 'ב', tokens_used: 12, metadata: { edge: true } }]);
    expect(assistantRowsToPersist([{ text: '', quoteN: null }], 'stop')).toHaveLength(1);
  });
});

describe('crisis turn prompt', () => {
  it('is short and carries no plan / tasks / UI protocol', () => {
    const dyn = buildCrisisTurnPrompt({ addressing: 'השם הפרטי של המשתמש הוא נועה.' });
    expect(CRISIS_SAFETY_SYSTEM_PROMPT.length).toBeLessThan(1500);
    expect(CRISIS_SAFETY_SYSTEM_PROMPT).toContain('1201');
    for (const s of [CRISIS_SAFETY_SYSTEM_PROMPT, dyn]) {
      expect(s).not.toMatch(/NW_UI|⟦|\[התוכנית של המשתמש|זיכרון עבודה/);
    }
    expect(dyn).toContain('נועה');
  });
});

describe('memory-recall UI stream transform', () => {
  async function run(chunks: UIMessageChunk[], opts: Partial<Parameters<typeof createRecallUiChunkTransform>[0]> = {}) {
    const onFinish = vi.fn();
    const t = createRecallUiChunkTransform({ onFinish, ...opts });
    const out: UIMessageChunk[] = [];
    const src = new ReadableStream<UIMessageChunk>({
      start(c) {
        for (const ch of chunks) c.enqueue(ch);
        c.close();
      },
    });
    const reader = src.pipeThrough(t).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.push(value);
    }
    await flush();
    return { out, onFinish };
  }
  const text = (out: UIMessageChunk[]) => out.filter((c) => c.type === 'text-delta').map((c) => (c as { delta: string }).delta).join('');

  it('detokenises deltas (token split across chunks) before they reach the client', async () => {
    const shield = createPiiShield({ full_name: 'דנה כהן' });
    const pseudo = shield.firstNamePlaceholder!;
    const half = Math.ceil(pseudo.length / 2);
    const { out, onFinish } = await run(
      [
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', delta: `היי ${pseudo.slice(0, half)}` },
        { type: 'text-delta', id: 't1', delta: `${pseudo.slice(half)}, מה נשמע?` },
        { type: 'text-end', id: 't1' },
        { type: 'finish', finishReason: 'stop' },
      ],
      { piiShield: shield }
    );
    expect(text(out)).toBe('היי דנה, מה נשמע?');
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ text: 'היי דנה, מה נשמע?', finishReason: 'stop' });
  });

  it('empty reply → retry text is streamed to the client and saved', async () => {
    const onEmptyRetry = vi.fn(async () => 'תשובה מהגיבוי.');
    const { out, onFinish } = await run([{ type: 'start' }, { type: 'finish', finishReason: 'stop' }], { onEmptyRetry });
    expect(text(out)).toBe('תשובה מהגיבוי.');
    expect(out[out.length - 1]!.type).toBe('finish');
    expect(onFinish.mock.calls[0]![0].text).toBe('תשובה מהגיבוי.');
  });

  it('abort → partial saved exactly once', async () => {
    const ac = new AbortController();
    const onFinish = vi.fn();
    const t = createRecallUiChunkTransform({ onFinish, abortSignal: ac.signal });
    const w = t.writable.getWriter();
    const r = t.readable.getReader();
    void w.write({ type: 'text-start', id: 'a' });
    void w.write({ type: 'text-delta', id: 'a', delta: 'משהו חלקי' });
    await r.read();
    await r.read();
    ac.abort();
    void w.write({ type: 'abort' });
    await r.read();
    await flush();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]![0]).toMatchObject({ text: 'משהו חלקי', finishReason: 'aborted' });
  });
});
