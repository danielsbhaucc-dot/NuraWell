import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { agentReportSchema, createTesterSchema, daysLeft, patchTesterSchema } from '@/lib/ai-testers/validation';
import { testerChatGate } from '@/lib/ai-testers/chat-gate';
import { scheduledTaskPrompt } from '@/lib/ai-testers/prompt';
import { aiTesterEmailDomain, outboundAllowed } from '@/lib/env/deploy-env';
import { isDemoLinkUsable } from '@/lib/demo-access/claim';
import type { DemoAccessLinkRow } from '@/lib/demo-access/types';

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));

describe('ai tester validation', () => {
  it('fills safe defaults for a new agent', () => {
    const v = createTesterSchema.parse({ name: ' Grok ' });
    expect(v).toMatchObject({ name: 'Grok', persona: '', days: 30, daily_message_cap: 40, monthly_budget_usd: 3 });
  });
  it('caps the period and the daily messages', () => {
    expect(createTesterSchema.safeParse({ name: 'x', days: 181 }).success).toBe(false);
    expect(createTesterSchema.safeParse({ name: 'x', daily_message_cap: 501 }).success).toBe(false);
  });
  it('accepts only same-origin app paths on a report', () => {
    expect(agentReportSchema.parse({ body: 'b', page_path: '' }).page_path).toBeNull();
    expect(agentReportSchema.parse({ body: 'b', page_path: '/journey' }).page_path).toBe('/journey');
    expect(agentReportSchema.safeParse({ body: 'b', page_path: '//evil.example' }).success).toBe(false);
    expect(agentReportSchema.safeParse({ body: 'b', page_path: 'https://evil.example' }).success).toBe(false);
    expect(agentReportSchema.safeParse({ body: '   ' }).success).toBe(false);
  });
  it('knows the ops actions', () => {
    expect(patchTesterSchema.safeParse({ action: 'pause' }).success).toBe(true);
    expect(patchTesterSchema.safeParse({ action: 'delete_everything' }).success).toBe(false);
  });
  it('counts days left, never negative', () => {
    const now = Date.UTC(2026, 0, 1);
    expect(daysLeft(new Date(now + 36 * 3_600_000).toISOString(), now)).toBe(2);
    expect(daysLeft(new Date(now - 1000).toISOString(), now)).toBe(0);
  });
});

describe('tester accounts are never mailed', () => {
  it('blocks the tester domain even in production', () => {
    const env = { VERCEL_ENV: 'production' } as NodeJS.ProcessEnv;
    expect(outboundAllowed(`grok-1a2b@${aiTesterEmailDomain(env)}`, env)).toBe(false);
    expect(outboundAllowed('someone@example.com', env)).toBe(true);
  });
  it('follows AI_TESTER_EMAIL_DOMAIN', () => {
    const env = { VERCEL_ENV: 'production', AI_TESTER_EMAIL_DOMAIN: '@Testers.Example.com' } as NodeJS.ProcessEnv;
    expect(aiTesterEmailDomain(env)).toBe('testers.example.com');
    expect(outboundAllowed('a@testers.example.com', env)).toBe(false);
  });
});

describe('demo link pause', () => {
  it('a paused link refuses claims', () => {
    const link = { revoked_at: null, paused_at: '2026-12-19T10:00:00Z', expires_at: '2999-01-01T00:00:00Z', max_claims: null, claim_count: 0 } as unknown as DemoAccessLinkRow;
    expect(isDemoLinkUsable(link)).toMatch(/מושהית/);
    expect(isDemoLinkUsable({ ...link, paused_at: null })).toBeNull();
  });
});

describe('scheduled task prompt', () => {
  it('carries the link, the name and the stop rule', () => {
    const p = scheduledTaskPrompt({ name: 'Grok', url: 'https://app.example/demo/tok', days: 30 });
    expect(p).toContain('https://app.example/demo/tok');
    expect(p).toContain('"Grok"');
    expect(p).toContain('עצור');
  });
});

function fakeAdmin(row: unknown, rpc: { data?: unknown; error?: { message: string } | null }) {
  const calls = { rpc: vi.fn(async () => ({ data: rpc.data ?? null, error: rpc.error ?? null })) };
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: row, error: null }) };
  const admin = { from: () => chain, rpc: calls.rpc } as unknown as SupabaseClient;
  return { admin, calls };
}

describe('tester chat gate', () => {
  const active = { status: 'active', daily_message_cap: 5, monthly_budget_usd: '2.00', ends_at: '2999-01-01T00:00:00Z' };
  const tester = { id: 'u1', app_metadata: { ai_tester: true } };

  it('never touches the DB for an ordinary user', async () => {
    const factory = vi.fn();
    expect(await testerChatGate(factory, { id: 'u1', app_metadata: {} })).toEqual({ handled: false });
    expect(factory).not.toHaveBeenCalled();
  });
  it('lets an active tester through and counts the message against its own cap', async () => {
    const { admin, calls } = fakeAdmin(active, { data: [{ allowed: true, reason: null, used: 1 }] });
    expect(await testerChatGate(() => admin, tester)).toEqual({ handled: true, response: null });
    expect(calls.rpc).toHaveBeenCalledWith('chat_entitlement_consume', expect.objectContaining({ p_user: 'u1', p_daily_limit: 5, p_budget_usd: 2 }));
  });
  it('refuses a paused tester', async () => {
    const { admin } = fakeAdmin({ ...active, status: 'paused' }, {});
    const g = await testerChatGate(() => admin, tester);
    expect(g.handled && g.response?.status).toBe(403);
  });
  it('refuses over the daily cap with the plan-limit shape', async () => {
    const { admin } = fakeAdmin(active, { data: [{ allowed: false, reason: 'daily_limit', used: 5 }] });
    const g = await testerChatGate(() => admin, tester);
    expect(g.handled && g.response?.status).toBe(402);
    if (g.handled && g.response) expect(await g.response.json()).toMatchObject({ error: 'plan_limit', reason: 'daily_limit', limit: 5 });
  });
  it('fails closed on an infra error', async () => {
    const { admin } = fakeAdmin(active, { error: { message: 'boom' } });
    const g = await testerChatGate(() => admin, tester);
    expect(g.handled && g.response?.status).toBe(503);
  });
  it('falls back to plan rules when the flag has no tester row', async () => {
    const { admin } = fakeAdmin(null, {});
    expect(await testerChatGate(() => admin, tester)).toEqual({ handled: false });
  });
});
