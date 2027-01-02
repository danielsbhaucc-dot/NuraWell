import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { readJsonBody } from '@/lib/api/json-request';
import { createAdminClient } from '@/lib/supabase/admin';
import { addMessage, getTester, patchTester, readThread } from '@/lib/ai-testers/service';
import { patchTesterSchema, staffMessageSchema } from '@/lib/ai-testers/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type RouteCtx = { params: Promise<{ id: string }> };
const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE });

async function guard(request: Request, ctx: RouteCtx, limit: number) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [{ limit, windowSeconds: 60 }]);
  if (!rl.ok) return { ok: false as const, response: rateLimitResponse(rl) };
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return { ok: false as const, response: fail(400, 'מזהה לא תקין') };
  const admin = createAdminClient();
  const tester = await getTester(admin, id);
  if (!tester) return { ok: false as const, response: fail(404, 'הסוכן לא נמצא') };
  return { ok: true as const, admin, tester, actorId: auth.user.id };
}

/** GET: the tester with its thread and memory. */
export async function GET(request: Request, ctx: RouteCtx) {
  const g = await guard(request, ctx, 120);
  if (!g.ok) return g.response;
  try {
    const thread = await readThread(g.admin, g.tester.id);
    return NextResponse.json({ tester: g.tester, thread }, { headers: NO_STORE });
  } catch (e) {
    console.error('[ops/ai-testers] thread', e instanceof Error ? e.message : e);
    return fail(500, 'השיחה לא נטענה.');
  }
}

/** PATCH: pause / resume / end / new_link / mark_read / update. */
export async function PATCH(request: Request, ctx: RouteCtx) {
  const g = await guard(request, ctx, 60);
  if (!g.ok) return g.response;
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = patchTesterSchema.safeParse(raw.value);
  if (!parsed.success) return fail(400, 'פעולה לא תקינה');
  const r = await patchTester(g.admin, g.tester, parsed.data, g.actorId);
  if (!r.ok) return fail(r.status, r.error);
  return NextResponse.json(r, { headers: NO_STORE });
}

/** POST: a message from staff to the agent (shown on its next visit to /tester). */
export async function POST(request: Request, ctx: RouteCtx) {
  const g = await guard(request, ctx, 60);
  if (!g.ok) return g.response;
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = staffMessageSchema.safeParse(raw.value);
  if (!parsed.success) return fail(400, 'הודעה לא תקינה');
  const ok = await addMessage(g.admin, g.tester.id, { direction: 'to_agent', body: parsed.data.body });
  return ok ? NextResponse.json({ ok: true }, { headers: NO_STORE }) : fail(500, 'השליחה נכשלה');
}
