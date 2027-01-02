import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { buildHabitPath, pathHabitIndex } from '../lib/plans/habit-path';

const water = {
  title: 'שתיית 2 כוסות מים לפני הארוחה', times_per_day: 3, floor_level: -2, max_level: 0,
  ladder: [{ level: -2, title: 'כוס לפני ארוחה אחת', times_per_day: 1 }, { level: -1, title: 'כוס לפני כל ארוחה', times_per_day: 3 }, { level: 0, title: '2 כוסות', times_per_day: 3 }],
};
const task = (level: number, history: unknown[] = [], definition: object = water) =>
  ({ definition, current_level: level, history, level: { level, title: 'עכשיו', times_per_day: 1 } }) as never;
const states = (t: never) => buildHabitPath(t).map((s) => s.state);

describe('habit path', () => {
  it('says "passed" only about a step the member really climbed from', () => {
    expect(states(task(0))).toEqual(['easier', 'easier', 'now']);
    expect(states(task(-1, [{ kind: 'level_change', from_level: -2, to_level: -1 }]))).toEqual(['passed', 'now', 'next']);
    // going down is not passing
    expect(states(task(-2, [{ kind: 'level_change', from_level: -1, to_level: -2 }]))).toEqual(['now', 'next', 'next']);
    expect(states(task(-1, [{ kind: 'level_change', from_level: -2, to_level: null }]))).toEqual(['easier', 'now', 'next']);
  });
  it('marks the full habit and always has one step of now', () => {
    expect(buildHabitPath(task(-1)).filter((s) => s.isFullHabit).map((s) => s.number)).toEqual([3]);
    for (const lv of [-5, -2, 0, 4]) expect(states(task(lv)).filter((s) => s === 'now')).toHaveLength(1);
    expect(states(task(0, [], { ...water, ladder: [], times_per_day: null }))).toEqual(['now']);
  });
  it('opens the habit that has real steps, main first, and never a missing one', () => {
    const h = (isMain: boolean, n: number) => ({ isMain, ladder: Array(n).fill(0) });
    expect(pathHabitIndex([])).toBe(-1);
    expect(pathHabitIndex([h(true, 1), h(false, 3), h(true, 3)])).toBe(2);
    expect(pathHabitIndex([h(false, 1), h(true, 1)])).toBe(1);
    expect(pathHabitIndex([h(true, 1), h(true, 1)])).toBe(0);
  });
});
