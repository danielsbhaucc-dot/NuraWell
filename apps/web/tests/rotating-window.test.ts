import { describe, expect, it } from 'vitest';
import { selectRotatingWindow, shuffledForCap } from '../lib/notifications/rotating-window';

const ids = ['a', 'b', 'c', 'd', 'e'];
function fake(bound: { op: 'gte' | 'lt'; pivot: string; limit: number }) {
  const rows = ids.filter((id) => (bound.op === 'gte' ? id >= bound.pivot : id < bound.pivot)).slice(0, bound.limit);
  return Promise.resolve({ data: rows.map((id) => ({ id })), error: null });
}

describe('selectRotatingWindow', () => {
  it('starts at the pivot and wraps to the start', async () => {
    const res = await selectRotatingWindow(fake, 3, 'd');
    expect(res.data?.map((r) => r.id)).toEqual(['d', 'e', 'a']);
  });
  it('different pivots give different users the capped slots', async () => {
    const a = await selectRotatingWindow(fake, 2, 'a');
    const c = await selectRotatingWindow(fake, 2, 'c');
    expect(a.data?.map((r) => r.id)).toEqual(['a', 'b']);
    expect(c.data?.map((r) => r.id)).toEqual(['c', 'd']);
  });
  it('passes an error through', async () => {
    const res = await selectRotatingWindow(() => Promise.resolve({ data: null, error: { message: 'boom' } }), 3, 'a');
    expect(res.error?.message).toBe('boom');
  });
});

describe('shuffledForCap', () => {
  it('keeps every item and does not touch the input', () => {
    const input = [1, 2, 3, 4, 5];
    const out = shuffledForCap(input, () => 0);
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
    expect(out).not.toEqual(input);
  });
});
