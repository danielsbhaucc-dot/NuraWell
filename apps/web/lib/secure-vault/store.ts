import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptVault, encryptVault, newVaultRef } from './crypto';
import type { VaultKind } from './crypto-labels';

/** `existing` is set when the same value was already in the vault and its ref was reused (no new row). */
export type StoreVaultResult = { ok: true; ref: string; existing?: boolean } | { ok: false; error: 'vault_unavailable' | 'save_failed' };

const DEDUPE_SCAN = 50;

/** Comparison form: digits only for digit-heavy values (ID 123-456-782 = 123456782), else trimmed lowercase. */
// skipcq: JS-0067 -- ES module export, not a global
export function vaultCompareKey(value: string): string {
  const v = value.trim();
  const digits = v.replace(/\D/g, '');
  const nonSpace = v.replace(/[\s\-./()+]/g, '');
  if (digits.length >= 4 && nonSpace.length > 0 && digits.length / nonSpace.length >= 0.8) return digits;
  return v.toLowerCase().replace(/\s+/g, ' ');
}

/** Ref of an item of the same kind holding the same value, or null. Never throws: dedupe is best-effort. */
// skipcq: JS-0067 -- ES module export, not a global
async function findExistingRef(admin: SupabaseClient, userId: string, kind: VaultKind, value: string): Promise<string | null> {
  try {
    const { data, error } = await admin
      .from('secure_vault_items')
      .select('ref, ciphertext, iv, tag')
      .eq('user_id', userId)
      .eq('kind', kind)
      .order('created_at', { ascending: false })
      .limit(DEDUPE_SCAN);
    if (error || !Array.isArray(data)) return null;
    const want = vaultCompareKey(value);
    for (const row of data as { ref: string; ciphertext: string; iv: string; tag: string }[]) {
      try {
        if (vaultCompareKey(decryptVault(row, userId)) === want) return row.ref;
      } catch {
        /* undecryptable row (rotated key / tampered) — ignore */
      }
    }
  } catch {
    /* lookup unavailable — fall through to insert */
  }
  return null;
}

/** Encrypts and inserts one vault item (or reuses an identical one). The value is never logged or returned. */
// skipcq: JS-0067 -- ES module export, not a global
export async function storeVaultItem(admin: SupabaseClient, userId: string, kind: VaultKind, value: string): Promise<StoreVaultResult> {
  let enc;
  try {
    enc = encryptVault(value, userId);
  } catch {
    console.error('[secure-vault] encryption unavailable');
    return { ok: false, error: 'vault_unavailable' };
  }
  const existing = await findExistingRef(admin, userId, kind, value);
  if (existing) return { ok: true, ref: existing, existing: true };
  const digits = value.replace(/\D/g, '');
  const last4 = ['card', 'bank'].includes(kind) && digits.length >= 8 ? digits.slice(-4) : null;
  const ref = newVaultRef();
  const { error } = await admin.from('secure_vault_items').insert({ user_id: userId, ref, kind, ...enc, last4 });
  if (error) {
    console.error('[secure-vault] insert failed', { code: error.code });
    return { ok: false, error: 'save_failed' };
  }
  return { ok: true, ref };
}
