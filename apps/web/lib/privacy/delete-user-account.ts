import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deleteAllUserMemoryVectors,
  deleteVectorsByIds,
} from '@/lib/module-api/agent/lib-ai-upstash-vector-rest';
import { deleteUserCompletely } from '@/lib/admin/delete-user-completely';
import { UPSTASH_NAMESPACE_CONVERSATION_MEMORY } from '@/lib/module-api/agent/lib-ai-rag-config';

export type DeleteAccountResult =
  | { ok: true; vectorsRemoved: number }
  | { ok: false; error: string };

/** Conversation-summary vectors are keyed `conv:<userId>:<sessionId>:<0|1>` (chat-memory/conversation-vector.ts). */
async function deleteConversationVectors(admin: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await admin.from('chat_sessions').select('id').eq('user_id', userId).limit(10000);
  if (error) throw new Error(`chat_sessions lookup failed: ${error.message}`);
  const ids = ((data ?? []) as Array<{ id: string }>).flatMap((s) => [0, 1].map((i) => `conv:${userId}:${s.id}:${i}`));
  for (let i = 0; i < ids.length; i += 100) {
    await deleteVectorsByIds({ namespace: UPSTASH_NAMESPACE_CONVERSATION_MEMORY, ids: ids.slice(i, i + 100) });
  }
  return ids.length;
}

/**
 * מחיקת חשבון מלאה: וקטורים חיצוניים (זיכרון + סיכומי שיחה) ואז auth.users (CASCADE ב-DB).
 * Fail-closed: if the external vector purge fails, the account is NOT deleted — otherwise the
 * vectors would be orphaned forever (the session ids needed to find them die with the account).
 * The caller surfaces the error and the deletion can simply be retried.
 */
export async function deleteUserAccountCompletely(
  admin: SupabaseClient,
  userId: string
): Promise<DeleteAccountResult> {
  let vectorsRemoved = 0;
  try {
    // conversation vectors first: their ids come from chat_sessions, which the account delete cascades away
    vectorsRemoved += await deleteConversationVectors(admin, userId);
    vectorsRemoved += await deleteAllUserMemoryVectors(userId);
  } catch (err) {
    console.warn('[deleteUserAccountCompletely] vector purge failed — account kept, retry', err);
    return { ok: false, error: 'vector_purge_failed' };
  }

  const result = await deleteUserCompletely(admin, userId);
  if (!result.ok) return result;

  return { ok: true, vectorsRemoved };
}
