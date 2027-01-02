import { describe, expect, it } from 'vitest';
import { buildDailyStep } from '../lib/ai/daily-step/load';
import { bestPartFromTitle, dailyStepForAlmog, parseDailyStepMemory, pickDailyStep, rememberAnswer, weekOfAnswers, type DailyStepLogEntry, type DailyStepSignals, type DailyStepTask } from '../lib/ai/daily-step/core';

const NOW = new Date('2026-12-25T09:00:00Z'); // 11:00 in Israel
const TODAY = '2026-12-25';
const task = (id: string, over: Partial<DailyStepTask> = {}): DailyStepTask => ({
  assignmentId: id, title: `משימה ${id}`, isMain: false, doneToday: 0, targetToday: 1, streakDays: 0, missedRecentDays: 0, canStepDown: false, target: { type: 'plan', assignmentId: id }, ...over,
});
const entry = (key: string, answer: DailyStepLogEntry['answer'], date = TODAY): DailyStepLogEntry => ({ date, key, kind: 'task', title: key, answer });
const signals = (over: Partial<DailyStepSignals> = {}): DailyStepSignals => ({ todayKey: TODAY, now: NOW, tasks: [], memory: null, weakestTime: null, lowDay: false, helped: null, strategy: null, ...over });

describe('daily step: choosing', () => {
  it('puts a task that keeps slipping before the main task, and offers the smaller version only when one exists', () => {
    const step = pickDailyStep(signals({ tasks: [task('main', { isMain: true }), task('slip', { missedRecentDays: 3, canStepDown: true })] }));
    expect(step).toMatchObject({ key: 'task:slip', kind: 'rescue', easeAssignmentId: 'slip' });
    expect(pickDailyStep(signals({ tasks: [task('main', { isMain: true })] })).easeAssignmentId).toBeNull();
  });

  it('on an overloaded day protects what works instead of reopening what fails', () => {
    const tasks = [task('slip', { missedRecentDays: 2 }), task('run', { streakDays: 5 })];
    expect(pickDailyStep(signals({ tasks, lowDay: true })).key).toBe('task:run');
  });

  it('"not today" moves on today and lowers the task on later days', () => {
    const tasks = [task('a', { isMain: true }), task('b', { streakDays: 2 })];
    expect(pickDailyStep(signals({ tasks })).key).toBe('task:a');
    expect(pickDailyStep(signals({ tasks, memory: { log: [entry('task:a', 'later')] } })).key).toBe('task:b');
    const twice = [entry('task:a', 'later', '2026-12-23'), entry('task:a', 'later', '2026-12-24')];
    expect(pickDailyStep(signals({ tasks, memory: { log: twice } })).key).toBe('task:b');
  });

  it('does not push an evening task in the morning when something else fits now', () => {
    const tasks = [task('dinner', { streakDays: 9, isMain: true, bestPart: bestPartFromTitle('הליכה אחרי ארוחת הערב') }), task('water')];
    expect(pickDailyStep(signals({ tasks })).key).toBe('task:water');
    expect(pickDailyStep(signals({ tasks, now: new Date('2026-12-25T18:00:00Z') })).key).toBe('task:dinner');
    expect(pickDailyStep(signals({ tasks: [tasks[0]] })).why).toContain('לערב');
  });

  it('a weekly or one-time task is never called missed, and is gone once done this week', () => {
    const plan = (over: object) => [{ id: 'w', status: 'accepted', is_main: false, level: { title: 'לקבוע תור' }, definition: { schedule: 'one_time', stable_key: 'x' }, doneToday: 0, targetToday: 1, streakDays: 0, canStepDown: false, accepted_at: '2026-12-01T08:00:00Z', recentDoneDays: [], ...over }];
    const build = (over: object) => buildDailyStep({ plan: plan(over) as never, aiContext: null, weakestTime: null, sosMemory: [], strategy: { next_best_action: '' } as never, now: NOW });
    expect(build({})).toMatchObject({ key: 'task:w', kind: 'task' });
    const after = build({ recentDoneDays: ['2026-12-23'] });
    expect(after.key).not.toBe('task:w');
    expect(after.week[4]).toBe('done');
  });

  it('never invents a chore once the day is done', () => {
    expect(pickDailyStep(signals({ tasks: [task('a', { doneToday: 1 })], helped: { text: 'כוס מים', taskTitle: null } })).kind).toBe('closed');
  });

  it('uses the nightly strategy only while it is fresh', () => {
    const strategy = (updatedAt: string) => ({ text: 'לשבת לאכול בלי מסך', updatedAt, isDefault: false });
    expect(pickDailyStep(signals({ strategy: strategy('2026-12-23T03:00:00Z') })).kind).toBe('strategy');
    expect(pickDailyStep(signals({ strategy: strategy('2026-10-26T03:00:00Z') })).kind).toBe('start');
  });
});

describe('daily step: memory', () => {
  it('keeps one answer per step per day and drops malformed entries', () => {
    const memory = rememberAnswer({ log: [entry('task:a', 'later')] }, entry('task:a', 'done'));
    expect(memory.log).toHaveLength(1);
    expect(parseDailyStepMemory({ log: [...memory.log, { date: 5 }, null, 'x'] }).log).toEqual(memory.log);
    expect(parseDailyStepMemory('garbage').log).toEqual([]);
  });

  it('week strip ends today and a done step wins the day', () => {
    const log = [entry('x', 'done', '2026-12-19'), entry('x', 'done', '2026-12-10'), entry('a', 'later'), entry('b', 'done')];
    expect(weekOfAnswers({ log }, TODAY)).toEqual(['done', null, null, null, null, null, 'done']);
  });

  it('tells Almog about today and about what is postponed again and again', () => {
    const line = dailyStepForAlmog({ log: [entry('הליכה', 'later', '2026-12-23'), entry('הליכה', 'later', '2026-12-24'), entry('מים', 'done')] }, TODAY);
    expect(line).toContain('"מים": בוצע');
    expect(line).toContain('"הליכה" (2 פעמים)');
    expect(dailyStepForAlmog(null, TODAY)).toBeNull();
  });
});
