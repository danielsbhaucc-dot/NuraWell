import { describe, expect, it } from 'vitest';
import { markTouchUnitReleased, markTouchUnitUsed, trackTouchUnit, withTouchBudgetScope } from '../lib/notifications/touch-budget-scope';

describe('touch budget scope', () => {
  it('gives the unit back when the send throws before any insert (LLM down)', async () => {
    const released: string[] = [];
    await expect(
      withTouchBudgetScope(async () => {
        trackTouchUnit('u1', async () => void released.push('u1'));
        throw new Error('all providers failed');
      })
    ).rejects.toThrow('all providers failed');
    expect(released).toEqual(['u1']);
  });

  it('keeps the unit when a notification was inserted, even if later code throws', async () => {
    const released: string[] = [];
    await expect(
      withTouchBudgetScope(async () => {
        trackTouchUnit('u1', async () => void released.push('u1'));
        markTouchUnitUsed('u1');
        throw new Error('post-insert bookkeeping failed');
      })
    ).rejects.toThrow();
    expect(released).toEqual([]);
  });

  it('in a cron loop releases only the users that got nothing, and never twice', async () => {
    const released: string[] = [];
    await withTouchBudgetScope(async () => {
      for (const u of ['a', 'b', 'c']) trackTouchUnit(u, async () => void released.push(u));
      markTouchUnitUsed('a');
      markTouchUnitReleased('b'); // dedupe path released it itself
    });
    expect(released).toEqual(['c']);
  });

  it('is a no-op outside a scope', () => {
    expect(() => trackTouchUnit('x', async () => undefined)).not.toThrow();
  });
});
