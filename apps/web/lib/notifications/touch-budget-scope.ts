/**
 * Tracks the daily-touch-budget units taken by gateAlmogUserFacingTouch during one send (or one cron run).
 *
 * The gate takes a unit *before* the message is generated. When the model fails, the insert errors, or the
 * sender returns without inserting, that unit used to stay taken: a provider outage at 08:00 plus QStash
 * retries left the user "fatigued" for the whole day with nothing sent. Inside withTouchBudgetScope, every
 * unit not followed by a real insertNotification for that user (or an explicit release) is given back when
 * the scope ends, thrown or not. No dependencies, so deliver.ts can import it without a cycle.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

type TrackedUnit = { userId: string; release: () => Promise<void>; settled: boolean };

const scope = new AsyncLocalStorage<TrackedUnit[]>();

/** called by the gate after it consumed a unit */
export function trackTouchUnit(userId: string, release: () => Promise<void>): void {
  scope.getStore()?.push({ userId, release, settled: false });
}

/** a notification for this user was inserted (not deduped): the oldest open unit is spent */
export function markTouchUnitUsed(userId: string): void {
  const unit = scope.getStore()?.find((u) => u.userId === userId && !u.settled);
  if (unit) unit.settled = true;
}

/** the caller gave the unit back itself (dedupe path): don't release it twice */
export function markTouchUnitReleased(userId: string): void {
  markTouchUnitUsed(userId);
}

export async function withTouchBudgetScope<T>(run: () => Promise<T>): Promise<T> {
  if (scope.getStore()) return run(); // nested: the outer scope settles
  const units: TrackedUnit[] = [];
  try {
    return await scope.run(units, run);
  } finally {
    for (const unit of units) {
      if (unit.settled) continue;
      unit.settled = true;
      await unit.release().catch(() => undefined);
    }
  }
}
