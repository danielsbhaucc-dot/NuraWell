/**
 * "Move to vault and delete": after the value is stored in the secure vault, every copy of it is
 * removed from the user's chat history and every store derived from it. Matching is local only
 * (decrypted in-process); nothing is sent to any AI provider or logged.
 *
 * Chat text and summaries keep their sentence with the value replaced by a lock mark.
 * Memories, insights and vectors that contain the value are deleted: an embedding cannot be edited.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptChatContent, decryptTableRow, encryptChatContent, decryptAiContext, encryptAiContext, type EncTextTable, TABLE_ENC_TEXT } from '@/lib/crypto/pii-fields';
import { decryptJson, encryptJson } from '@/lib/crypto/pii';
import { sealTableRow } from '@/lib/crypto/pii-seal';
import { VAULT_KIND_LABEL, type VaultKind } from '@/lib/secure-vault/crypto-labels';

const SEP = '[\\s\\-./]?';

/**
 * A regex for every way the value was written. Mostly-digit values (ID, card, phone, bank)
 * match the same digits with or without separators ("123-456 789" == "123456789").
 * Linear: at most one optional separator between consecutive digits.
 */
// skipcq: JS-0067 -- ES module export, not a global
export function vaultValueMatcher(value: string): RegExp | null {
  const v = value.trim();
  if (v.length < 4) return null;
  const digits = v.replace(/\D/g, '');
  const compact = v.replace(/[\s\-./]/g, '');
  if (digits.length >= 6 && digits.length >= compact.length * 0.8) {
    return new RegExp(`(?<!\\d)${digits.split('').join(SEP)}(?!\\d)`, 'gu');
  }
  const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(escaped, 'giu');
}

export const vaultMark = (kind: VaultKind) => `🔒[${VAULT_KIND_LABEL[kind]} בכספת]`;

// skipcq: JS-0067 -- ES module export, not a global
export function redactVaultValue(text: string, re: RegExp, mark: string): string {
  re.lastIndex = 0;
  return text.replace(re, mark);
}

/** Deep copy with the value replaced in every string. */
// skipcq: JS-0067 -- ES module export, not a global
export function redactVaultJson(value: unknown, re: RegExp, mark: string): unknown {
  if (typeof value === 'string') return redactVaultValue(value, re, mark);
  if (Array.isArray(value)) return value.map((v) => redactVaultJson(v, re, mark));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redactVaultJson(v, re, mark);
    return out;
  }
  return value;
}

export type VaultScrubResult = {
  messages: number;
  edits: number;
  rows: number;
  memories: number;
  insights: number;
  vectors: number;
  dossier: boolean;
  aiContext: boolean;
  /** stores that could not be cleaned (the caller reports a partial result) */
  failed: string[];
};

type Deps = {
  /** vector ids to delete + a predicate for orphans found by listing the index */
  deleteVectors: (ids: string[], matches: (text: string) => boolean) => Promise<number>;
};

/** Text tables (besides chat messages) that hold quotes of the conversation. */
const QUOTE_TABLES: EncTextTable[] = [
  'chat_sessions',
  'pending_chat_logs',
  'chat_periodic_summaries',
  'pending_almog_commitment_jobs',
  'journey_task_executions',
  'almog_assignments',
];

