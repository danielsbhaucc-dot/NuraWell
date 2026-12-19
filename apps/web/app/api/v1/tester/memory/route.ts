import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/api/route-guards';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { readJsonBody } from '@/lib/api/json-request';
import { createAdminClient } from '@/lib/supabase/admin';
import { saveAgentMemory, testerForUser } from '@/lib/ai-testers/service';
import { agentMemorySchema } from '@/lib/ai-testers/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** PUT: the agent replaces its memory notebook (what it must remember on its next visit). */
export async function PUT(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'ai-tester-memory', [
    { limit: 10, windowSeconds: 60 },
    { limit: 100, windowSeconds: 86_400 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const admin = createAdminClient();
  const tester = await testerForUser(admin, auth.user.id);
  if (!tester) return NextResponse.json({ error: 'not_a_tester' }, { status: 404, headers: NO_STORE });
  if (tester.status !== 'active') return NextResponse.json({ error: 'tester_inactive' }, { status: 403, headers: NO_STORE });

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = agentMemorySchema.safeParse(raw.value);
  if (!parsed.success) return NextResponse.json({ error: 'memory_too_long' }, { status: 400, headers: NO_STORE });

  const ok = await saveAgentMemory(admin, tester, parsed.data.memory);
  return ok
    ? NextResponse.json({ ok: true }, { headers: NO_STORE })
    : NextResponse.json({ error: 'save_failed' }, { status: 500, headers: NO_STORE });
}
