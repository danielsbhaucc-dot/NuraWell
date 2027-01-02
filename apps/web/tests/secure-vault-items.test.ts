import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
vi.mock('server-only', () => ({}));

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};

/** Minimal Supabase-like client: eq filters, order/limit, maybeSingle, insert, scoped delete. */
function fakeAdmin() {
  return {
    from(t: string) {
      const rows = (tables[t] ??= []);
      const filters: [string, unknown][] = [];
      let cols: string[] | null = null;
      const pick = () =>
        rows.filter((r) => filters.every(([k, v]) => r[k] === v)).map((r) => (cols ? Object.fromEntries(cols.map((c) => [c, r[c]])) : { ...r }));
      const q = {
        select(c?: string) { cols = c && c !== '*' ? c.split(',').map((x) => x.trim()) : null; return q; },
        eq(k: string, v: unknown) { filters.push([k, v]); return q; },
        order: () => q,
        limit: async () => ({ data: pick(), error: null }),
        maybeSingle: async () => ({ data: pick()[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => res({ data: pick(), error: null }),
        insert: async (row: Row) => { rows.push({ id: `id-${rows.length + 1}`, created_at: new Date().toISOString(), ...row }); return { error: null }; },
        delete() {
          const df: [string, unknown][] = [];
          const d = {
            eq(k: string, v: unknown) {
              df.push([k, v]);
              return Object.assign(d, {
                then: (res: (v: unknown) => unknown) => {
                  tables[t] = rows.filter((r) => !df.every(([kk, vv]) => r[kk] === vv));
                  return res({ error: null });
                },
              });
            },
          };
          return d;
        },
      };
      return q;
    },
  };
}

let admin: ReturnType<typeof fakeAdmin>;
vi.mock('@/lib/api/route-guards', () => ({ requireApiSession: async () => ({ ok: true, user: { id: 'u-1' } }) }));
vi.mock('@/lib/api/rate-limit', () => ({
  consumeMultiRateLimits: async () => ({ ok: true, limit: 10, remaining: 9, resetAt: 0 }),
  rateLimitResponse: () => new Response('rl', { status: 429 }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin }));

beforeAll(() => { process.env.SECURE_VAULT_KEY = randomBytes(32).toString('base64'); });
beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  admin = fakeAdmin();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asClient = (a: unknown) => a as any;

describe('storeVaultItem dedupe', () => {
  it('reuses the ref for the same ID written differently, inserts a new one for a different value', async () => {
    const { storeVaultItem } = await import('@/lib/secure-vault/store');
    const a = await storeVaultItem(asClient(admin), 'u-1', 'id', '123456782');
    const b = await storeVaultItem(asClient(admin), 'u-1', 'id', '123-456-782');
    const c = await storeVaultItem(asClient(admin), 'u-1', 'id', '987654321');
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (!a.ok || !b.ok || !c.ok) return;
    expect(b.ref).toBe(a.ref);
    expect(b.existing).toBe(true);
    expect(c.ref).not.toBe(a.ref);
    expect(tables.secure_vault_items).toHaveLength(2);
  });

  it('compares text case-insensitively, per kind and per user', async () => {
    const { storeVaultItem } = await import('@/lib/secure-vault/store');
    const a = await storeVaultItem(asClient(admin), 'u-1', 'address', 'Herzl St 12 Haifa');
    const b = await storeVaultItem(asClient(admin), 'u-1', 'address', '  herzl st 12 haifa ');
    const other = await storeVaultItem(asClient(admin), 'u-1', 'other', 'Herzl St 12 Haifa');
    const otherUser = await storeVaultItem(asClient(admin), 'u-2', 'address', 'Herzl St 12 Haifa');
    if (!a.ok || !b.ok || !other.ok || !otherUser.ok) throw new Error('store failed');
    expect(b.ref).toBe(a.ref);
    expect(other.ref).not.toBe(a.ref);
    expect(otherUser.ref).not.toBe(a.ref);
    expect(tables.secure_vault_items).toHaveLength(3);
  });

  it('compare key: digits only for digit-heavy values', async () => {
    const { vaultCompareKey } = await import('@/lib/secure-vault/store');
    expect(vaultCompareKey('4580 1234-5678 9123')).toBe('4580123456789123');
    expect(vaultCompareKey(' Rehov HaShalom 5 ')).toBe('rehov hashalom 5');
  });
});

describe('vault list / reveal / delete', () => {
  const SECRET = '4580123456789123';

  it('GET lists metadata only — never ciphertext, iv, tag or the value', async () => {
    const { storeVaultItem } = await import('@/lib/secure-vault/store');
    await storeVaultItem(asClient(admin), 'u-1', 'card', SECRET);
    await storeVaultItem(asClient(admin), 'u-2', 'id', '123456782');
    const { GET } = await import('@/app/api/v1/secure-vault/route');
    const res = await GET(new Request('http://x/api/v1/secure-vault'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const txt = await res.text();
    expect(txt).not.toContain(SECRET);
    for (const f of ['ciphertext', '"iv"', '"tag"', '"value"', '"id"', 'user_id']) expect(txt).not.toContain(f);
    const j = JSON.parse(txt) as { items: Record<string, unknown>[] };
    expect(j.items).toHaveLength(1);
    expect(Object.keys(j.items[0]).sort()).toEqual(['created_at', 'kind', 'label', 'last4', 'ref']);
    expect(j.items[0]).toMatchObject({ kind: 'card', label: 'כרטיס אשראי', last4: '9123' });
  });

  it('list helper drops unexpected columns even if the select widens', async () => {
    const { toVaultItemMeta } = await import('@/lib/secure-vault/items');
    const m = toVaultItemMeta({ ref: 'r', kind: 'id', last4: null, created_at: 't', ciphertext: 'c', iv: 'i', tag: 'g', user_id: 'u' });
    expect(Object.keys(m).sort()).toEqual(['created_at', 'kind', 'label', 'last4', 'ref']);
  });

  it('reveal returns the owner value and audits without the value; other users get 404', async () => {
    const { storeVaultItem } = await import('@/lib/secure-vault/store');
    const s = await storeVaultItem(asClient(admin), 'u-1', 'card', SECRET);
    const s2 = await storeVaultItem(asClient(admin), 'u-2', 'card', '4111111111111111');
    if (!s.ok || !s2.ok) throw new Error('store failed');
    const { POST } = await import('@/app/api/v1/secure-vault/reveal/route');
    const req = (ref: string) => new Request('http://x/api/v1/secure-vault/reveal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref }) });
    const ok = await POST(req(s.ref));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { value: string }).value).toBe(SECRET);
    const denied = await POST(req(s2.ref));
    expect(denied.status).toBe(404);
    const bad = await POST(req('not-a-ref'));
    expect(bad.status).toBe(400);
    const log = tables.secure_vault_access_log;
    expect(log.map((r) => [r.action, r.outcome])).toEqual([['user_reveal', 'granted'], ['user_reveal', 'not_found']]);
    expect(JSON.stringify(log)).not.toContain(SECRET);
  });

  it('DELETE removes only the owner item and audits user_delete', async () => {
    const { storeVaultItem } = await import('@/lib/secure-vault/store');
    const mine = await storeVaultItem(asClient(admin), 'u-1', 'id', '123456782');
    const theirs = await storeVaultItem(asClient(admin), 'u-2', 'id', '123456782');
    if (!mine.ok || !theirs.ok) throw new Error('store failed');
    const { DELETE } = await import('@/app/api/v1/secure-vault/route');
    const del = (ref: string) => DELETE(new Request(`http://x/api/v1/secure-vault?ref=${encodeURIComponent(ref)}`, { method: 'DELETE' }));
    expect((await del(theirs.ref)).status).toBe(404);
    expect((await del(mine.ref)).status).toBe(200);
    expect(tables.secure_vault_items.map((r) => r.ref)).toEqual([theirs.ref]);
    expect(tables.secure_vault_access_log.map((r) => [r.action, r.outcome])).toEqual([['user_delete', 'not_found'], ['user_delete', 'granted']]);
  });
});
