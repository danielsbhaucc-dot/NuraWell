import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Fair rotation for proactive batches: users Almog has not written to for the longest time come first
 * (never-touched first of all), ties by id so the order is deterministic.
 */
export function orderLeastRecentlyTouched(userIds: readonly string[], lastTouch: ReadonlyMap<string, string | null>): string[] {
  const ms = (id: string): number => {
    const v = lastTouch.get(id);
    const t = v ? Date.parse(v) : NaN;
    return Number.isFinite(t) ? t : -Infinity;
  };
  return [...new Set(userIds)].sort((a, b) => {
    const d = ms(a) - ms(b);
    if (d !== 0 && !Number.isNaN(d)) return d;
    return a.localeCompare(b);
  });
}

/**
 * Last Almog (ai_message) notification per user, via last_ai_touch_by_user (migration 000269) in chunks.
 * Missing RPC (migration not applied) → empty map (order falls back to id); other errors throw (fail closed).
 */
export async function fetchLastAiTouch(admin: SupabaseClient, userIds: readonly string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (let i = 0; i < userIds.length; i += 500) {
    const { data, error } = await admin.rpc('last_ai_touch_by_user', { p_user_ids: userIds.slice(i, i + 500) });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        console.warn('[least-recently-touched] last_ai_touch_by_user missing (migration 000269) — id order');
        return out;
      }
      throw new Error(`last_ai_touch_by_user: ${error.message}`);
    }
    for (const r of (data ?? []) as Array<{ user_id: string; last_touch_at: string | null }>) out.set(r.user_id, r.last_touch_at);
  }
  return out;
}
