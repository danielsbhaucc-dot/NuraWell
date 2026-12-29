import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { auditPublished } from '@/lib/module-api/journey/lib-journey-content-audit';
import { askModels } from '@/lib/module-api/journey/lib-journey-content-engine-llm';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const bodySchema = z.object({
  kind: z.enum(['steps', 'chapters', 'guides']),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(15).default(15),
}).strict();

/** Checks published content for anything that could cause a claim, harm or embarrassment. Changes nothing. */
export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'content-audit', [
    { limit: 6, windowSeconds: 60 },
    { limit: 40, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = bodySchema.safeParse(raw.value);
  if (!parsed.success) return NextResponse.json({ error: 'בקשה לא תקינה' }, { status: 400 });

  try {
    return NextResponse.json(await auditPublished(createAdminClient(), parsed.data.kind, parsed.data, askModels));
  } catch (error) {
    console.error('[content-audit]', error);
    return NextResponse.json({ error: 'הבדיקה לא הושלמה, ולכן שום תוכן לא סומן כתקין' }, { status: 502 });
  }
}
