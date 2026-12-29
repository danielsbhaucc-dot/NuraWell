/**
 * AI tester agents (Ops → סוכני AI). An AI agent with a scheduled task (Grok, ChatGPT, Claude, ...) plays a
 * customer for a set period: it gets its own ordinary customer account and a long-lived demo link that lands on
 * /tester, where it reads staff messages and its own memory, and files reports.
 *
 * Cost: no model is called here. The thread and the memory are plain rows; the only AI spend is the agent's own
 * use of the product (Almog chat), capped per agent in ./chat-gate.ts.
 */
import { avatarsFor } from './avatar';
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createDemoAccessLink } from '@/lib/demo-access/create';
import { killDeadDemoAuthSessions, revokeDemoSessionsForLink } from '@/lib/demo-access/claim';
import { aiTesterEmailDomain } from '@/lib/env/deploy-env';
import { israelDay, israelMonthStart } from '@/lib/module-api/billing/lib-billing-entitlements';
import type { CreateTesterInput, PatchTesterInput, TesterReportKind } from './validation';

export const TESTER_LANDING_PATH = '/tester';

export type TesterStatus = 'active' | 'paused' | 'ended';

export type TesterRow = {
  id: string;
  name: string;
  persona: string;
  user_id: string;
  link_id: string | null;
  status: TesterStatus;
  daily_message_cap: number;
  monthly_budget_usd: number;
  memory: string;
  memory_updated_at: string | null;
  last_seen_at: string | null;
  ends_at: string;
  created_at: string;
};

export type TesterMessage = {
  id: string;
  direction: 'to_agent' | 'from_agent';
  kind: TesterReportKind;
  body: string;
  page_path: string | null;
  created_at: string;
  read_at: string | null;
};

export type TesterSummary = TesterRow & {
  link: { last_claimed_at: string | null; claim_count: number; expires_at: string; paused: boolean; revoked: boolean } | null;
  unread_reports: number;
  total_reports: number;
  messages_today: number;
  spend_month_usd: number | null;
  avatar_url: string | null;
};

type Fail = { ok: false; status: number; error: string };

const TESTER_COLS =
  'id, name, persona, user_id, link_id, status, daily_message_cap, monthly_budget_usd, memory, memory_updated_at, last_seen_at, ends_at, created_at';
const MESSAGE_COLS = 'id, direction, kind, body, page_path, created_at, read_at';

// The generated DB types do not know these tables yet (same pattern as lib/demo-access).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = (admin: SupabaseClient): any => admin;

function asTester(row: unknown): TesterRow {
  const r = row as TesterRow;
  return { ...r, monthly_budget_usd: Number(r.monthly_budget_usd) };
}

/** Local part of the tester's address: ascii slug of the name + random suffix (names may be Hebrew). */
export function testerEmailLocal(name: string, rand = randomBytes(4).toString('hex')): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return `${slug || 'agent'}-${rand}`;
}

async function issueLink(admin: SupabaseClient, tester: Pick<TesterRow, 'user_id' | 'name' | 'ends_at'>, createdBy: string) {
  const ttl = Math.max(15, Math.floor((new Date(tester.ends_at).getTime() - Date.now()) / 60_000));
  const link = await createDemoAccessLink(admin, {
    target_user_id: tester.user_id,
    reason: `סוכן AI לבדיקות: ${tester.name}`,
    guest_name: tester.name,
    ttl_minutes: ttl,
    created_by: createdBy,
  });
  if (!link.ok) return link;
  const { error } = await db(admin).from('demo_access_links').update({ landing_path: TESTER_LANDING_PATH }).eq('id', link.id);
  if (error) {
    await revokeDemoSessionsForLink(link.id);
    return { ok: false as const, status: 500, error: 'יצירת הקישור נכשלה.' };
  }
  return link;
}

