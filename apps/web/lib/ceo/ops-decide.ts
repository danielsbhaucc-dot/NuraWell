import type { SupabaseClient } from '@supabase/supabase-js';
import { decideAction } from './actions';

export type OpsDecision = { tone: 'success' | 'info' | 'danger'; text: string };

/**
 * Approve/reject from /ops/ceo, as something the page can show. `text` may hold a one-time link that is
 * stored nowhere else: return it to the screen only, never log or save it.
 */
export async function decideFromOps(
  db: SupabaseClient,
  id: string,
  approve: boolean,
  deps: { chat: string | undefined; sendButton: (chat: string, text: string, url: string) => Promise<unknown> },
): Promise<OpsDecision> {
  let r: Awaited<ReturnType<typeof decideAction>>;
  try {
    r = await decideAction(db, id, approve, 'admin:panel');
  } catch (e) {
    console.error('[ops/ceo] decide', e instanceof Error ? e.message : e);
    return { tone: 'danger', text: 'לא ברור אם הפעולה הושלמה. בדקו בהיסטוריה לפני שמנסים שוב.' };
  }
  if (!r.stepupUrl) return { tone: r.ok ? 'success' : 'danger', text: r.text };
  // Face ID happens only inside Telegram: send the one-time Mini App button there.
  if (!deps.chat) return { tone: 'danger', text: 'הפעולה דורשת Face ID, אבל לא מוגדר צ׳אט טלגרם. שום דבר לא בוצע.' };
  try {
    await deps.sendButton(deps.chat, r.text || '🔐 פעולה רגישה. אשר עם Face ID:', r.stepupUrl);
  } catch (e) {
    console.error('[ops/ceo] step-up button', e instanceof Error ? e.message : e);
    return { tone: 'danger', text: 'הפעולה דורשת Face ID, אבל השליחה לטלגרם נכשלה. שום דבר לא בוצע. נסו שוב.' };
  }
  return { tone: 'info', text: 'נשלח לטלגרם. הפעולה תתבצע רק אחרי אישור שם עם Face ID.' };
}
