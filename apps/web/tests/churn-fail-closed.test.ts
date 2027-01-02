import { describe, expect, it } from 'vitest';
import { passivePresenceAllowed } from '../lib/churn/passive-presence-batch';
import { fetchTrueLastActiveByUser, isActivityLookupIncomplete } from '../lib/workflows/habit-checkpoint-batch';

/** chainable PostgREST stand-in: every table answers with the given result */
const fakeDb = (answer: (table: string) => { data: unknown; error: unknown }) => {
  return {
    from(table: string) {
      const res = answer(table);
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in', 'gte', 'order', 'limit']) query[method] = () => query;
      query.then = (onOk: (value: unknown) => unknown, onErr?: (err: unknown) => unknown) => Promise.resolve(res).then(onOk, onErr);
      return query;
    },
  };
};

describe('churn path fails closed on DB errors', () => {
  it('the 7-day passive gate does not allow a send when the query errors', async () => {
    const db = fakeDb(() => ({ data: null, error: { message: 'timeout' } }));
    expect(await passivePresenceAllowed(db as never, 'u1')).toBe(false);
  });

  it('the 7-day passive gate allows a send when nothing was sent this week', async () => {
    const db = fakeDb(() => ({ data: [], error: null }));
    expect(await passivePresenceAllowed(db as never, 'u1')).toBe(true);
  });

  it('marks the activity lookup incomplete when a signal query errors', async () => {
    const now = new Date('2026-12-19T10:00:00Z');
    const db = fakeDb((table) =>
      table === 'profiles'
        ? { data: [{ id: 'u1', created_at: '2026-01-01T00:00:00Z' }], error: null }
        : table === 'ai_interactions'
          ? { data: null, error: { message: 'URI too long' } }
          : { data: [], error: null }
    );
    const map = await fetchTrueLastActiveByUser(db, ['u1'], now);
    expect(isActivityLookupIncomplete(map)).toBe(true);
  });

  it('a clean lookup is complete', async () => {
    const db = fakeDb((table) =>
      table === 'profiles' ? { data: [{ id: 'u1', created_at: '2026-01-01T00:00:00Z' }], error: null } : { data: [], error: null }
    );
    const map = await fetchTrueLastActiveByUser(db, ['u1'], new Date('2026-12-19T10:00:00Z'));
    expect(isActivityLookupIncomplete(map)).toBe(false);
  });
});
