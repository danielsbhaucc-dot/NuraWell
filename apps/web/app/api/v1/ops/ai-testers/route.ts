import { NextResponse } from 'next/server';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { readJsonBody } from '@/lib/api/json-request';
import { createAdminClient } from '@/lib/supabase/admin';
import { createTester, listTesters } from '@/lib/ai-testers/service';
import { createTesterSchema } from '@/lib/ai-testers/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const NO_STORE = { 'Cache-Control': 'no-store' };

/** GET: every AI tester agent with activity, unread reports, today's messages and this month's AI spend. */
export async function GET(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [{ limit: 120, windowSeconds: 60 }]);
  if (!rl.ok) return rateLimitResponse(rl);
  try {
    return NextResponse.json({ testers: await listTesters(createAdminClient()) }, { headers: NO_STORE });
  } catch (e) {
    console.error('[ops/ai-testers] list', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'טעינת הסוכנים נכשלה.' }, { status: 500, headers: NO_STORE });
  }
}

/** POST: open access for a new agent. The link is returned once (only its hash is stored). */
export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 10, windowSeconds: 60 },
    { limit: 60, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = createTesterSchema.safeParse(raw.value);
  if (!parsed.success) return NextResponse.json({ error: 'נתונים לא תקינים.' }, { status: 400, headers: NO_STORE });

  const r = await createTester(createAdminClient(), parsed.data, auth.user.id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE });
  return NextResponse.json({ tester: r.tester, url: r.url }, { headers: NO_STORE });
}
