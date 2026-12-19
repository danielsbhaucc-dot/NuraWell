import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptVault } from './crypto';
import { VAULT_KINDS, VAULT_KIND_LABEL, type VaultKind } from './crypto-labels';
import { VAULT_REF_RE } from './resolver';

/** What the owner may see about an item without revealing it. Never ciphertext / iv / tag / value. */
export type VaultItemMeta = { ref: string; kind: VaultKind; label: string; last4: string | null; created_at: string };

const asKind = (k: unknown): VaultKind => (VAULT_KINDS as readonly string[]).includes(String(k)) ? (k as VaultKind) : 'other';

export const isVaultRef = (ref: unknown): ref is string => typeof ref === 'string' && VAULT_REF_RE.test(ref);

/** Explicit allowlist of fields — adding a column to the select can never leak it to the client. */
// skipcq: JS-0067 -- ES module export, not a global
export function toVaultItemMeta(row: Record<string, unknown>): VaultItemMeta {
  const kind = asKind(row.kind);
  return {
    ref: String(row.ref),
    kind,
    label: VAULT_KIND_LABEL[kind],
    last4: typeof row.last4 === 'string' && /^\d{4}$/.test(row.last4) ? row.last4 : null,
    created_at: String(row.created_at ?? ''),
  };
}

// skipcq: JS-0067 -- ES module export, not a global
export async function listVaultItems(admin: SupabaseClient, userId: string): Promise<VaultItemMeta[] | null> {
  const { data, error } = await admin
    .from('secure_vault_items')
    .select('ref, kind, last4, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) return null;
  return ((data ?? []) as Record<string, unknown>[]).map(toVaultItemMeta);
}

type LogOutcome = 'granted' | 'not_found' | 'error';
const logAccess = (admin: SupabaseClient, userId: string, ref: string, action: string, outcome: LogOutcome, itemId: string | null) =>
  Promise.resolve(
    admin.from('secure_vault_access_log').insert({ user_id: userId, item_id: itemId, ref: ref.slice(0, 40), action, outcome })
  ).catch(() => undefined);

export type RevealResult = { ok: true; value: string } | { ok: false; reason: 'not_found' | 'error' };

/** Owner-only reveal. Scoped by user_id in the query; every attempt is audited (never the value). */
// skipcq: JS-0067 -- ES module export, not a global
export async function revealVaultItem(admin: SupabaseClient, userId: string, ref: string): Promise<RevealResult> {
  const { data, error } = await admin
    .from('secure_vault_items')
    .select('id, ciphertext, iv, tag')
    .eq('user_id', userId)
    .eq('ref', ref)
    .maybeSingle();
  if (error) {
    await logAccess(admin, userId, ref, 'user_reveal', 'error', null);
    return { ok: false, reason: 'error' };
  }
  if (!data) {
    await logAccess(admin, userId, ref, 'user_reveal', 'not_found', null);
    return { ok: false, reason: 'not_found' };
  }
  const row = data as { id: string; ciphertext: string; iv: string; tag: string };
  try {
    const value = decryptVault(row, userId);
    await logAccess(admin, userId, ref, 'user_reveal', 'granted', row.id);
    return { ok: true, value };
  } catch {
    await logAccess(admin, userId, ref, 'user_reveal', 'error', row.id);
    return { ok: false, reason: 'error' };
  }
}

export type DeleteResult = { ok: true } | { ok: false; reason: 'not_found' | 'error' };

/** Owner-only delete (scoped by user_id). The log row is written first so it can reference the item (FK → set null). */
// skipcq: JS-0067 -- ES module export, not a global
export async function deleteVaultItem(admin: SupabaseClient, userId: string, ref: string): Promise<DeleteResult> {
  const { data, error } = await admin.from('secure_vault_items').select('id').eq('user_id', userId).eq('ref', ref).maybeSingle();
  if (error) {
    await logAccess(admin, userId, ref, 'user_delete', 'error', null);
    return { ok: false, reason: 'error' };
  }
  if (!data) {
    await logAccess(admin, userId, ref, 'user_delete', 'not_found', null);
    return { ok: false, reason: 'not_found' };
  }
  const id = (data as { id: string }).id;
  await logAccess(admin, userId, ref, 'user_delete', 'granted', id);
  const del = await admin.from('secure_vault_items').delete().eq('user_id', userId).eq('id', id);
  if (del.error) {
    await logAccess(admin, userId, ref, 'user_delete', 'error', id);
    return { ok: false, reason: 'error' };
  }
  return { ok: true };
}