export async function createTester(
  admin: SupabaseClient,
  input: CreateTesterInput,
  createdBy: string,
): Promise<{ ok: true; tester: TesterRow; url: string } | Fail> {
  const email = `${testerEmailLocal(input.name)}@${aiTesterEmailDomain()}`;
  const { data: created, error: userErr } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: { ai_tester: true },
  });
  if (userErr || !created?.user) {
    console.error('[ai-testers] createUser', userErr?.message);
    return { ok: false, status: 500, error: `יצירת חשבון הבודק נכשלה${userErr?.message ? `: ${userErr.message}` : '.'}` };
  }
  const userId = created.user.id;
  const endsAt = new Date(Date.now() + input.days * 86_400_000).toISOString();

  const cleanup = async () => {
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
  };

  const link = await issueLink(admin, { user_id: userId, name: input.name, ends_at: endsAt }, createdBy);
  if (!link.ok) {
    await cleanup();
    return link;
  }

  const { data, error } = await db(admin)
    .from('ai_testers')
    .insert({
      name: input.name,
      persona: input.persona,
      user_id: userId,
      link_id: link.id,
      daily_message_cap: input.daily_message_cap,
      monthly_budget_usd: input.monthly_budget_usd,
      ends_at: endsAt,
      created_by: createdBy,
    })
    .select(TESTER_COLS)
    .single();
  if (error || !data) {
    console.error('[ai-testers] insert', error?.message);
    await revokeDemoSessionsForLink(link.id);
    await cleanup();
    return { ok: false, status: 500, error: 'שמירת הסוכן נכשלה.' };
  }
  return { ok: true, tester: asTester(data), url: link.demo_url };
}

export async function getTester(admin: SupabaseClient, id: string): Promise<TesterRow | null> {
  const { data } = await db(admin).from('ai_testers').select(TESTER_COLS).eq('id', id).maybeSingle();
  return data ? asTester(data) : null;
}

export async function listTesters(admin: SupabaseClient, now = new Date()): Promise<TesterSummary[]> {
  const { data, error } = await db(admin).from('ai_testers').select(TESTER_COLS).order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as unknown[]).map(asTester);
  const day = israelDay(now);
  const monthStart = israelMonthStart(now).toISOString();
  const avatars = await avatarsFor(admin, rows.map((t) => t.user_id));
  return Promise.all(
    rows.map(async (t) => {
      const [link, unread, total, usage, spend] = await Promise.all([
        t.link_id
          ? db(admin).from('demo_access_links').select('last_claimed_at, claim_count, expires_at, paused_at, revoked_at').eq('id', t.link_id).maybeSingle()
          : Promise.resolve({ data: null }),
        db(admin).from('ai_tester_messages').select('id', { count: 'exact', head: true }).eq('tester_id', t.id).eq('direction', 'from_agent').is('read_at', null),
        db(admin).from('ai_tester_messages').select('id', { count: 'exact', head: true }).eq('tester_id', t.id).eq('direction', 'from_agent'),
        db(admin).from('ai_chat_daily_usage').select('messages').eq('user_id', t.user_id).eq('day', day).maybeSingle(),
        db(admin).rpc('ai_spend_since_usd', { p_user: t.user_id, p_since: monthStart }),
      ]);
      const l = link.data as { last_claimed_at: string | null; claim_count: number; expires_at: string; paused_at: string | null; revoked_at: string | null } | null;
      const spendRaw = Number(Array.isArray(spend.data) ? spend.data[0] : spend.data);
      return {
        ...t,
        link: l ? { last_claimed_at: l.last_claimed_at, claim_count: l.claim_count, expires_at: l.expires_at, paused: Boolean(l.paused_at), revoked: Boolean(l.revoked_at) } : null,
        unread_reports: unread.count ?? 0,
        total_reports: total.count ?? 0,
        messages_today: Number(usage.data?.messages ?? 0),
        spend_month_usd: spend.error || !Number.isFinite(spendRaw) ? null : spendRaw,
        avatar_url: avatars.get(t.user_id) ?? null,
      };
    }),
  );
}

/** Supabase reports failures in `error` instead of throwing. A stop action must never look done when it isn't. */
async function must<T extends { error: { message: string } | null }>(step: string, q: PromiseLike<T>): Promise<T> {
  const r = await q;
  if (r.error) throw new Error(`${step}: ${r.error.message}`);
  return r;
}

const failed = (what: string, e: unknown, error: string): Fail => {
  console.error('[ai-testers]', what, e instanceof Error ? e.message : e);
  return { ok: false, status: 500, error };
};

