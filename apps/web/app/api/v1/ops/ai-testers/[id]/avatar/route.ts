import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTester } from '@/lib/ai-testers/service';
import { clearTesterAvatar, setTesterAvatar } from '@/lib/ai-testers/avatar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type RouteCtx = { params: Promise<{ id: string }> };
const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE });

async function guard(request: Request, ctx: RouteCtx) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [{ limit: 20, windowSeconds: 60 }]);
  if (!rl.ok) return { ok: false as const, response: rateLimitResponse(rl) };
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return { ok: false as const, response: fail(400, 'מזהה לא תקין') };
  const admin = createAdminClient();
  const tester = await getTester(admin, id);
  if (!tester) return { ok: false as const, response: fail(404, 'הסוכן לא נמצא') };
  return { ok: true as const, admin, tester };
}

/** POST multipart `file` (WebP): sets the agent's picture. */
export async function POST(request: Request, ctx: RouteCtx) {
  const g = await guard(request, ctx);
  if (!g.ok) return g.response;
  const file = (await request.formData().catch(() => null))?.get('file');
  if (!(file instanceof File)) return fail(400, 'לא נבחר קובץ');
  const r = await setTesterAvatar(g.admin, g.tester, Buffer.from(await file.arrayBuffer())).catch(() => null);
  if (!r) return fail(500, 'ההעלאה נכשלה');
  if (!r.ok) return fail(r.status, r.error);
  return NextResponse.json(r, { headers: NO_STORE });
}

/** DELETE: back to the letter avatar. */
export async function DELETE(request: Request, ctx: RouteCtx) {
  const g = await guard(request, ctx);
  if (!g.ok) return g.response;
  const r = await clearTesterAvatar(g.admin, g.tester).catch(() => null);
  if (!r?.ok) return fail(500, 'המחיקה נכשלה');
  return NextResponse.json(r, { headers: NO_STORE });
}
