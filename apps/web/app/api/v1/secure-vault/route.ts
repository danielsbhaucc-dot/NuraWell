import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { VAULT_KINDS, vaultChatNotice } from '@/lib/secure-vault/crypto';
import { storeVaultItem } from '@/lib/secure-vault/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ kind: z.enum(VAULT_KINDS), value: z.string().trim().min(2).max(500) });
const noStore = { 'cache-control': 'no-store' };

/** Stores an encrypted value; responds with a reference + type-only chat notice. The value is never logged or returned. */
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'secure-vault', [
    { limit: 10, windowSeconds: 60 },
    { limit: 60, windowSeconds: 86_400 },
  ]).catch(() => ({ ok: false as const, limit: 0, remaining: 0, resetAt: Date.now() + 60_000 }));
  if (!rl.ok) return rateLimitResponse(rl);
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const p = schema.safeParse(raw.value);
  if (!p.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: noStore });
  const saved = await storeVaultItem(createAdminClient(), auth.user.id, p.data.kind, p.data.value);
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.error === 'vault_unavailable' ? 503 : 500, headers: noStore });
  return NextResponse.json({ ref: saved.ref, kind: p.data.kind, notice: vaultChatNotice(p.data.kind) }, { headers: noStore });
}