/** Ends every open session of a link (the agent is signed out) without revoking it. */
async function disconnectLink(admin: SupabaseClient, linkId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await must('sessions', db(admin).from('demo_access_sessions').update({ revoked_at: nowIso }).eq('link_id', linkId).is('revoked_at', null));
  const { data } = await must<{ data: { session_epoch: number } | null; error: { message: string } | null }>(
    'epoch read',
    db(admin).from('demo_access_links').select('session_epoch').eq('id', linkId).maybeSingle(),
  );
  await must(
    'epoch',
    db(admin)
      .from('demo_access_links')
      .update({ session_epoch: Number(data?.session_epoch ?? 1) + 1, updated_at: nowIso })
      .eq('id', linkId),
  );
  await killDeadDemoAuthSessions(linkId);
}

/** Throws when any step fails (the agent may still be running). The status changes last, so the card still offers a retry. */
async function setPaused(admin: SupabaseClient, t: TesterRow, paused: boolean): Promise<void> {
  const nowIso = new Date().toISOString();
  if (t.link_id) {
    await must('link', db(admin).from('demo_access_links').update({ paused_at: paused ? nowIso : null, updated_at: nowIso }).eq('id', t.link_id));
    if (paused) await disconnectLink(admin, t.link_id);
  }
  await must('status', db(admin).from('ai_testers').update({ status: paused ? 'paused' : 'active', updated_at: nowIso }).eq('id', t.id));
}

/** revokeDemoSessionsForLink reports no errors, so check that the link is really closed. */
async function revokeLink(admin: SupabaseClient, linkId: string): Promise<void> {
  await revokeDemoSessionsForLink(linkId);
  const { data } = await must<{ data: { revoked_at: string | null } | null; error: { message: string } | null }>(
    'revoke check',
    db(admin).from('demo_access_links').select('revoked_at').eq('id', linkId).maybeSingle(),
  );
  if (data && !data.revoked_at) throw new Error('link still open');
}

/**
 * Kill switch: pauses every active agent and signs them out. One failure does not stop the rest;
 * `failed` holds the names that may still be running. Throws when the list itself can't be read.
 */
export async function pauseAllTesters(admin: SupabaseClient): Promise<{ paused: number; failed: string[] }> {
  const { data } = await must<{ data: unknown[] | null; error: { message: string } | null }>(
    'list',
    db(admin).from('ai_testers').select(TESTER_COLS).eq('status', 'active'),
  );
  const rows = (data ?? []).map(asTester);
  const notPaused: string[] = [];
  for (const t of rows) {
    try {
      await setPaused(admin, t, true);
    } catch (e) {
      console.error('[ai-testers] pause all', t.id, e instanceof Error ? e.message : e);
      notPaused.push(t.name);
    }
  }
  return { paused: rows.length - notPaused.length, failed: notPaused };
}

