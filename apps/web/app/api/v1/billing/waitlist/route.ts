import { userWriteRateLimit } from '@/lib/api/rate-limit';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

// Paid catalog ids (lib/billing/catalog.ts) + the minutes add-on; matches the plan_waitlist check constraint.
const Body = z.object({ plan: z.enum(['basic', 'whatsapp', 'premium', 'extra_minutes']), interval: z.enum(['monthly', 'annual']).default('monthly') });

/** Join the waitlist for a plan (no payment): what /pricing offers while purchase is "בקרוב". Idempotent per user+plan. */
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const limited = await userWriteRateLimit(auth.user.id, 'billing-waitlist-write', [{ limit: 10, windowSeconds: 60 }, { limit: 100, windowSeconds: 86_400 }]);
  if (limited) return limited;
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const p = Body.safeParse(raw.value);
  if (!p.success) return NextResponse.json({ error: 'invalid' }, { status: 400 });
  const { error } = await createAdminClient()
    .from('plan_waitlist')
    .upsert({ user_id: auth.user.id, plan: p.data.plan, billing_interval: p.data.interval }, { onConflict: 'user_id,plan' });
  if (error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
