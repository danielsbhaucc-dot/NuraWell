/** Connects the content engine's roles to our models. The cheapest model that can do the job, one place to change it. */
import type { Ask, Role } from '@platform/content-engine';
import { openrouter } from '@/lib/module-api/agent/lib-ai-client';
import { modelSlug } from '@/lib/module-api/agent/lib-ai-models';
import { withAiUsage } from '@/lib/module-api/agent/lib-ai-usage-meter';

type Lane = { model: Parameters<typeof modelSlug>[0]; maxTokens: number; temperature?: number };
export const LANES: Record<Role, Lane> = {
  // everything rests on what it finds. The cheap model chose off-topic studies in the first real run (2026-12-29)
  researcher: { model: 'contentChecker', maxTokens: 10_000 },
  // a Hebrew lesson takes 7,000 to 8,000 tokens; at 9,000 a rewrite was cut off and paid for nothing (2026-12-29)
  writer: { model: 'chatWriterClaude', maxTokens: 16_000 },
  // the fact checker is from a different maker than the writer, so they do not share blind spots
  // the cheap model passed two wrong sentences in the first real run (2026-12-29)
  grounding: { model: 'contentChecker', maxTokens: 12_000 },
  // sees what the first one misses: another maker again (2026-12-29)
  second: { model: 'contentSecond', maxTokens: 12_000 },
  clarity: { model: 'replyQc', maxTokens: 3000, temperature: 0 },
  // judges whether it is good, not only correct; from a different maker than the writer
  editor: { model: 'contentChecker', maxTokens: 8000 },
  judge: { model: 'contentChecker', maxTokens: 8000 },
  auditor: { model: 'replyQc', maxTokens: 6000, temperature: 0 },
};

/** Long enough for the writer to use its full length (about 100 tokens a second). The request budget still wins. */
const CALL_MS = 230_000;
/** Used only if the provider does not report a price, so the ceiling still counts. Our most expensive output rate. */
const USD_PER_TOKEN = 10 / 1_000_000;

/** The most one call of each role cost in the real runs, rounded up. */
const MOST_USD: Record<Role, number> = { researcher: 0.05, writer: 0.15, grounding: 0.05, second: 0.05, clarity: 0.005, editor: 0.03, judge: 0.03, auditor: 0.005 };

/** `strict`: a call that might pass the ceiling is not sent, and nothing is sent after it. For runs that no person watches. */
export type Budget = { maxUsd: number; maxMs: number; strict?: boolean };

/**
 * Model calls under a price and time ceiling. Once either is reached, no further call is sent.
 * Throws when the model is unreachable or cut off: the engine then holds the text instead of passing it.
 */
export function createAsk(budget?: Budget): { ask: Ask; spentUsd: () => number } {
  const started = Date.now();
  let usd = 0;
  /** Set aside for calls that are still running. */
  let held = 0;
  let closed = false;
  const ask: Ask = (role, { system, user }) => {
    const lane = LANES[role];
    const most = budget?.strict ? MOST_USD[role] : 0;
    if (budget?.strict && (closed ||= usd + held + most > budget.maxUsd)) return Promise.reject(new Error(`content-engine ${role}: price ceiling reached`));
    held += most;
    return withAiUsage({ feature: `content-engine:${role}` }, async () => {
      if (budget && usd >= budget.maxUsd) throw new Error(`content-engine ${role}: price ceiling reached`);
      const left = budget ? budget.maxMs - (Date.now() - started) : CALL_MS;
      if (left < 5_000) throw new Error(`content-engine ${role}: no time left`);
      const res = await openrouter.chat.completions.create({
        model: modelSlug(lane.model),
        max_tokens: lane.maxTokens,
        ...(lane.temperature === undefined ? {} : { temperature: lane.temperature }),
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        // no silent retry: a call that timed out may already have been charged
      }, { timeout: Math.min(CALL_MS, left), maxRetries: 0 });
      const usage = res.usage as { cost?: number; total_tokens?: number } | undefined;
      usd += usage?.cost ?? (usage?.total_tokens ?? lane.maxTokens) * USD_PER_TOKEN;
      const choice = res.choices[0];
      if (choice?.finish_reason === 'length') throw new Error(`content-engine ${role}: answer was cut off`);
      return choice?.message?.content ?? '';
    }).finally(() => { held -= most; });
  };
  return { ask, spentUsd: () => usd };
}

export const askModels: Ask = createAsk().ask;
