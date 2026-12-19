/**
 * Chat caps for AI tester accounts (Ops → סוכני AI). Runs in /api/v1/ai/chat in place of the plan check, for
 * tester accounts only (app_metadata.ai_tester, set by the server at creation), so an agent stuck in a loop
 * cannot run up the AI bill. Unlike plan limits this is always on and fails CLOSED: a tester is never a real
 * person in need, so refusing on an infra error costs nothing.
 *
 * Ordinary users never reach the DB here: the flag is read from the session user.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  israelDay,
  israelMonthStart,
  nextIsraelMidnight,
  nextIsraelMonthStart,
  planLimitResponse,
} from '@/lib/module-api/billing/lib-billing-entitlements';

type SessionUser = { id: string; app_metadata?: Record<string, unknown> | null };
export type TesterChatGate = { handled: false } | { handled: true; response: Response | null };

export const isAiTesterUser = (user: SessionUser): boolean => user.app_metadata?.ai_tester === true;

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function testerChatGate(admin: () => SupabaseClient, user: SessionUser, now = new Date()): Promise<TesterChatGate> {
  if (!isAiTesterUser(user)) return { handled: false };
  try {
    const db = admin();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: t, error } = await (db as any)
      .from('ai_testers')
      .select('status, daily_message_cap, monthly_budget_usd, ends_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!t) return { handled: false }; // flag without a row (deleted agent): ordinary plan rules apply
    if (t.status !== 'active' || new Date(t.ends_at).getTime() <= now.getTime()) {
      return { handled: true, response: json(403, { error: 'tester_inactive', message: 'הגישה של הסוכן מושהית או הסתיימה.' }) };
    }
    const budget = Number(t.monthly_budget_usd);
    const cap = Number(t.daily_message_cap);
    const { data, error: rpcErr } = await db.rpc('chat_entitlement_consume', {
      p_user: user.id,
      p_day: israelDay(now),
      p_daily_limit: cap,
      p_month_start: israelMonthStart(now).toISOString(),
      p_budget_usd: budget,
    });
    if (rpcErr) throw new Error(rpcErr.message);
    const row = (Array.isArray(data) ? data[0] : data) as { allowed?: boolean; reason?: string | null } | null;
    if (row?.allowed) return { handled: true, response: null };
    const response =
      row?.reason === 'spend_cap'
        ? planLimitResponse({ ok: false, reason: 'spend_cap', limit: budget, resetAt: nextIsraelMonthStart(now).toISOString(), planId: 'free' })
        : planLimitResponse({ ok: false, reason: 'daily_limit', limit: cap, resetAt: nextIsraelMidnight(now).toISOString(), planId: 'free' });
    return { handled: true, response };
  } catch (e) {
    console.warn('[ai-testers/chat-gate] failed closed', { user_id: user.id, error: e instanceof Error ? e.message : String(e) });
    return { handled: true, response: json(503, { error: 'tester_gate_unavailable', message: 'לא ניתן לאמת את מכסת הסוכן כרגע.' }) };
  }
}
