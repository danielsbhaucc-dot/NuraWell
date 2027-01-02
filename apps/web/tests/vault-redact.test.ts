import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { scrubVaultValue, vaultValueMatcher, redactVaultValue, redactVaultJson, vaultMark } from '@/lib/privacy/vault-redact';
import { encryptChatContent, decryptChatContent, encryptTableRow, decryptTableRow } from '@/lib/crypto/pii-fields';
import { __resetPiiKeyCache } from '@/lib/crypto/pii';

beforeAll(() => {
  process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  __resetPiiKeyCache();
});

type Row = Record<string, unknown>;

function fakeAdmin(tables: Record<string, Row[]>) {
  return {
    from(t: string) {
      const rows = (tables[t] ??= []);
      const q = {
        select: () => q,
        eq: () => q,
        order: () => q,
        in: () => q,
        range: async () => ({ data: rows, error: null }),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => res({ data: rows, error: null }),
        update(patch: Row) {
          return { eq: (_k: string, id: string) => ({ eq: async () => { Object.assign(rows.find((r) => r.id === id)!, patch); return { error: null }; } }) };
        },
        delete() {
          return { in: (_k: string, ids: string[]) => ({ eq: async () => { tables[t] = rows.filter((r) => !ids.includes(String(r.id))); return { error: null }; } }) };
        },
      };
      return q;
    },
  };
}

describe('vault value matcher', () => {
  it('matches an ID however it was written, and nothing longer', () => {
    const re = vaultValueMatcher('123456782')!;
    const mark = vaultMark('id');
    expect(redactVaultValue('ת"ז 123456782 תודה', re, mark)).toBe(`ת"ז ${mark} תודה`);
    expect(redactVaultValue('ת"ז 123-456-782', re, mark)).toBe(`ת"ז ${mark}`);
    expect(redactVaultValue('12 34 56 78 2', re, mark)).toBe(mark);
    expect(redactVaultValue('9123456782', re, mark)).toBe('9123456782');
  });

  it('matches a text value case-insensitively and deep inside JSON', () => {
    const re = vaultValueMatcher('רחוב הרצל 12')!;
    const out = redactVaultJson({ a: ['גר ברחוב הרצל 12 בחיפה'], b: 3 }, re, '🔒') as { a: string[]; b: number };
    expect(out).toEqual({ a: ['גר ב🔒 בחיפה'], b: 3 });
  });

  it('refuses values too short to match safely', () => {
    expect(vaultValueMatcher('12')).toBeNull();
  });

  it('is linear on a hostile digit string', () => {
    const re = vaultValueMatcher('4580123412341234')!;
    const t0 = Date.now();
    redactVaultValue('4-'.repeat(50000), re, 'x');
    expect(Date.now() - t0).toBeLessThan(300);
  });
});

describe('scrubVaultValue', () => {
  it('removes the value from messages, QC copies, sessions, memories and vectors', async () => {
    const u = 'user-1';
    const id = '123456782';
    const tables: Record<string, Row[]> = {
      ai_interactions: [
        { id: 'm1', content: encryptChatContent(`הת"ז שלי ${id}`, u) },
        { id: 'm2', content: encryptChatContent('יום טוב', u) },
        { id: 'm3', content: encryptChatContent(`רשמתי: 123-456-782`, u) },
      ],
      ai_interaction_edits: [{ id: 1, original_content: encryptChatContent(`רשמתי ${id}`, u), edited_content: encryptChatContent('רשמתי', u) }],
      chat_sessions: [encryptTableRow('chat_sessions', { id: 's1', title: 'שיחה', summary: null, preview_text: 'שלום', live_conversation_file: `[12.12] נתן ת"ז ${id}` }, u)],
      user_memories: [
        encryptTableRow('user_memories', { id: 'k1', memory_text: `תעודת זהות ${id}`, upstash_vector_id: 'v1' }, u),
        encryptTableRow('user_memories', { id: 'k2', memory_text: 'אוהב ריצה', upstash_vector_id: 'v2' }, u),
      ],
      user_insights: [],
    };
    let deleted: string[] = [];
    const r = await scrubVaultValue(fakeAdmin(tables) as never, u, id, 'id', {
      deleteVectors: async (ids, matches) => {
        deleted = [...ids, ...(matches(`ת"ז ${id}`) ? ['orphan'] : [])];
        return deleted.length;
      },
    });
    const mark = vaultMark('id');
    expect(r.messages).toBe(2);
    expect(r.edits).toBe(1);
    expect(r.memories).toBe(1);
    expect(r.failed).toEqual([]);
    expect(decryptChatContent(tables.ai_interactions![0]!.content, u)).toBe(`הת"ז שלי ${mark}`);
    expect(decryptChatContent(tables.ai_interactions![1]!.content, u)).toBe('יום טוב');
    expect(decryptChatContent(tables.ai_interactions![2]!.content, u)).toBe(`רשמתי: ${mark}`);
    expect(decryptChatContent(tables.ai_interaction_edits![0]!.original_content, u)).toBe(`רשמתי ${mark}`);
    const s = decryptTableRow('chat_sessions', tables.chat_sessions![0]!, u);
    expect(s.live_conversation_file).toBe(`[12.12] נתן ת"ז ${mark}`);
    expect(tables.user_memories!.map((m) => m.id)).toEqual(['k2']);
    expect(deleted).toEqual(['v1', 'orphan']);
  });
});
