import { NextResponse } from 'next/server';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { pauseAllTesters } from '@/lib/ai-testers/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST: kill switch. Pauses every active agent and signs it out; each can be resumed later. */
export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [{ limit: 10, windowSeconds: 60 }]);
  if (!rl.ok) return rateLimitResponse(rl);
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const { paused, failed } = await pauseAllTesters(createAdminClient());
    if (failed.length) {
      return NextResponse.json({ error: `הושהו ${paused}. ההשהיה לא הושלמה עבור: ${failed.join(', ')}. ייתכן שהם עדיין מחוברים. נסו שוב.`, paused, failed }, { status: 500, headers });
    }
    return NextResponse.json({ ok: true, paused }, { headers });
  } catch (e) {
    console.error('[ops/ai-testers] pause all', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'אף סוכן לא הושהה. נסו שוב.' }, { status: 500, headers });
  }
}
