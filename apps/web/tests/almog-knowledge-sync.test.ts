import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ vectors: new Map<string, string>(), embedFails: false }));
vi.mock('@/lib/ai/openrouter-embeddings', () => ({ embedTextForRag: async () => { if (h.embedFails) throw new Error('embedding down'); return [0.1]; } }));
vi.mock('@/lib/ai/system-knowledge-vector', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/system-knowledge-vector')>()),
  isSystemKnowledgeVectorConfigured: () => true,
  upsertSystemKnowledgeVectors: async (rows: { id: string; metadata: { text: string } }[]) => { for (const r of rows) h.vectors.set(r.id, r.metadata.text); },
  deleteSystemKnowledgeVectorsByIds: async (ids: string[]) => ids.filter((id) => h.vectors.delete(id)).length,
}));

import { knowledgeSearchFilter, syncKnowledgeVectorsForRow, type AlmogKnowledgeRow } from '@/lib/admin/almog-knowledge';
import { syncStepResearchesToAlmogKnowledge } from '@/lib/admin/sync-research-knowledge';

const row = { id: 'doc', body: 'טקסט חדש וקצר', data_type: 'principle', access_level: 'public', chunk_count: 3 } as AlmogKnowledgeRow;

beforeEach(() => {
  vi.stubEnv('OPENROUTER_API_KEY', 'test');
  h.embedFails = false;
  h.vectors.clear();
  for (let i = 0; i < 3; i += 1) h.vectors.set(`doc:${i}`, `ישן ${i}`);
});

describe('knowledge document sync', () => {
  it('keeps the old text searchable when embedding fails', async () => {
    h.embedFails = true;
    await expect(syncKnowledgeVectorsForRow(row)).rejects.toThrow('embedding down');
    expect([...h.vectors.keys()]).toEqual(['doc:0', 'doc:1', 'doc:2']);
  });
  it('replaces the text and removes only the leftover parts', async () => {
    expect(await syncKnowledgeVectorsForRow(row)).toEqual({ chunkCount: 1 });
    expect([...h.vectors]).toEqual([['doc:0', 'טקסט חדש וקצר']]);
  });
});

describe('research sync', () => {
  it('a failed first sync leaves no orphan document', async () => {
    h.embedFails = true;
    const rows: { id: string }[] = [];
    const supabase = {
      from: (t: string) => {
        let op = 'select';
        const q: Record<string, unknown> = {};
        Object.assign(q, {
          select: () => q,
          insert: () => { op = 'insert'; rows.push({ ...row, id: 'new', chunk_count: 0 } as never); return q; },
          delete: () => { op = 'delete'; return q; },
          update: () => q,
          eq: (_: string, id: string) => { if (op === 'delete') rows.splice(rows.findIndex((r) => r.id === id), 1); return q; },
          single: async () => ({ data: rows[0] ?? null, error: null }),
          maybeSingle: async () => ({ data: t === 'journey_steps' ? { id: 's1', step_number: 1, course_id: null } : null, error: null }),
          then: (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res),
        });
        return q;
      },
    };
    const research = { id: 'r1', title: 'מחקר על שינה', authors: 'א', status: 'ready', summary: 'שינה טובה עוזרת לתיאבון', key_findings: ['ממצא'] };
    const out = await syncStepResearchesToAlmogKnowledge({ supabase, step: { id: 's1', title: 'צעד', researches: [research] } as never, createdBy: 'admin', persistResearchUpdates: false });
    expect(out.errors.join()).toContain('embedding down');
    expect(rows).toEqual([]);
  });
});

describe('knowledge search filter', () => {
  it('quotes text that would otherwise be read as filter syntax', () => {
    expect(knowledgeSearchFilter(' שינה, (לילה) ')).toBe('title.ilike."%שינה, (לילה)%",body.ilike."%שינה, (לילה)%"');
  });
  it('escapes wildcards, backslashes and quotes', () => {
    expect(knowledgeSearchFilter('50%_"a"')).toBe('title.ilike."%50\\\\%\\\\_\\"a\\"%",body.ilike."%50\\\\%\\\\_\\"a\\"%"');
  });
});
