import { NextResponse } from 'next/server';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildChatRoutingReport } from '@/lib/admin/chat-routing-report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/admin/chat-routing?days=7 — Almog lanes, writers, latency and cost per turn (no user data). */
// skipcq: JS-0067 -- ES module export, not a global
export async function GET(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);
  const days = Math.min(90, Math.max(1, Number.parseInt(new URL(request.url).searchParams.get('days') ?? '7', 10) || 7));
  try {
    const report = await buildChatRoutingReport(createAdminClient(), days);
    return NextResponse.json(report, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'שגיאה בטעינת נתוני הניתוב' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
