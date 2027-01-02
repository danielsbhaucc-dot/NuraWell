/**
 * Ops "routing" panel: per lane and per writer, how many turns, how fast, and what a turn costs.
 * Inputs are chat_perf_timings (no user id, no text) and ai_usage_events for feature 'chat' / 'chat_router'.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type PerfRow = {
  lane: string | null;
  writer: string | null;
  model: string | null;
  router_ms: number | null;
  context_ms: number | null;
  ttft_ms: number | null;
  total_ms: number | null;
  router_skipped: boolean | null;
  router_fallback: boolean | null;
  aborted: boolean | null;
};
export type UsageRow = { feature: string; model: string | null; cost_usd: number | string | null; prompt_tokens: number | null; cached_tokens: number | null };

export type RoutingGroup = {
  key: string;
  turns: number;
  share: number;
  ttftP50: number | null;
  ttftP95: number | null;
  totalP50: number | null;
};
export type ModelCost = { model: string; calls: number; avgCostUsd: number; cachedPct: number | null };
export type ChatRoutingReport = {
  days: number;
  turns: number;
  lanes: RoutingGroup[];
  writers: RoutingGroup[];
  classifier: { calls: number; skippedPct: number; fallbackPct: number; routerP50: number | null; routerP95: number | null; avgCostUsd: number | null };
  contextP50: number | null;
  abortedPct: number;
  costs: ModelCost[];
  avgCostPerTurnUsd: number | null;
};

export function percentile(values: number[], q: number): number | null {
  const sorted = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return Math.round(sorted[idx] ?? 0);
}

const pct = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 10 : 0);

function groupBy(rows: PerfRow[], keyOf: (r: PerfRow) => string): RoutingGroup[] {
  const map = new Map<string, PerfRow[]>();
  for (const r of rows) {
    const key = keyOf(r);
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }
  return [...map.entries()]
    .map(([key, list]) => ({
      key,
      turns: list.length,
      share: pct(list.length, rows.length),
      ttftP50: percentile(list.map((r) => r.ttft_ms ?? -1), 0.5),
      ttftP95: percentile(list.map((r) => r.ttft_ms ?? -1), 0.95),
      totalP50: percentile(list.map((r) => r.total_ms ?? -1), 0.5),
    }))
    .sort((a, b) => b.turns - a.turns);
}

/** Pure: aggregate rows into the panel report (tested without a database). */
export function summarizeChatRouting(perf: PerfRow[], usage: UsageRow[], days: number): ChatRoutingReport {
  const chatUsage = usage.filter((u) => u.feature === 'chat');
  const routerUsage = usage.filter((u) => u.feature === 'chat_router');
  const byModel = new Map<string, UsageRow[]>();
  for (const u of chatUsage) {
    const key = u.model ?? 'unknown';
    byModel.set(key, [...(byModel.get(key) ?? []), u]);
  }
  const cost = (u: UsageRow) => Number(u.cost_usd ?? 0) || 0;
  const costs: ModelCost[] = [...byModel.entries()]
    .map(([model, list]) => {
      const prompt = list.reduce((s, u) => s + (u.prompt_tokens ?? 0), 0);
      const cached = list.reduce((s, u) => s + (u.cached_tokens ?? 0), 0);
      return {
        model,
        calls: list.length,
        avgCostUsd: list.reduce((s, u) => s + cost(u), 0) / list.length,
        cachedPct: prompt ? pct(cached, prompt) : null,
      };
    })
    .sort((a, b) => b.calls - a.calls);
  const routed = perf.filter((r) => !r.router_skipped);
  return {
    days,
    turns: perf.length,
    lanes: groupBy(perf, (r) => r.lane ?? 'לא נרשם'),
    writers: groupBy(perf, (r) => r.writer || r.model || 'unknown'),
    classifier: {
      calls: routerUsage.length,
      skippedPct: pct(perf.length - routed.length, perf.length),
      fallbackPct: pct(perf.filter((r) => r.router_fallback).length, perf.length),
      routerP50: percentile(routed.map((r) => r.router_ms ?? -1), 0.5),
      routerP95: percentile(routed.map((r) => r.router_ms ?? -1), 0.95),
      avgCostUsd: routerUsage.length ? routerUsage.reduce((s, u) => s + cost(u), 0) / routerUsage.length : null,
    },
    contextP50: percentile(perf.map((r) => r.context_ms ?? -1), 0.5),
    abortedPct: pct(perf.filter((r) => r.aborted).length, perf.length),
    costs,
    avgCostPerTurnUsd: chatUsage.length ? chatUsage.reduce((s, u) => s + cost(u), 0) / chatUsage.length : null,
  };
}

const PAGE = 1000;
const MAX_ROWS = 20_000;

async function readAll<T>(fetchPage: (from: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await fetchPage(from);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function buildChatRoutingReport(admin: SupabaseClient, days: number): Promise<ChatRoutingReport> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const perfCols = 'writer, model, router_ms, context_ms, ttft_ms, total_ms, router_skipped, router_fallback, aborted';
  let perf: PerfRow[];
  try {
    perf = await readAll<PerfRow>((from) =>
      admin.from('chat_perf_timings').select(`lane, ${perfCols}`).gte('created_at', since).order('created_at', { ascending: false }).range(from, from + PAGE - 1)
    );
  } catch {
    // migration 000280 not applied yet: same report without lanes
    perf = (await readAll<Omit<PerfRow, 'lane'>>((from) =>
      admin.from('chat_perf_timings').select(perfCols).gte('created_at', since).order('created_at', { ascending: false }).range(from, from + PAGE - 1)
    )).map((r) => ({ ...r, lane: null }));
  }
  const usage = await readAll<UsageRow>((from) =>
    admin
      .from('ai_usage_events')
      .select('feature, model, cost_usd, prompt_tokens, cached_tokens')
      .in('feature', ['chat', 'chat_router'])
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .range(from, from + PAGE - 1)
  );
  return summarizeChatRouting(perf, usage, days);
}
