/**
 * `build-cost-report` — מחשב עלות AI + Bunny פר-משתמש ובאגרגציה,
 * על בסיס הנתונים שנשמרים ב-Supabase:
 *   • ai_usage_events                     → כל קריאות ה-AI שנמדדו (צ'אט, רקע, התראות).
 *   • ai_interactions (role='assistant')  → מספר הודעות, ועלות צ'אט רק מלפני תחילת המדידה.
 *   • notification_logs                   → התראות מלפני המדידה (טוקנים אמיתיים אם
 *                                            תועדו, אחרת אומדן).
 *   • video_view_events                   → עלות Bunny (לפי שניות צפייה).
 *
 * כל החישובים מבוססים על `cost-model.ts` (מחירון מרכזי, ניתן ל-override).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeChatCostUsd,
  computeSimpleCostUsd,
  computeVideoCostUsd,
  emptyBreakdown,
  estimateChatBackgroundUsd,
  NOTIFICATION_ESTIMATED_COMPLETION_TOKENS,
  NOTIFICATION_ESTIMATED_PROMPT_TOKENS,
  type CostBreakdown,
} from './cost-model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = SupabaseClient<any, any, any>;

export interface CostCounts {
  chatMessages: number;
  notifications: number;
  notificationsEstimated: number;
  videoViews: number;
  videoSeconds: number;
}

export interface UserCostReport {
  breakdown: CostBreakdown;
  counts: CostCounts;
  byModel: Array<{ model: string; usd: number; messages: number }>;
}

export interface UserCostRow {
  userId: string;
  fullName: string | null;
  breakdown: CostBreakdown;
  counts: CostCounts;
}

export interface AggregateCostReport {
  /** מספר משתמשים שנכללו בחישוב (כל הפרופילים, גם ללא פעילות). */
  totalUsers: number;
  /** סך עלות לכל המשתמשים בחלון הזמן. */
  totals: CostBreakdown;
  /** עלות ממוצעת למשתמש = totals / totalUsers. */
  averagePerUser: CostBreakdown;
  /** עלות ממוצעת למשתמש *פעיל* (שיש לו לפחות פעילות אחת). */
  averagePerActiveUser: CostBreakdown;
  activeUsers: number;
  /** true = AI from measured ai_usage_events (OpenRouter billed cost); false = legacy estimates. */
  measured: boolean;
  /** measured AI with no user (crons/batch), total for the window */
  sharedTotalUsd: number;
  /** AI cost by feature and model (measured) */
  /** `characters` only for voice (ElevenLabs), which is paid by a monthly plan and not per call */
  byFeature: Array<{ feature: string; model: string; usd: number; calls: number; characters?: number }>;
  /** טופ-משתמשים יקרים, ממוין יורד. */
  topUsers: UserCostRow[];
  /** כל המשתמשים עם עלות מחושבת בחלון הזמן, כולל 0$. */
  users: UserCostRow[];
  windowDays: number;
}

function addBreakdown(a: CostBreakdown, b: CostBreakdown): void {
  a.chatUsd += b.chatUsd;
  a.backgroundUsd += b.backgroundUsd;
  a.notificationsUsd += b.notificationsUsd;
  a.videoUsd += b.videoUsd;
  a.sharedUsd += b.sharedUsd;
  a.totalUsd += b.totalUsd;
}

function finalizeBreakdown(b: CostBreakdown): void {
  b.totalUsd = b.chatUsd + b.backgroundUsd + b.notificationsUsd + b.videoUsd + b.sharedUsd;
}

function readNum(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function readOptNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

const PAGE_SIZE = 1000;
const MAX_ROWS = 200_000;

async function fetchAllRows<T>(
  run: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = data ?? [];
    out.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
    if (out.length >= MAX_ROWS) break;
  }
  return out;
}

// ---------- שורות גולמיות ----------

interface ChatRow {
  user_id: string;
  created_at: string;
  model_name: string | null;
  tokens_used: number | null;
  metadata: Record<string, unknown> | null;
}

interface NotifRow {
  user_id: string;
  created_at: string;
  ai_model: string | null;
  metadata: Record<string, unknown> | null;
}

interface VideoRow {
  user_id: string;
  estimated_seconds: number | null;
}

type UsageRow = { user_id: string | null; created_at: string; feature: string; model: string | null; cost_usd: number | string; prompt_tokens?: number | null };
const isNotifyFeature = (f: string) => f.startsWith('notify:');
/** Metered features that are the chat reply itself; every other feature is background work. */
const isChatFeature = (f: string) => f === 'chat' || f === 'chat_cheap';

