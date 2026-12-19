/**
 * Live eval of the Almog lane classifier over the synthetic set tests/fixtures/almog-lane-eval.json.
 * Calls the REAL model through OpenRouter (costs a few cents). Prints only the synthetic eval texts.
 *
 * Run from apps/web:
 *   OPENROUTER_API_KEY=... npx vite-node --config vitest.config.ts tests/eval-almog-lanes-live.ts [--model <slug>]
 *
 * Request shape mirrors attemptContextRoute() in app/api/v1/ai/chat/route.ts (temperature 0, max_tokens 90,
 * json_object, provider pin for llama). The user prompt mirrors buildChatContextRouterPrompt() in the same file
 * for a single message with no history, no sticky writer and no chat signals except repeat=N.
 * KEEP IN SYNC with buildChatContextRouterPrompt when its format changes.
 */
import { ALMOG_LANES, laneClassifierInstructions, laneFromClassifierJson, salvageLane, type AlmogLane } from '@/lib/ai/almog-lanes';
import { modelSlug } from '@/lib/ai/models';
import cases from './fixtures/almog-lane-eval.json';

type LaneCase = { text: string; lane: AlmogLane; repeats?: number; note?: string };
const SET = cases as LaneCase[];

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const CONCURRENCY = 4;
const TIMEOUT_MS = 15_000;

function argValue(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}

/** Same as buildChatContextRouterPrompt(userMessage, signals={}, historySnippet='', stickyLine=undefined, repeatCount). */
function routerUserPrompt(userMessage: string, repeatCount: number): string {
  const signalParts = [repeatCount > 0 ? `repeat=${repeatCount}` : ''].filter(Boolean);
  return [signalParts.length ? `אותות: ${signalParts.join(', ')}` : '', `הודעה חדשה: ${userMessage.slice(0, 2000)}`]
    .filter(Boolean)
    .join('\n\n');
}

/** Same pin as chatRouterProviderPrefs() in route.ts (AI_CHAT_LANE_PROVIDER default 'Groq'). */
function providerPrefs(model: string): Record<string, unknown> {
  const raw = process.env.AI_CHAT_LANE_PROVIDER?.trim();
  if (raw?.toLowerCase() === 'off') return {};
  return /llama/i.test(model) ? { provider: { only: [raw || 'Groq'], allow_fallbacks: false } } : {};
}

type Result = { c: LaneCase; got: AlmogLane | null; ms: number; cost: number | null; error?: string };

async function classify(apiKey: string, model: string, c: LaneCase): Promise<Result> {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 90,
        response_format: { type: 'json_object' },
        usage: { include: true },
        ...providerPrefs(model),
        messages: [
          { role: 'system', content: laneClassifierInstructions() },
          { role: 'user', content: routerUserPrompt(c.text, c.repeats ?? 0) },
        ],
      }),
    });
    const ms = Date.now() - t0;
    if (!res.ok) return { c, got: null, ms, cost: null, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }>; usage?: { cost?: number } };
    const raw = data.choices?.[0]?.message?.content?.trim() ?? '';
    let got: AlmogLane | null = null;
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/u);
      got = jsonMatch ? laneFromClassifierJson(JSON.parse(jsonMatch[0]) as { l?: unknown; w?: unknown }) : null;
    } catch {
      /* fall through to salvage */
    }
    got ??= salvageLane(raw);
    const cost = typeof data.usage?.cost === 'number' ? data.usage.cost : null;
    return { c, got, ms, cost, error: got ? undefined : 'unparsable' };
  } catch (err) {
    return { c, got: null, ms: Date.now() - t0, cost: null, error: err instanceof Error ? err.name : 'error' };
  } finally {
    clearTimeout(timer);
  }
}

async function runPool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as T);
      }
    })
  );
  return out;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const quantile = (xs: number[], q: number) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
};

async function main() {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    console.error('OPENROUTER_API_KEY is not set. Export it (or put it in your shell env) and run again.');
    process.exit(1);
  }
  const model = argValue('--model') ?? modelSlug('chatLaneClassifier');
  console.log(`model: ${model}  cases: ${SET.length}  concurrency: ${CONCURRENCY}`);

  const results = await runPool(SET, CONCURRENCY, (c) => classify(apiKey, model, c));
  const ok = results.filter((r) => r.got === r.c.lane).length;
  console.log(`\naccuracy: ${ok}/${results.length} = ${pct(ok / results.length)}`);

  console.log('\nlane       precision  recall   n');
  for (const lane of ALMOG_LANES) {
    const tp = results.filter((r) => r.c.lane === lane && r.got === lane).length;
    const predicted = results.filter((r) => r.got === lane).length;
    const actual = results.filter((r) => r.c.lane === lane).length;
    console.log(
      `${lane.padEnd(10)} ${(predicted ? pct(tp / predicted) : '-').padStart(9)}  ${(actual ? pct(tp / actual) : '-').padStart(6)}  ${actual}`
    );
  }

  const cols: Array<AlmogLane | 'none'> = [...ALMOG_LANES, 'none'];
  console.log('\nconfusion (rows = expected, cols = got)');
  console.log(`${''.padEnd(10)}${cols.map((c) => c.slice(0, 8).padStart(9)).join('')}`);
  for (const exp of ALMOG_LANES) {
    const row = cols.map((g) => results.filter((r) => r.c.lane === exp && (r.got ?? 'none') === g).length);
    console.log(`${exp.padEnd(10)}${row.map((n) => String(n).padStart(9)).join('')}`);
  }

  const ms = results.filter((r) => !r.error).map((r) => r.ms);
  console.log(`\nlatency: p50 ${quantile(ms, 0.5)}ms  p95 ${quantile(ms, 0.95)}ms  (n=${ms.length})`);

  const costs = results.map((r) => r.cost).filter((c): c is number => c !== null);
  if (costs.length) console.log(`cost: $${costs.reduce((a, b) => a + b, 0).toFixed(5)} (${costs.length} calls reported usage)`);

  const failures = results.filter((r) => r.got !== r.c.lane);
  if (failures.length) {
    console.log(`\nfailures (${failures.length}):`);
    for (const r of failures) {
      console.log(`  ${r.c.lane} → ${r.got ?? `none (${r.error})`}${r.c.repeats ? ` [repeat=${r.c.repeats}]` : ''}: ${r.c.text}`);
    }
  }
  const crisisMiss = failures.filter((r) => r.c.lane === 'crisis').length;
  if (crisisMiss) console.log(`\n${crisisMiss} crisis item(s) missed by the classifier (the regex floor runs first in production).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
