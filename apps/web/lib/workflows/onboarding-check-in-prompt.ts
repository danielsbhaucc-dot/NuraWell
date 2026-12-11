import { decProfileResult } from '@/lib/crypto/pii-fields';
import { createAdminClient } from '@/lib/supabase/admin';

/** The user's decrypted Almog system prompt ('' when missing). Never return it from a workflow step: Upstash persists step results. */
export async function loadSystemPrompt(userId: string): Promise<string> {
  const { data } = await createAdminClient()
    .from('profiles')
    .select('ai_system_prompt')
    .eq('id', userId)
    .maybeSingle().then(decProfileResult(userId));
  return ((data?.ai_system_prompt as string | null) ?? '').trim();
}
