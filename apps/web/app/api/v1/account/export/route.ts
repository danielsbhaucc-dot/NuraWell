import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/api/route-guards';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildUserDataExport } from '@/lib/privacy/export-user-data';
import { assertNotDemoAccessSession } from '@/lib/demo-access/server';
import { requireFreshOrStepUp } from '@/lib/auth/stepup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;

  /** a demo guest must never download the account owner's full (decrypted) health record */
  const demoGate = await assertNotDemoAccessSession(auth.user.id);
  if (!demoGate.ok) {
    return NextResponse.json({ error: demoGate.message }, { status: 403 });
  }

  const rl = await consumeMultiRateLimits(auth.user.id, 'account-export', [
    { limit: 3, windowSeconds: 3600 },
    { limit: 10, windowSeconds: 86400 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const admin = createAdminClient();
  // Full decrypted health record: a stolen session alone must not export it.
  const { data: sess } = await auth.supabase.auth.getSession();
  const gate = await requireFreshOrStepUp(request, admin, auth.user.id, 'account.export', sess.session?.access_token);
  if (!gate.ok) return gate.response;

  const payload = await buildUserDataExport(admin, auth.user.id);
  const filename = `nurawell-data-${auth.user.id.slice(0, 8)}.json`;

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
