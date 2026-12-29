/** Reads what members can see and sends it to the content engine's batch audit. Read only: it reports, a person decides. */
import { auditContent, pageText, type Ask, type AuditItem, type AuditResult } from '@platform/content-engine';
import { findNutritionSafetyViolation } from '@/lib/module-api/agent/lib-ai-safety-nutrition-safety';
import type { createAdminClient } from '@/lib/supabase/admin';

type Db = ReturnType<typeof createAdminClient>;
type Row = Record<string, unknown> & { id: string; title: string | null };

const SOURCES = {
  steps: { table: 'journey_steps', columns: 'id, title, description, summary_text, quiz_questions, game_items, commitment, tasks, habits' },
  chapters: { table: 'lessons', columns: 'id, title, description, text_content, tasks, habits' },
  guides: { table: 'courses', columns: 'id, title, description' },
} as const;
export type AuditKind = keyof typeof SOURCES;

/** Text a member reads. Ids, links, audio files and settings are left out. */
const READABLE = new Set(['title', 'description', 'summary_text', 'text_content', 'question', 'statement', 'explanation', 'text', 'label', 'reason']);
export function readableText(value: unknown, key = ''): string[] {
  if (typeof value === 'string') return READABLE.has(key) && value.trim() ? [value.includes('<') ? pageText(value) : value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap((v) => readableText(v, key));
  if (!value || typeof value !== 'object') return [];
  const o = value as Record<string, unknown>;
  // a wrong statement in a game is there to be corrected by its explanation
  return Object.entries(o).flatMap(([k, v]) => (k === 'statement' && o.is_true === false ? [] : readableText(v, k)));
}

export const toAuditItem = (row: Row): AuditItem => ({ id: row.id, text: readableText(row).join('\n') });

export async function auditPublished(db: Db, kind: AuditKind, page: { offset: number; limit: number }, ask: Ask): Promise<{ results: (AuditResult & { title: string })[]; calls: number; next: number | null }> {
  const src = SOURCES[kind];
  const { data, error } = await db.from(src.table).select(src.columns).eq('is_published', true).order('id').range(page.offset, page.offset + page.limit - 1);
  if (error) throw new Error(`content audit: ${error.message}`);
  const rows = (data ?? []) as unknown as Row[];
  const { results, calls } = await auditContent(rows.map(toAuditItem), { ask, safety: findNutritionSafetyViolation });
  return {
    results: results.map((r, i) => ({ ...r, title: rows[i]?.title ?? '' })), calls,
    next: rows.length === page.limit ? page.offset + page.limit : null,
  };
}
