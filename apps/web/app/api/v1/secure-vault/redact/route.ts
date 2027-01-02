import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { VAULT_KINDS } from '@/lib/secure-vault/crypto';
import { storeVaultItem } from '@/lib/secure-vault/store';
import { scrubVaultValue, vaultMark, vaultValueMatcher } from '@/lib/privacy/vault-redact';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const schema = z.object({ kind: z.enum(VAULT_KINDS), value: z.string().trim().min(4).max(500) });
const noStore = { 'cache-control': 'no-store' };

/**
 * "Move to vault and delete" for a detail the user already sent in chat: stores it in the vault,
 * then removes every copy from chat history, summaries, memories, dossier and vectors.
 * Nothing is deleted unless the value is safely in the vault first.
 */
// skipcq: JS-0067 -- ES module export, not a global
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'secure-vault-redact', [
    { limit: 5, windowSeconds: 60 },
    { limit: 30, windowSeconds: 86_400 },
  ]).catch(() => ({ ok: false as const, limit: 0, remaining: 0, resetAt: Date.now() + 60_000 }));
  if (!rl.ok) return rateLimitResponse(rl);
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = schema.safeParse(raw.value);
  if (!parsed.success || !vaultValueMatcher(parsed.data.value)) return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: noStore });
  const userId = auth.user.id;
  const admin = createAdminClient();

  const saved = await storeVaultItem(admin, userId, parsed.data.kind, parsed.data.value);
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.error === 'vault_unavailable' ? 503 : 500, headers: noStore });

  try {
    const res = await scrubVaultValue(admin, userId, parsed.data.value, parsed.data.kind);
    if (res.messages === 0) {
      // not in this user's chat: keep nothing we were not asked to keep
      // (an item that was already in the vault before this request is the user's — keep it)
      if (!saved.existing) await admin.from('secure_vault_items').delete().eq('user_id', userId).eq('ref', saved.ref);
      return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    }
    if (res.failed.length) console.warn('[secure-vault/redact] partial', { failed: res.failed });
    return NextResponse.json(
      { ref: saved.ref, kind: parsed.data.kind, mark: vaultMark(parsed.data.kind), messages: res.messages, partial: res.failed.length > 0 },
      { headers: noStore }
    );
  } catch {
    // the value is in the vault; the chat copy could not be cleaned. The user can retry.
    console.error('[secure-vault/redact] message scrub failed');
    return NextResponse.json({ error: 'scrub_failed', ref: saved.ref }, { status: 500, headers: noStore });
  }
}
