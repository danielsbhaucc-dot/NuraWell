import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { isVaultRef, revealVaultItem } from '@/lib/secure-vault/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ ref: z.string().max(40).refine(isVaultRef) });
const noStore = { 'cache-control': 'no-store, private', pragma: 'no-cache' };

/**
 * Shows the owner one of their own vault values (decrypted with AAD = their user id).
 * Strictly rate limited, audited as user_reveal (never the value), never cached, never logged.
 */
// skipcq: JS-0067 -- ES module export, not a global
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'secure-vault-reveal', [
    { limit: 5, windowSeconds: 60 },
    { limit: 30, windowSeconds: 86_400 },
  ]).catch(() => ({ ok: false as const, limit: 0, remaining: 0, resetAt: Date.now() + 60_000 }));
  if (!rl.ok) return rateLimitResponse(rl);
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = schema.safeParse(raw.value);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: noStore });
  const res = await revealVaultItem(createAdminClient(), auth.user.id, parsed.data.ref);
  if (!res.ok) return NextResponse.json({ error: res.reason }, { status: res.reason === 'not_found' ? 404 : 500, headers: noStore });
  return NextResponse.json({ value: res.value }, { headers: noStore });
}