/**
 * A chat reply is stored twice: billed in ai_usage_events and again as an ai_interactions row. The stored row is
 * priced only when it is older than the first metered call in the window; the slack covers a reply and its meter
 * row landing a little apart.
 */
const METER_SLACK_MS = 10 * 60_000;
function meteredSince(usage: Array<{ created_at: string }>): number {
  let first = Infinity;
  for (const u of usage) first = Math.min(first, Date.parse(u.created_at));
  return first;
}
const isUnmetered = (row: { created_at: string }, since: number) => Date.parse(row.created_at) < since - METER_SLACK_MS;

/** Adds one metered call to the right bucket. */
function addUsage(b: CostBreakdown, u: UsageRow): void {
  const c = Number(u.cost_usd) || 0;
  if (isNotifyFeature(u.feature)) b.notificationsUsd += c;
  else if (isChatFeature(u.feature)) b.chatUsd += c;
  else b.backgroundUsd += c;
}

function chatRowCost(row: ChatRow): number {
  const meta = row.metadata ?? {};
  const billed = readNum(meta.provider_cost_usd);
  if (billed > 0) return billed;
  return computeChatCostUsd(row.model_name, {
    totalTokens: row.tokens_used ?? 0,
    inputTokens: readOptNum(meta.input_tokens),
    outputTokens: readOptNum(meta.output_tokens),
    cacheReadTokens: readOptNum(meta.cache_read_input_tokens),
    cacheCreationTokens: readOptNum(meta.cache_creation_input_tokens),
  });
}

/** מחזיר { cost, estimated } להתראה בודדת. */
function notifRowCost(row: NotifRow): { cost: number; estimated: boolean } {
  const meta = row.metadata ?? {};
  const prompt = meta.prompt_tokens;
  const completion = meta.completion_tokens;
  if (typeof prompt === 'number' || typeof completion === 'number') {
    return {
      cost: computeSimpleCostUsd(row.ai_model, readNum(prompt), readNum(completion)),
      estimated: false,
    };
  }
  // אין טוקנים מתועדים (התראה היסטורית) → אומדן.
  return {
    cost: computeSimpleCostUsd(
      row.ai_model,
      NOTIFICATION_ESTIMATED_PROMPT_TOKENS,
      NOTIFICATION_ESTIMATED_COMPLETION_TOKENS
    ),
    estimated: true,
  };
}

// ---------- פר-משתמש ----------

/** Same split as the aggregate report: AI cost with no user, divided evenly between the active users. */
async function loadShared(admin: DB, sinceIso: string): Promise<{ active: Set<string>; perActiveUsd: number; since: number }> {
  type Id = { user_id: string };
  const [usage, chats, notifs, videos] = await Promise.all([
    fetchAllRows<Pick<UsageRow, 'user_id' | 'created_at' | 'cost_usd'>>((from, to) =>
      admin.from('ai_usage_events').select('user_id, created_at, cost_usd').gte('created_at', sinceIso).range(from, to)
    ),
    fetchAllRows<Id>((from, to) =>
      admin.from('ai_interactions').select('user_id').eq('role', 'assistant').gte('created_at', sinceIso).range(from, to)
    ),
    fetchAllRows<Id>((from, to) => admin.from('notification_logs').select('user_id').gte('created_at', sinceIso).range(from, to)),
    fetchAllRows<Id>((from, to) => admin.from('video_view_events').select('user_id').gte('created_at', sinceIso).range(from, to)),
  ]);
  const active = new Set<string>();
  let sharedUsd = 0;
  for (const u of usage) {
    if (u.user_id) active.add(u.user_id);
    else sharedUsd += Number(u.cost_usd) || 0;
  }
  for (const r of [...chats, ...notifs, ...videos]) active.add(r.user_id);
  return { active, perActiveUsd: sharedUsd / Math.max(1, active.size), since: meteredSince(usage) };
}