// skipcq: JS-0067 -- ES module export, not a global
export async function scrubVaultValue(
  admin: SupabaseClient,
  userId: string,
  value: string,
  kind: VaultKind,
  deps?: Partial<Deps>
): Promise<VaultScrubResult> {
  const re = vaultValueMatcher(value);
  if (!re) throw new Error('value too short');
  const mark = vaultMark(kind);
  const has = (t: unknown) => {
    if (typeof t !== 'string' || !t) return false;
    re.lastIndex = 0;
    return re.test(t);
  };
  const res: VaultScrubResult = { messages: 0, edits: 0, rows: 0, memories: 0, insights: 0, vectors: 0, dossier: false, aiContext: false, failed: [] };

  // 1. chat messages (user and Almog: replies are un-masked, so they can quote the value). Failure here is fatal.
  for (let from = 0; ; from += 500) {
    const { data, error } = await admin.from('ai_interactions').select('id, content').eq('user_id', userId).order('created_at').range(from, from + 499);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Array<{ id: string; content: string | null }>;
    for (const r of rows) {
      const text = decryptChatContent(r.content, userId);
      if (!has(text)) continue;
      const { error: uErr } = await admin
        .from('ai_interactions')
        .update({ content: encryptChatContent(redactVaultValue(text, re, mark), userId) })
        .eq('id', r.id)
        .eq('user_id', userId);
      if (uErr) throw new Error(uErr.message);
      res.messages++;
    }
    if (rows.length < 500) break;
  }

  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch {
      res.failed.push(name);
    }
  };

  // 2. reply-QC audit copies
  await step('ai_interaction_edits', async () => {
    const { data, error } = await admin.from('ai_interaction_edits').select('id, original_content, edited_content').eq('user_id', userId);
    if (error) throw new Error(error.message);
    for (const e of (data ?? []) as Array<{ id: number; original_content: string; edited_content: string }>) {
      const o = decryptChatContent(e.original_content, userId);
      const n = decryptChatContent(e.edited_content, userId);
      if (!has(o) && !has(n)) continue;
      const { error: uErr } = await admin
        .from('ai_interaction_edits')
        .update({
          original_content: encryptChatContent(redactVaultValue(o, re, mark), userId),
          edited_content: encryptChatContent(redactVaultValue(n, re, mark), userId),
        })
        .eq('id', e.id)
        .eq('user_id', userId);
      if (uErr) throw new Error(uErr.message);
      res.edits++;
    }
  });

  // 3. summaries, live conversation files, queues and quotes
  for (const table of QUOTE_TABLES) {
    await step(table, async () => {
      const cols = TABLE_ENC_TEXT[table] as readonly string[];
      const { data, error } = await admin.from(table).select(['id', ...cols].join(', ')).eq('user_id', userId);
      if (error) throw new Error(error.message);
      for (const raw of (data ?? []) as unknown as Record<string, unknown>[]) {
        const r = decryptTableRow(table, raw, userId) as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        for (const c of cols) if (has(r[c])) patch[c] = redactVaultValue(String(r[c]), re, mark);
        if (!Object.keys(patch).length) continue;
        const { error: uErr } = await admin.from(table).update(await sealTableRow(table, patch, userId)).eq('id', String(r.id)).eq('user_id', userId);
        if (uErr) throw new Error(uErr.message);
        res.rows++;
      }
    });
  }

  // 4. memories and insights: delete (their vectors go too)
  const vectorIds: string[] = [];
  await step('user_memories', async () => {
    const { data, error } = await admin.from('user_memories').select('id, memory_text, upstash_vector_id').eq('user_id', userId);
    if (error) throw new Error(error.message);
    const ids: string[] = [];
    for (const raw of (data ?? []) as Record<string, unknown>[]) {
      const r = decryptTableRow('user_memories', raw, userId) as Record<string, unknown>;
      if (!has(r.memory_text)) continue;
      ids.push(String(r.id));
      if (r.upstash_vector_id) vectorIds.push(String(r.upstash_vector_id));
    }
    if (!ids.length) return;
    const { error: dErr } = await admin.from('user_memories').delete().in('id', ids).eq('user_id', userId);
    if (dErr) throw new Error(dErr.message);
    res.memories = ids.length;
  });
  await step('user_insights', async () => {
    const { data, error } = await admin.from('user_insights').select('id, insight_text').eq('user_id', userId);
    if (error) throw new Error(error.message);
    const ids: string[] = [];
    for (const raw of (data ?? []) as Record<string, unknown>[]) {
      const r = decryptTableRow('user_insights', raw, userId) as Record<string, unknown>;
      if (has(r.insight_text)) ids.push(String(r.id));
    }
    if (!ids.length) return;
    const { error: dErr } = await admin.from('user_insights').delete().in('id', ids).eq('user_id', userId);
    if (dErr) throw new Error(dErr.message);
    res.insights = ids.length;
    const { insightVectorId } = await import('@/lib/module-api/agent/lib-ai-insights-sync-insight-vector');
    for (const id of ids) vectorIds.push(insightVectorId(id));
  });

  // 5. dossier
  await step('user_memory_dossier', async () => {
    const { data, error } = await admin
      .from('user_memory_dossier')
      .select('essentials, goals, personal_context, psychology, health_context, coaching_profile, inferred_insights, tags')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return;
    const d = data as Record<string, unknown>;
    const plain = ['essentials', 'goals', 'coaching_profile', 'inferred_insights', 'tags'] as const;
    const sealed = ['personal_context', 'psychology', 'health_context'] as const;
    const patch: Record<string, unknown> = {};
    for (const k of plain) if (has(JSON.stringify(d[k] ?? null))) patch[k] = redactVaultJson(d[k], re, mark);
    for (const k of sealed) {
      const v = decryptJson(d[k], userId);
      if (has(JSON.stringify(v ?? null))) patch[k] = encryptJson(redactVaultJson(v, re, mark), userId);
    }
    if (!Object.keys(patch).length) return;
    const { sealRow } = await import('@/lib/security/field-crypto');
    const { error: uErr } = await admin.from('user_memory_dossier').update(await sealRow('user_memory_dossier', userId, userId, patch)).eq('user_id', userId);
    if (uErr) throw new Error(uErr.message);
    res.dossier = true;
  });

  // 6. profiles.ai_context (chat summary, notes)
  await step('profiles.ai_context', async () => {
    const { data, error } = await admin.from('profiles').select('ai_context').eq('id', userId).maybeSingle();
    if (error) throw new Error(error.message);
    let ctx = (data as { ai_context?: unknown } | null)?.ai_context;
    const wasV2 = typeof ctx === 'string' && ctx.startsWith('enc:v2:');
    if (wasV2) {
      const { decryptValue } = await import('@/lib/security/field-crypto');
      ctx = await decryptValue('profiles', 'ai_context', userId, userId, ctx);
    }
    if (!ctx || typeof ctx !== 'object') return;
    const plainCtx = decryptAiContext(ctx, userId);
    if (!has(JSON.stringify(plainCtx))) return;
    const clean = redactVaultJson(plainCtx, re, mark) as Record<string, unknown>;
    const { encryptValue } = await import('@/lib/security/field-crypto');
    const { error: uErr } = await admin
      .from('profiles')
      .update({ ai_context: wasV2 ? await encryptValue('profiles', 'ai_context', userId, userId, clean) : encryptAiContext(clean, userId) })
      .eq('id', userId);
    if (uErr) throw new Error(uErr.message);
    res.aiContext = true;
  });

  // 7. vectors: the ids above + any vector whose text holds the value
  await step('vectors', async () => {
    const del =
      deps?.deleteVectors ??
      (async (ids: string[], matches: (text: string) => boolean) => {
        const { deleteVectorsByIds, isUpstashVectorConfigured, listUserMemoryVectors } = await import(
          '@/lib/module-api/agent/lib-ai-upstash-vector-rest'
        );
        const { UPSTASH_NAMESPACE_USER_MEMORY } = await import('@/lib/module-api/agent/lib-ai-rag-config');
        if (!isUpstashVectorConfigured()) return 0;
        const extra = (await listUserMemoryVectors(userId)).filter((v) => v.id && matches(v.text)).map((v) => v.id);
        const all = [...new Set([...ids, ...extra])];
        for (let i = 0; i < all.length; i += 100) {
          await deleteVectorsByIds({ namespace: UPSTASH_NAMESPACE_USER_MEMORY, ids: all.slice(i, i + 100) });
        }
        return all.length;
      });
    res.vectors = await del(vectorIds, has);
  });

  return res;
}
