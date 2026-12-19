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
  const paused = await pauseAllTesters(createAdminClient());
  return NextResponse.json({ ok: true, paused }, { headers: { 'Cache-Control': 'no-store' } });
}