export async function buildUserCostReport(
  admin: DB,
  userId: string,
  sinceIso: string
): Promise<UserCostReport> {
  const breakdown = emptyBreakdown();
  const counts: CostCounts = {
    chatMessages: 0,
    notifications: 0,
    notificationsEstimated: 0,
    videoViews: 0,
    videoSeconds: 0,
  };

  const [shared, usageRows, chatRows, notifRows, videoRows] = await Promise.all([
    loadShared(admin, sinceIso),
    fetchAllRows<UsageRow>((from, to) =>
      admin.from('ai_usage_events').select('user_id, created_at, feature, model, cost_usd').eq('user_id', userId).gte('created_at', sinceIso).range(from, to)
    ),
    fetchAllRows<ChatRow>((from, to) =>
      admin
        .from('ai_interactions')
        .select('user_id, created_at, model_name, tokens_used, metadata')
        .eq('user_id', userId)
        .eq('role', 'assistant')
        .gte('created_at', sinceIso)
        .range(from, to)
    ),
    fetchAllRows<NotifRow>((from, to) =>
      admin
        .from('notification_logs')
        .select('user_id, created_at, ai_model, metadata')
        .eq('user_id', userId)
        .gte('created_at', sinceIso)
        .range(from, to)
    ),
    fetchAllRows<VideoRow>((from, to) =>
      admin
        .from('video_view_events')
        .select('user_id, estimated_seconds')
        .eq('user_id', userId)
        .gte('created_at', sinceIso)
        .range(from, to)
    ),
  ]);

  const byModelMap = new Map<string, { usd: number; messages: number }>();
  const addModel = (name: string | null, cost: number) => {
    const model = (name ?? 'unknown').trim() || 'unknown';
    const prev = byModelMap.get(model) ?? { usd: 0, messages: 0 };
    prev.usd += cost;
    prev.messages += 1;
    byModelMap.set(model, prev);
  };
  let unmeteredChats = 0;
  for (const row of chatRows) {
    counts.chatMessages += 1;
    if (!isUnmetered(row, shared.since)) continue;
    const cost = chatRowCost(row);
    breakdown.chatUsd += cost;
    unmeteredChats += 1;
    addModel(row.model_name, cost);
  }
  for (const row of notifRows) {
    counts.notifications += 1;
    if (!isUnmetered(row, shared.since)) continue;
    const { cost, estimated } = notifRowCost(row);
    breakdown.notificationsUsd += cost;
    if (estimated) counts.notificationsEstimated += 1;
  }
  let videoSeconds = 0;
  for (const row of videoRows) {
    counts.videoViews += 1;
    videoSeconds += readNum(row.estimated_seconds);
  }
  counts.videoSeconds = videoSeconds;
  breakdown.videoUsd = computeVideoCostUsd(counts.videoViews, videoSeconds);
  for (const u of usageRows) {
    addUsage(breakdown, u);
    if (isChatFeature(u.feature)) addModel(u.model, Number(u.cost_usd) || 0);
  }
  breakdown.backgroundUsd += estimateChatBackgroundUsd(unmeteredChats);
  if (shared.active.has(userId)) breakdown.sharedUsd = shared.perActiveUsd;

  finalizeBreakdown(breakdown);
  const byModel = Array.from(byModelMap.entries())
    .map(([model, v]) => ({ model, usd: v.usd, messages: v.messages }))
    .sort((a, b) => b.usd - a.usd);
  return { breakdown, counts, byModel };
}

// ---------- אגרגציה ----------

