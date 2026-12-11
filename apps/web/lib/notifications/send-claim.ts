import type { SupabaseClient } from '@supabase/supabase-js';
import { computeNotificationDedupeKey } from './deliver';

/**
 * Claim a notification send BEFORE generating it (claim_notification_send, migration 000266): the first caller
 * for (user, key) gets true, every retry / overlapping run gets false — so the LLM is paid for once.
 * The stored claim_key is the same per-user HMAC as notifications.dedupe_key (no plaintext key in the DB).
 *
 * Fail-closed on DB errors (prefer one missed check-in over a double one). If the key material or the RPC is
 * missing (migration not applied yet), the notification's own unique dedupe still protects the user → true.
 */
export async function claimNotificationSend(admin: SupabaseClient, userId: string, idempotencyKey: string): Promise<boolean> {
  const key = await computeNotificationDedupeKey(userId, `claim|${idempotencyKey}`);
  if (!key) return true;
  const { data, error } = await admin.rpc('claim_notification_send', { p_user_id: userId, p_claim_key: key });
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') {
      console.warn('[send-claim] claim_notification_send missing (migration 000266) — insert dedupe only');
      return true;
    }
    console.warn('[send-claim] claim failed — fail-closed', error.message);
    return false;
  }
  return data === true;
}
