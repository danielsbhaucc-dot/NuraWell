import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { VAULT_KINDS, vaultChatNotice } from '@/lib/secure-vault/crypto';
import { storeVaultItem } from '@/lib/secure-vault/store';
import { deleteVaultItem, isVaultRef, listVaultItems } from '@/lib/secure-vault/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ kind: z.enum(VAULT_KINDS), value: z.string().trim().min(2).max(500) });
const noStore = { 'cache-control': 'no-store' };
const rlFail = () => ({ ok: false as const, limit: 0, remaining: 0, resetAt: Date.now() + 60_000 });

/** Stores an encrypted value; responds with a reference + type-only chat notice. The value is never logged or returned. */
// skipcq: JS-0067 -- ES module export, not a global
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'secure-vault', [
    { limit: 10, windowSeconds: 60 },
    { limit: 60, windowSeconds: 86_400 },
  ]).catch(rlFail);
  if (!rl.ok) return rateLimitResponse(rl);
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const p = schema.safeParse(raw.value);
  if (!p.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: noStore });
  const saved = await storeVaultItem(createAdminClient(), auth.user.id, p.data.kind, p.data.value);
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.error === 'vault_unavailable' ? 503 : 500, headers: noStore });
  return NextResponse.json({ ref: saved.ref, kind: p.data.kind, notice: vaultChatNotice(p.data.kind) }, { headers: noStore });
}

/** The owner's items: type, label, last 4 digits (cards/bank only) and date. Never ciphertext or value. */
// skipcq: JS-0067 -- ES module export, not a global
export async function GET(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'secure-vault-list', [
    { limit: 30, windowSeconds: 60 },
    { limit: 500, windowSeconds: 86_400 },
  ]).catch(rlFail);
  if (!rl.ok) return rateLimitResponse(rl);
  const items = await listVaultItems(createAdminClient(), auth.user.id);
  if (!items) return NextResponse.json({ error: 'list_failed' }, { status: 500, headers: noStore });
  return NextResponse.json({ items }, { headers: noStore });
}

/** DELETE ?ref=[[VAULT:xxxxxxxx]] — removes one of the owner's items; audited as user_delete. */
// skipcq: JS-0067 -- ES module export, not a global
export async function DELETE(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const rl = await consumeMultiRateLimits(auth.user.id, 'secure-vault-delete', [
    { limit: 10, windowSeconds: 60 },
    { limit: 100, windowSeconds: 86_400 },
  ]).catch(rlFail);
  if (!rl.ok) return rateLimitResponse(rl);
  let ref: string | null = null;
  try { ref = new URL(request.url).searchParams.get('ref'); } catch { ref = null; }
  if (!isVaultRef(ref)) return NextResponse.json({ error: 'Invalid ref' }, { status: 400, headers: noStore });
  const res = await deleteVaultItem(createAdminClient(), auth.user.id, ref);
  if (!res.ok) return NextResponse.json({ error: res.reason }, { status: res.reason === 'not_found' ? 404 : 500, headers: noStore });
  return NextResponse.json({ ok: true }, { headers: noStore });
}
