import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/api/route-guards';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { readJsonBody } from '@/lib/api/json-request';
import { createAdminClient } from '@/lib/supabase/admin';
import { addMessage, testerForUser } from '@/lib/ai-testers/service';
import { agentReportSchema } from '@/lib/ai-testers/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** POST: an AI tester agent files a report (bug / ux / idea / praise / daily summary / message) for staff. */
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'ai-tester-report', [
    { limit: 10, windowSeconds: 60 },
    { limit: 60, windowSeconds: 86_400 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const admin = createAdminClient();
  const tester = await testerForUser(admin, auth.user.id);
  if (!tester) return NextResponse.json({ error: 'not_a_tester' }, { status: 404, headers: NO_STORE });
  if (tester.status !== 'active') return NextResponse.json({ error: 'tester_inactive' }, { status: 403, headers: NO_STORE });

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = agentReportSchema.safeParse(raw.value);
  if (!parsed.success) return NextResponse.json({ error: 'invalid_report' }, { status: 400, headers: NO_STORE });

  const ok = await addMessage(admin, tester.id, { direction: 'from_agent', ...parsed.data });
  return ok
    ? NextResponse.json({ ok: true }, { headers: NO_STORE })
    : NextResponse.json({ error: 'save_failed' }, { status: 500, headers: NO_STORE });
}