export async function patchTester(
  admin: SupabaseClient,
  t: TesterRow,
  input: PatchTesterInput,
  actorId: string,
): Promise<{ ok: true; url?: string } | Fail> {
  const nowIso = new Date().toISOString();
  switch (input.action) {
    case 'pause':
      if (t.status === 'ended') return { ok: false, status: 409, error: 'הסוכן כבר הסתיים.' };
      try {
        await setPaused(admin, t, true);
      } catch (e) {
        return failed('pause', e, 'ההשהיה לא הושלמה. ייתכן שהסוכן עדיין מחובר. נסו שוב.');
      }
      return { ok: true };
    case 'resume':
      if (t.status === 'ended') return { ok: false, status: 409, error: 'הסוכן הסתיים. פתחו קישור חדש כדי להחזיר אותו.' };
      try {
        await setPaused(admin, t, false);
      } catch (e) {
        return failed('resume', e, 'ההפעלה לא הושלמה. נסו שוב.');
      }
      return { ok: true };
    case 'end':
      try {
        if (t.link_id) await revokeLink(admin, t.link_id);
        await must('end', db(admin).from('ai_testers').update({ status: 'ended', updated_at: nowIso }).eq('id', t.id));
      } catch (e) {
        return failed('end', e, 'הסיום לא הושלם. ייתכן שהסוכן עדיין מחובר. נסו שוב.');
      }
      return { ok: true };
    case 'new_link': {
      if (new Date(t.ends_at).getTime() <= Date.now()) return { ok: false, status: 409, error: 'התקופה הסתיימה. האריכו אותה קודם.' };
      try {
        if (t.link_id) await revokeLink(admin, t.link_id);
      } catch (e) {
        return failed('new_link', e, 'הקישור הקודם לא בוטל, ולכן לא הונפק חדש. נסו שוב.');
      }
      const link = await issueLink(admin, t, actorId);
      if (!link.ok) return link;
      const { error } = await db(admin).from('ai_testers').update({ link_id: link.id, status: 'active', updated_at: nowIso }).eq('id', t.id);
      if (error) {
        // an open link that no card points to could not be stopped from here
        await revokeDemoSessionsForLink(link.id);
        return failed('new_link', error.message, 'הקישור החדש לא נשמר ובוטל. נסו שוב.');
      }
      return { ok: true, url: link.demo_url };
    }
    case 'mark_read': {
      const { error } = await db(admin).from('ai_tester_messages').update({ read_at: nowIso }).eq('tester_id', t.id).eq('direction', 'from_agent').is('read_at', null);
      return error ? failed('mark_read', error.message, 'סימון הדיווחים כנקראו נכשל.') : { ok: true };
    }
    case 'update': {
      const patch: Record<string, unknown> = { updated_at: nowIso };
      if (input.persona !== undefined) patch.persona = input.persona;
      if (input.daily_message_cap !== undefined) patch.daily_message_cap = input.daily_message_cap;
      if (input.monthly_budget_usd !== undefined) patch.monthly_budget_usd = input.monthly_budget_usd;
      if (input.extend_days !== undefined) {
        const base = Math.max(Date.now(), new Date(t.ends_at).getTime());
        patch.ends_at = new Date(base + input.extend_days * 86_400_000).toISOString();
      }
      const { error } = await db(admin).from('ai_testers').update(patch).eq('id', t.id);
      if (error) return { ok: false, status: 500, error: 'העדכון נכשל.' };
      if (patch.ends_at && t.link_id && t.status !== 'ended') {
        const { error: linkErr } = await db(admin).from('demo_access_links').update({ expires_at: patch.ends_at, updated_at: nowIso }).eq('id', t.link_id).is('revoked_at', null);
        if (linkErr) return failed('extend link', linkErr.message, 'התקופה הוארכה, אבל תוקף הקישור לא עודכן. הנפיקו קישור חדש.');
      }
      return { ok: true };
    }
  }
}

export async function readThread(admin: SupabaseClient, testerId: string, limit = 100): Promise<TesterMessage[]> {
  const { data, error } = await db(admin)
    .from('ai_tester_messages')
    .select(MESSAGE_COLS)
    .eq('tester_id', testerId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as TesterMessage[]).reverse();
}

export async function addMessage(
  admin: SupabaseClient,
  testerId: string,
  msg: { direction: TesterMessage['direction']; kind?: TesterReportKind; body: string; page_path?: string | null },
): Promise<boolean> {
  const { error } = await db(admin).from('ai_tester_messages').insert({
    tester_id: testerId,
    direction: msg.direction,
    kind: msg.kind ?? 'message',
    body: msg.body,
    page_path: msg.page_path ?? null,
  });
  if (error) console.error('[ai-testers] message insert', error.message);
  return !error;
}

// ---------------------------------------------------------------------------------------------------------------
// The agent's side (/tester). The caller has already verified the session; these look up by the session user.
// ---------------------------------------------------------------------------------------------------------------

export async function testerForUser(admin: SupabaseClient, userId: string): Promise<TesterRow | null> {
  const { data } = await db(admin).from('ai_testers').select(TESTER_COLS).eq('user_id', userId).maybeSingle();
  return data ? asTester(data) : null;
}

/** Everything the /tester page shows. Staff messages are marked read once shown. */
export async function loadAgentView(admin: SupabaseClient, t: TesterRow): Promise<{ thread: TesterMessage[]; newFromStaff: number }> {
  const thread = await readThread(admin, t.id, 60).catch(() => [] as TesterMessage[]); // the agent's page still opens
  const unread = thread.filter((m) => m.direction === 'to_agent' && !m.read_at);
  const nowIso = new Date().toISOString();
  await Promise.all([
    unread.length
      ? db(admin).from('ai_tester_messages').update({ read_at: nowIso }).in('id', unread.map((m) => m.id))
      : Promise.resolve(),
    db(admin).from('ai_testers').update({ last_seen_at: nowIso }).eq('id', t.id),
  ]);
  return { thread, newFromStaff: unread.length };
}

export async function saveAgentMemory(admin: SupabaseClient, t: TesterRow, memory: string): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const { error } = await db(admin)
    .from('ai_testers')
    .update({ memory, memory_updated_at: nowIso, last_seen_at: nowIso })
    .eq('id', t.id);
  return !error;
}
