import type { SupabaseClient } from '@supabase/supabase-js';
import { encryptVault, newVaultRef } from './crypto';
import type { VaultKind } from './crypto-labels';

export type StoreVaultResult = { ok: true; ref: string } | { ok: false; error: 'vault_unavailable' | 'save_failed' };

/** Encrypts and inserts one vault item. The value is never logged or returned. */
export async function storeVaultItem(admin: SupabaseClient, userId: string, kind: VaultKind, value: string): Promise<StoreVaultResult> {
  let enc;
  try {
    enc = encryptVault(value, userId);
  } catch {
    console.error('[secure-vault] encryption unavailable');
    return { ok: false, error: 'vault_unavailable' };
  }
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