export async function buildAggregateCostReport(
  admin: DB,
  sinceIso: string,
  windowDays: number
): Promise<AggregateCostReport> {
  const perUser = new Map<string, UserCostRow>();

  const ensure = (userId: string): UserCostRow => {
    let row = perUser.get(userId);
    if (!row) {
      row = {
        userId,
        fullName: null,
        breakdown: emptyBreakdown(),
        counts: {
          chatMessages: 0,
          notifications: 0,
          notificationsEstimated: 0,
          videoViews: 0,
          videoSeconds: 0,
        },
      };
      perUser.set(userId, row);
    }
    return row;
  };

  const [profilesRes, usageRows, chatRows, notifRows, videoRows] = await Promise.all([
    admin.from('profiles').select('id, full_name'),
    fetchAllRows<UsageRow>((from, to) =>
      admin.from('ai_usage_events').select('user_id, created_at, feature, model, cost_usd, prompt_tokens').gte('created_at', sinceIso).range(from, to)
    ),
    fetchAllRows<ChatRow>((from, to) =>
      admin
        .from('ai_interactions')
        .select('user_id, created_at, model_name, tokens_used, metadata')
        .eq('role', 'assistant')
        .gte('created_at', sinceIso)
        .range(from, to)
    ),
    fetchAllRows<NotifRow>((from, to) =>
      admin
        .from('notification_logs')
        .select('user_id, created_at, ai_model, metadata')
        .gte('created_at', sinceIso)
        .range(from, to)
    ),
    fetchAllRows<VideoRow>((from, to) =>
      admin
        .from('video_view_events')
        .select('user_id, estimated_seconds')
        .gte('created_at', sinceIso)
        .range(from, to)
    ),
  ]);

  const profiles = (profilesRes.data ?? []) as Array<{ id: string; full_name: string | null }>;
  const nameById = new Map(profiles.map((p) => [p.id, p.full_name]));
  const totalUsers = profiles.length;

  const since = meteredSince(usageRows);
  const unmeteredChats = new Map<string, number>();
  for (const row of chatRows) {
    const r = ensure(row.user_id);
    r.counts.chatMessages += 1;
    if (!isUnmetered(row, since)) continue;
    r.breakdown.chatUsd += chatRowCost(row);
    unmeteredChats.set(row.user_id, (unmeteredChats.get(row.user_id) ?? 0) + 1);
  }
  for (const row of notifRows) {
    const r = ensure(row.user_id);
    r.counts.notifications += 1;
    if (!isUnmetered(row, since)) continue;
    const { cost, estimated } = notifRowCost(row);
    r.breakdown.notificationsUsd += cost;
    if (estimated) r.counts.notificationsEstimated += 1;
  }
  for (const row of videoRows) {
    const r = ensure(row.user_id);
    r.counts.videoViews += 1;
    r.counts.videoSeconds += readNum(row.estimated_seconds);
  }

  const measured = usageRows.length > 0;
  let sharedTotalUsd = 0;
  const featMap = new Map<string, AggregateCostReport['byFeature'][number]>();
  for (const u of usageRows) {
    const c = Number(u.cost_usd) || 0;
    const k = `${u.feature}|${u.model ?? '?'}`;
    const f = featMap.get(k) ?? { feature: u.feature, model: u.model ?? '?', usd: 0, calls: 0 };
    f.usd += c;
    f.calls += 1;
    if (u.model?.startsWith('elevenlabs/')) f.characters = (f.characters ?? 0) + (u.prompt_tokens ?? 0);
    featMap.set(k, f);
    if (!u.user_id) {
      sharedTotalUsd += c;
      continue;
    }
    addUsage(ensure(u.user_id).breakdown, u);
  }
  const activeCount = Math.max(1, perUser.size);

  const totals = emptyBreakdown();
  for (const row of perUser.values()) {
    row.breakdown.videoUsd = computeVideoCostUsd(row.counts.videoViews, row.counts.videoSeconds);
    row.breakdown.backgroundUsd += estimateChatBackgroundUsd(unmeteredChats.get(row.userId) ?? 0);
    row.breakdown.sharedUsd = sharedTotalUsd / activeCount;
    finalizeBreakdown(row.breakdown);
    row.fullName = nameById.get(row.userId) ?? null;
    addBreakdown(totals, row.breakdown);
  }
  if (perUser.size === 0) totals.sharedUsd = sharedTotalUsd;
  finalizeBreakdown(totals);

  const activeUsers = perUser.size;
  const divUsers = totalUsers > 0 ? totalUsers : 1;
  const divActive = activeUsers > 0 ? activeUsers : 1;

  const averagePerUser: CostBreakdown = {
    chatUsd: totals.chatUsd / divUsers,
    backgroundUsd: totals.backgroundUsd / divUsers,
    notificationsUsd: totals.notificationsUsd / divUsers,
    videoUsd: totals.videoUsd / divUsers,
    sharedUsd: totals.sharedUsd / divUsers,
    totalUsd: totals.totalUsd / divUsers,
  };
  const averagePerActiveUser: CostBreakdown = {
    chatUsd: totals.chatUsd / divActive,
    backgroundUsd: totals.backgroundUsd / divActive,
    notificationsUsd: totals.notificationsUsd / divActive,
    videoUsd: totals.videoUsd / divActive,
    sharedUsd: totals.sharedUsd / divActive,
    totalUsd: totals.totalUsd / divActive,
  };

  const topUsers = Array.from(perUser.values())
    .sort((a, b) => b.breakdown.totalUsd - a.breakdown.totalUsd)
    .slice(0, 20);

  const users = profiles
    .map((p) => {
      const existing = perUser.get(p.id);
      if (existing) return existing;
      return {
        userId: p.id,
        fullName: p.full_name,
        breakdown: emptyBreakdown(),
        counts: {
          chatMessages: 0,
          notifications: 0,
          notificationsEstimated: 0,
          videoViews: 0,
          videoSeconds: 0,
        },
      };
    })
    .sort((a, b) => b.breakdown.totalUsd - a.breakdown.totalUsd);

  return {
    totalUsers,
    totals,
    averagePerUser,
    averagePerActiveUser,
    activeUsers,
    measured,
    sharedTotalUsd,
    byFeature: [...featMap.values()].sort((a, b) => b.usd - a.usd),
    topUsers,
    users,
    windowDays,
  };
}
