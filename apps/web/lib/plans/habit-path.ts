/** One habit as a path of real steps: the lesson, the easier steps, the step of now, and the full habit. Pure. */
import type { PlanTask } from '@/lib/module-api/journey/lib-tasks';
import { resolveLadder } from '@/lib/module-api/journey/lib-tasks-ladder';

export type StepStop = {
  level: number;
  number: number;
  title: string;
  /** passed: the member lived at this step and moved up. easier: kept for a hard day. */
  state: 'passed' | 'easier' | 'now' | 'next';
  /** level 0, the habit as the lesson taught it */
  isFullHabit: boolean;
};

export function buildHabitPath(t: Pick<PlanTask, 'definition' | 'current_level' | 'history' | 'level'>): StepStop[] {
  const { definition: d, current_level: now } = t;
  const levels = resolveLadder(d).filter((l) => l.level >= d.floor_level && l.level <= d.max_level);
  // a level that no longer exists in the ladder must still leave the member with a step of now
  if (!levels.some((l) => l.level === now)) return [{ level: now, number: 1, title: t.level.title, state: 'now', isFullHabit: now === 0 }];
  const climbedFrom = new Set(
    t.history.filter((h) => h.kind === 'level_change' && h.from_level !== null && (h.to_level ?? h.from_level) > h.from_level).map((h) => h.from_level)
  );
  return levels.map((l, i) => ({
    level: l.level,
    number: i + 1,
    title: l.title,
    state: l.level === now ? 'now' : l.level > now ? 'next' : climbedFrom.has(l.level) ? 'passed' : 'easier',
    isFullHabit: l.level === 0,
  }));
}

/** Which habit opens as a path: one with real steps first, the member's main habit before others. Does not change during the day. */
export function pathHabitIndex(habits: ReadonlyArray<{ isMain: boolean; ladder: readonly unknown[] }>): number {
  const rank = (h: (typeof habits)[number]) => (h.ladder.length > 1 ? 2 : 0) + (h.isMain ? 1 : 0);
  let best = habits.length ? 0 : -1;
  habits.forEach((h, i) => { if (rank(h) > rank(habits[best]!)) best = i; });
  return best;
}
