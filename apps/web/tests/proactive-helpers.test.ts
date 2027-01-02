import { describe, expect, it } from 'vitest';
import { orderLeastRecentlyTouched } from '../lib/notifications/least-recently-touched';
import { makeDeadline, selectAllPages, selectForUserChunksPaged } from '../lib/notifications/paged-select';
import { isCompleteSubscription, mergeDeviceSubscriptions, pushEndpointHash } from '../lib/push/subscriptions';
import { isDeadSubscriptionResult, pushDeepLink } from '../lib/push/deliver-after-notification';
import { kickoffWorkflowRunId } from '../lib/auth/schedule-almog-kickoff';

describe('orderLeastRecentlyTouched', () => {
  it('never-touched first, then oldest touch, ties by id', () => {
    const m = new Map<string, string | null>([
      ['c', '2026-12-01T10:00:00Z'],
      ['a', '2026-11-01T10:00:00Z'],
      ['b', null],
    ]);
    expect(orderLeastRecentlyTouched(['c', 'a', 'b', 'd'], m)).toEqual(['b', 'd', 'a', 'c']);
  });
});

describe('paged select', () => {
  const table = Array.from({ length: 2500 }, (_, i) => ({ i }));
  const q = (fail = -1) => () => ({
    range: async (from: number, to: number) =>
      from === fail ? { data: null, error: { message: 'boom' } } : { data: table.slice(from, to + 1), error: null },
  });
  it('walks every page', async () => {
    const { rows, truncated } = await selectAllPages(q());
    expect(rows).toHaveLength(2500);
    expect(truncated).toBe(false);
  });
  it('stops at maxRows and says so', async () => {
    const { rows, truncated } = await selectAllPages(q(), { maxRows: 1500 });
    expect(rows).toHaveLength(1500);
    expect(truncated).toBe(true);
  });
  it('fails closed on any page error', async () => {
    await expect(selectAllPages(q(1000), { label: 't' })).rejects.toThrow(/t: boom/);
    await expect(selectForUserChunksPaged(['u1', 'u2'], () => q(0)())).rejects.toThrow(/boom/);
  });
  it('deadline', () => {
    let t = 0;
    const d = makeDeadline(100, () => t);
    expect(d.expired()).toBe(false);
    t = 100;
    expect(d.expired()).toBe(true);
    expect(d.remainingMs()).toBe(0);
  });
});

describe('push subscriptions', () => {
  const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(16) } });
  it('one entry per endpoint, table rows first, legacy only as fallback', () => {
    const e1 = 'https://fcm.googleapis.com/fcm/send/1';
    const e2 = 'https://fcm.googleapis.com/fcm/send/2';
    const rows = [
      { id: 'r1', endpoint_hash: pushEndpointHash(e1), subscription: sub(e1) },
      { id: 'r2', endpoint_hash: pushEndpointHash(e2), subscription: sub(e2) },
      { id: 'bad', endpoint_hash: 'x', subscription: { endpoint: '' } },
    ];
    expect(mergeDeviceSubscriptions(rows, sub(e1)).map((d) => d.id)).toEqual(['r1', 'r2']);
    const withLegacy = mergeDeviceSubscriptions(rows.slice(0, 1), sub(e2));
    expect(withLegacy.map((d) => d.id)).toEqual(['r1', null]);
    expect(isCompleteSubscription({ endpoint: e1, keys: { p256dh: 'x' } })).toBe(false);
  });
  it('only a real 404/410 marks a device dead — never the preview block', () => {
    expect(isDeadSubscriptionResult({ ok: false, statusCode: 410 })).toBe(true);
    expect(isDeadSubscriptionResult({ ok: false, statusCode: 404 })).toBe(true);
    expect(isDeadSubscriptionResult({ ok: false, error: 'outbound_blocked_in_preview', statusCode: 410 })).toBe(false);
    expect(isDeadSubscriptionResult({ ok: false, error: 'outbound_blocked_in_preview' })).toBe(false);
    expect(isDeadSubscriptionResult({ ok: false, statusCode: 500 })).toBe(false);
  });
  it('deep link carries the notification id', () => {
    expect(pushDeepLink('/journey', 'n-1')).toBe('/journey?n=n-1');
    expect(pushDeepLink('/plans?tab=a', 'n-1')).toBe('/plans?tab=a&n=n-1');
    expect(pushDeepLink(undefined, undefined)).toBe('/home');
    expect(pushDeepLink('https://evil.example', 'x')).toBe('/home?n=x');
  });
});

describe('kickoff run id', () => {
  it('signup kickoff: one run per user regardless of which route scheduled it', () => {
    expect(kickoffWorkflowRunId('u1')).toBe('kickoff-u1');
    expect(kickoffWorkflowRunId('u1', 'post_verify')).toBe('kickoff-u1');
  });
  it('other sources are per day; retries with an attempt get their own id', () => {
    const now = new Date('2026-12-03T10:00:00Z');
    expect(kickoffWorkflowRunId('u1', 'journey_step_completed', 0, now)).toBe('kickoff-u1-journey_step_completed-2026-12-03');
    expect(kickoffWorkflowRunId('u1', 'post_verify', 2)).toBe('kickoff-u1-a2');
  });
});
