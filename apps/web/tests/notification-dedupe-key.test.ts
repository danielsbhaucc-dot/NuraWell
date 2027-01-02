import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetFieldCrypto } from '../lib/security/field-crypto';
import {
  computeNotificationDedupeKey,
  DEDUPE_KEY_PREFIX,
  insertNotification,
  notificationDedupeMaterial,
} from '../lib/notifications/deliver';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';

let prev: string | undefined;
beforeEach(() => {
  prev = process.env.PII_ENCRYPTION_KEY;
  process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  __resetFieldCrypto();
});
afterEach(() => {
  process.env.PII_ENCRYPTION_KEY = prev;
  __resetFieldCrypto();
});

describe('notificationDedupeMaterial', () => {
  it('an explicit idempotency key wins and is not day-scoped', () => {
    const a = notificationDedupeMaterial({ type: 'ai_message', source: 'almog_scheduled_reminder', idempotencyKey: 'scheduled_reminder:r1', title: 'x', body: 'y', now: new Date('2026-12-01T10:00:00Z') });
    const b = notificationDedupeMaterial({ type: 'ai_message', source: 'almog_scheduled_reminder', idempotencyKey: 'scheduled_reminder:r1', title: 'other', body: 'text', now: new Date('2026-12-09T10:00:00Z') });
    expect(a).toBe(b);
    expect(a).toBe('k|almog_scheduled_reminder|scheduled_reminder:r1');
  });
  it('the same key under another source is a different notification', () => {
    const a = notificationDedupeMaterial({ type: 'ai_message', source: 'almog_habit_checkpoint', idempotencyKey: 'habit:2026-12-01:morning' });
    const b = notificationDedupeMaterial({ type: 'ai_message', source: 'almog_churn_survey', idempotencyKey: 'habit:2026-12-01:morning' });
    expect(a).not.toBe(b);
  });
  it('without a key: normalized content, scoped to the Israel day', () => {
    const d1 = new Date('2026-12-01T21:30:00Z'); // 23:30 Israel, Dec 1
    const d2 = new Date('2026-12-01T22:30:00Z'); // 00:30 Israel, Dec 2
    const a = notificationDedupeMaterial({ type: 'system', source: 'billing', title: 'שלום!!', body: '  הודעה   חשובה ', now: d1 });
    const b = notificationDedupeMaterial({ type: 'system', source: 'billing', title: 'שלום', body: 'הודעה חשובה', now: d1 });
    const c = notificationDedupeMaterial({ type: 'system', source: 'billing', title: 'שלום', body: 'הודעה חשובה', now: d2 });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toContain('|2026-12-01|');
    expect(c).toContain('|2026-12-02|');
  });
});

describe('computeNotificationDedupeKey', () => {
  it('is a prefixed keyed hash: deterministic, per-user, no plaintext', async () => {
    const m = 'k|almog_scheduled_reminder|scheduled_reminder:r1';
    const a = await computeNotificationDedupeKey(U1, m);
    const again = await computeNotificationDedupeKey(U1, m);
    const other = await computeNotificationDedupeKey(U2, m);
    expect(a).toBe(again);
    expect(a?.startsWith(DEDUPE_KEY_PREFIX)).toBe(true);
    expect(a).not.toBe(other);
    expect(a).not.toContain('scheduled_reminder');
    expect(a).not.toContain(U1);
  });
  it('returns null (no throw) when the index key is unavailable', async () => {
    delete process.env.PII_ENCRYPTION_KEY;
    __resetFieldCrypto();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await computeNotificationDedupeKey(U1, 'k|x|y')).toBeNull();
    warn.mockRestore();
  });
});

describe('insertNotification', () => {
  function fakeAdmin(result: { data: unknown; error: { message: string; code?: string } | null }) {
    const inserted: Record<string, unknown>[] = [];
    const admin = {
      from: () => ({
        insert: (row: Record<string, unknown>) => {
          inserted.push(row);
          const p = Promise.resolve(result) as Promise<typeof result> & { select: () => { single: () => Promise<typeof result>; maybeSingle: () => Promise<typeof result> } };
          p.select = () => ({ single: () => Promise.resolve(result), maybeSingle: () => Promise.resolve(result) });
          return p;
        },
      }),
    };
    return { admin: admin as never, inserted };
  }

  it('writes a plaintext dk1 dedupe_key derived from user + source + idempotency key', async () => {
    const { admin, inserted } = fakeAdmin({ data: { id: 'n1' }, error: null });
    const res = await insertNotification(admin, { user_id: U1, type: 'ai_message', title: 't', body: 'b', metadata: { source: 'almog_journey_companion' } }, { select: 'id', single: 'single', idempotencyKey: 'companion:s1:x:2026-12-01' });
    expect(res.deduped).toBe(false);
    const key = inserted[0].dedupe_key as string;
    expect(key.startsWith('dk1:')).toBe(true);
    expect(key).toBe(await computeNotificationDedupeKey(U1, 'k|almog_journey_companion|companion:s1:x:2026-12-01'));
  });

  it('flags a unique violation as deduped ("already sent")', async () => {
    const { admin } = fakeAdmin({ data: null, error: { message: 'duplicate key value', code: '23505' } });
    const res = await insertNotification(admin, { user_id: U1, type: 'ai_message', title: 't', body: 'b', metadata: { source: 's' } }, { idempotencyKey: 'k1' });
    expect(res.deduped).toBe(true);
  });

  it('keeps a dedupe_key the caller already set', async () => {
    const { admin, inserted } = fakeAdmin({ data: null, error: null });
    await insertNotification(admin, { user_id: U1, type: 'admin_message', title: 't', body: 'b', dedupe_key: 'ceo:x' });
    expect(inserted[0].dedupe_key).toBe('ceo:x');
  });
});
