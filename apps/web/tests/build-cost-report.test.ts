import { describe, expect, it } from 'vitest';
import { buildAggregateCostReport, buildUserCostReport } from '@/lib/admin/build-cost-report';
import { estimateChatBackgroundUsd } from '@/lib/admin/cost-model';

type Row = Record<string, unknown>;
/** Just the read chain the report uses. */
function db(tables: Record<string, Row[]>) {
  return {
    from: (t: string) => {
      let rows = tables[t] ?? [];
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
        gte: (k: string, v: string) => ((rows = rows.filter((r) => String(r[k]) >= v)), q),
        range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res),
      };
      return q;
    },
  } as never;
}
const SINCE = '2026-12-01T00:00:00.000Z';
const usage = (user_id: string | null, feature: string, cost_usd: number, created_at = '2026-12-10T10:00:00.000Z', model = 'm/writer') => ({ user_id, feature, cost_usd, created_at, model });
const chat = (user_id: string, provider_cost_usd: number, created_at = '2026-12-10T10:00:05.000Z') => ({ user_id, role: 'assistant', model_name: 'm/writer', tokens_used: 1, metadata: { provider_cost_usd }, created_at });
const profiles = [{ id: 'a', full_name: 'A' }, { id: 'b', full_name: 'B' }, { id: 'idle', full_name: 'C' }];

describe('cost report', () => {
  const measured = db({
    profiles,
    // One reply each: billed once by the meter and stored again as a chat row.
    ai_interactions: [chat('a', 0.03), chat('b', 0.01)],
    ai_usage_events: [
      usage('a', 'chat', 0.03), usage('a', 'chat_router', 0.002), usage('a', 'notify:morning', 0.004),
      usage('b', 'chat_cheap', 0.01), usage(null, 'embeddings', 0.02),
    ],
  });

  it('counts a metered chat reply once', async () => {
    const r = await buildAggregateCostReport(measured, SINCE, 30);
    // 0.03 + 0.01 chat, 0.002 background, 0.004 notifications, 0.02 shared. Double counting would give 0.106.
    expect(r.totals.chatUsd).toBeCloseTo(0.04, 9);
    expect(r.totals.backgroundUsd).toBeCloseTo(0.002, 9);
    expect(r.totals.notificationsUsd).toBeCloseTo(0.004, 9);
    expect(r.totals.totalUsd).toBeCloseTo(0.066, 9);
    expect(r.averagePerActiveUser.totalUsd).toBeCloseTo(0.033, 9);
    expect(r.activeUsers).toBe(2);
  });

  it('one user\'s page shows the same numbers as the list, shared cost included', async () => {
    const all = await buildAggregateCostReport(measured, SINCE, 30);
    for (const id of ['a', 'b', 'idle']) {
      const one = await buildUserCostReport(measured, id, SINCE);
      expect(one.breakdown).toEqual(all.users.find((u) => u.userId === id)!.breakdown);
    }
    const a = await buildUserCostReport(measured, 'a', SINCE);
    expect(a.breakdown.sharedUsd).toBeCloseTo(0.01, 9);
    expect(a.breakdown.totalUsd).toBeCloseTo(0.046, 9);
    expect(a.counts.chatMessages).toBe(1);
    expect(a.byModel).toEqual([{ model: 'm/writer', usd: 0.03, messages: 1 }]);
  });

  it('still prices replies from before metering started', async () => {
    const mixed = db({ profiles, ai_interactions: [chat('a', 0.05, '2026-12-02T08:00:00.000Z'), chat('a', 0.03)], ai_usage_events: [usage('a', 'chat', 0.03)] });
    const r = await buildUserCostReport(mixed, 'a', SINCE);
    expect(r.breakdown.chatUsd).toBeCloseTo(0.08, 9);
    expect(r.breakdown.backgroundUsd).toBeCloseTo(estimateChatBackgroundUsd(1), 9);
    expect((await buildAggregateCostReport(mixed, SINCE, 30)).totals.totalUsd).toBeCloseTo(r.breakdown.totalUsd, 9);
  });
});
