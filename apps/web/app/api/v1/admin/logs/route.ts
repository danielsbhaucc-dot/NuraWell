import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildFeed, forwardIssue, isLogRange, listIssues, setIssueStatus } from '@/lib/logging/feed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;

const noStore = { headers: { 'Cache-Control': 'no-store' } };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, ...noStore });

const fp = z.string().regex(/^[0-9a-f]{16}$/);
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('error_status'), fp, status: z.enum(['new', 'in_progress', 'resolved']) }),
  z.object({ action: z.literal('forward'), fp }),
]);

async function guard(request: Request) {
  const auth = await requireOpsApiAdmin(request); // also writes the audit row
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  return rl.ok ? null : rateLimitResponse(rl);
}

/** The feed's range and page cursor from the address, or null when they are not valid. */
function feedQuery(params: URLSearchParams) {
  const range = params.get('range') ?? '24h';
  const before = params.get('before');
  if (!isLogRange(range) || (before !== null && Number.isNaN(Date.parse(before)))) return null;
  return { range, before: before ? new Date(before).toISOString() : undefined };
}

/** GET ?range=1h|24h|7d|30d → activity feed · GET ?view=errors → grouped errors. Always redacted. */
export async function GET(request: Request) {
  const denied = await guard(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const query = feedQuery(params);
  if (!query) return fail('טווח לא תקין', 400);
  try {
    const db = createAdminClient();
    if (params.get('view') === 'errors') return NextResponse.json({ issues: await listIssues(db) }, noStore);
    return NextResponse.json(await buildFeed(db, query.range, query.before), noStore);
  } catch (e) {
    console.error('[admin/logs GET]', e instanceof Error ? e.message : e);
    return fail('טעינת היומן נכשלה', 500);
  }
}

/** POST { action: 'error_status', fp, status } | { action: 'forward', fp } */
export async function POST(request: Request) {
  const denied = await guard(request);
  if (denied) return denied;
  const body = await readJsonBody(request, { maxBytes: 2048 });
  if (!body.ok) return body.response;
  const parsed = Body.safeParse(body.value);
  if (!parsed.success) return fail('הבקשה לא תקינה', 400);
  try {
    const db = createAdminClient();
    if (parsed.data.action === 'error_status') {
      await setIssueStatus(db, parsed.data.fp, parsed.data.status);
      return NextResponse.json({ ok: true }, noStore);
    }
    const sent = await forwardIssue(db, parsed.data.fp);
    return sent ? NextResponse.json({ ok: true, already: sent.already }, noStore) : fail('השגיאה כבר לא מופיעה ביומן של השבוע האחרון', 404);
  } catch (e) {
    console.error('[admin/logs POST]', e instanceof Error ? e.message : e);
    return fail('השמירה נכשלה. אפשר לנסות שוב.', 500);
  }
}
