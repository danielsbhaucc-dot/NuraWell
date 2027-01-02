import { describe, expect, it } from 'vitest';
import { almogTaskLadder, findPlanTask, formatIsraelWhen, resolveAgentFireAt } from '../lib/ai/agent/actions';
import {
  AGENT_MAX_ACTIONS_PER_DAY,
  agentCycleSkipReason,
  formatAgentSnapshot,
  sanitizeAgentDecision,
  soundsLikeASystem,
  taskSignalsFromEvents,
  type AgentSnapshot,
  type SnapshotTask,
} from '../lib/ai/agent/brain-core';
import { hasAgentActionIntent, isAnswerToAlmogOffer } from '../lib/ai/agent/chat-tools';
import { ladderChangeMessage } from '../lib/ai/agent/human-voice';
import { isUserRequestedReminder } from '../lib/ai/almog-commitments/drain-reminders';
import { resolveLadder, stepDown } from '../lib/tasks/ladder';
import { PLAIN_SENTINELS } from '../lib/crypto/pii-fields';
import { FIELD_V2_TABLES, encryptedTable } from '../lib/security/field-registry';
import type { PlanTask } from '../lib/tasks/index';

const task = (over: Partial<SnapshotTask> = {}): SnapshotTask => ({
  title: 'כוס מים לפני ארוחה',
  isMain: true,
  doneToday: 0,
  targetToday: 1,
  streakDays: 0,
  missedRecentDays: 0,
  daysSinceDone: 1,
  canStepDown: true,
  canStepUp: true,
  successDaysAtLevel: 0,
  levelChangedHoursAgo: null,
  ...over,
});

const snap = (over: Partial<AgentSnapshot> = {}): AgentSnapshot => ({
  firstName: 'דנה',
  gender: 'female',
  recentConversation: [{ who: 'user', ago: '3 שעות', text: 'הערב היה קשה עם הנשנושים' }],
  israelHour: 11,
  israelNowLocal: '2026-12-21 11:00',
  weekdayHe: 'יום שני',
  daysSinceActive: 1,
  minutesSinceUserChat: 600,
  hoursSinceLastCycle: 10,
  touchesToday: 0,
  lastTouchText: null,
  agentActionsToday: 0,
  paused: false,
  calendarQuiet: false,
  mainGoal: 'לרדת 5 ק״ג',
  currentFocus: null,
  mainBlocker: 'נשנושים בערב',
  mood: null,
  coachingStyle: 'חבר חם',
  plan: [task()],
  pendingReminders: [],
  openBlockers: [],
  recentAgentActions: [],
  hasOpenProposal: false,
  ...over,
});

describe('resolveAgentFireAt', () => {
  // 2026-12-21 09:00 UTC = 11:00 Israel (winter, UTC+2)
  const now = new Date('2026-12-21T09:00:00Z');
  it('relative minutes, clamped to at least 2 minutes ahead', () => {
    expect(resolveAgentFireAt({ in_minutes: 60 }, now)).toBe('2026-12-21T10:00:00.000Z');
    expect(resolveAgentFireAt({ in_minutes: 1 }, now)).toBe('2026-12-21T09:02:00.000Z');
  });
  it('Israel wall clock → UTC (DST-aware)', () => {
    expect(resolveAgentFireAt({ israel_local: '2026-12-22 08:00' }, now)).toBe('2026-12-22T06:00:00.000Z');
    expect(resolveAgentFireAt({ israel_local: '2026-12-30 08:00' }, now)).toBe('2026-12-30T06:00:00.000Z');
  });
  it('rejects garbage and more than 14 days ahead', () => {
    expect(resolveAgentFireAt({ israel_local: 'מחר בבוקר' }, now)).toBeNull();
    expect(resolveAgentFireAt({}, now)).toBeNull();
    expect(resolveAgentFireAt({ israel_local: '2027-02-01 08:00' }, now)).toBeNull();
  });
  it('avoidNight moves 22:00–07:59 to the next 08:30', () => {
    // 23:00 Israel → next day 08:30
    expect(resolveAgentFireAt({ israel_local: '2026-12-21 23:00' }, now, { avoidNight: true })).toBe('2026-12-22T06:30:00.000Z');
    // 06:00 Israel → same day 08:30
    expect(resolveAgentFireAt({ israel_local: '2026-12-22 06:00' }, now, { avoidNight: true })).toBe('2026-12-22T06:30:00.000Z');
    // explicit chat request keeps 23:00
    expect(resolveAgentFireAt({ israel_local: '2026-12-21 23:00' }, now)).toBe('2026-12-21T21:00:00.000Z');
  });
  it('never puts Almog\'s own follow-up on Shabbat (moves to Sunday morning)', () => {
    // Saturday 2026-12-26 11:00 Israel → Sunday 2026-12-27 08:30 Israel (06:30Z)
    expect(resolveAgentFireAt({ israel_local: '2026-12-26 11:00' }, now, { avoidNight: true })).toBe('2026-12-27T06:30:00.000Z');
    // explicit chat request is kept
    expect(resolveAgentFireAt({ israel_local: '2026-12-26 11:00' }, now)).toBe('2026-12-26T09:00:00.000Z');
  });
  it('formats when in Hebrew', () => {
    expect(formatIsraelWhen('2026-12-21T16:30:00Z', now)).toBe('היום ב-18:30');
    expect(formatIsraelWhen('2026-12-22T06:00:00Z', now)).toBe('מחר ב-08:00');
    expect(formatIsraelWhen('2026-12-24T07:00:00Z', now)).toBe('ב-24/12 ב-09:00');
  });
});

describe('agent cycle skip rules (no LLM spent)', () => {
  it('runs on a normal daytime snapshot', () => {
    expect(agentCycleSkipReason(snap())).toBeNull();
  });
  it('skips by safety pause, Shabbat/holiday, night, cooldown, live chat, dormancy, exhausted budget', () => {
    expect(agentCycleSkipReason(snap({ calendarQuiet: true }))).toBe('shabbat_or_holiday');
    expect(agentCycleSkipReason(snap({ paused: true }))).toBe('paused');
    expect(agentCycleSkipReason(snap({ israelHour: 22 }))).toBe('night');
    expect(agentCycleSkipReason(snap({ israelHour: 7 }))).toBe('night');
    expect(agentCycleSkipReason(snap({ hoursSinceLastCycle: 2 }))).toBe('cooldown');
    expect(agentCycleSkipReason(snap({ minutesSinceUserChat: 30 }))).toBe('in_conversation');
    expect(agentCycleSkipReason(snap({ daysSinceActive: 20 }))).toBe('dormant');
    expect(agentCycleSkipReason(snap({ touchesToday: 3, agentActionsToday: AGENT_MAX_ACTIONS_PER_DAY }))).toBe('nothing_left_today');
    // the 3 daily runs are 3h apart — the cooldown must never cancel a scheduled run
    expect(agentCycleSkipReason(snap({ hoursSinceLastCycle: 2.99 }))).toBeNull();
  });
});

describe('sanitizeAgentDecision', () => {
  const ease = { type: 'change_task_level', task: 'כוס מים', direction: 'easier', reason: 'שלושה ימים בלי ביצוע' };
  const follow = { type: 'schedule_followup', text: 'איך הלך עם המים היום?', israel_local: '2026-12-21 18:30', reason: 'מעקב' };
  const add = { type: 'add_task', title: 'הליכה של 10 דקות', reason: 'סיכמנו בשיחה' };

  it('keeps valid actions and a message', () => {
    const d = sanitizeAgentDecision(
      { observation: 'תקוע', actions: [ease, follow], message: { body: 'המים לא נכנסו השבוע, אז הורדתי לחצי כוס. ננסה ככה?' } },
      snap()
    );
    expect(d.actions.map((a) => a.type)).toEqual(['change_task_level', 'schedule_followup']);
    // the sender is the title — a text from Almog, not a labelled notification
    expect(d.message).toEqual({ title: 'אלמוג', body: 'המים לא נכנסו השבוע, אז הורדתי לחצי כוס. ננסה ככה?' });
  });
  it('drops a message that sounds like a system', () => {
    for (const body of ['המשימה נוספה לתוכנית שלך בהצלחה.', 'המערכת עדכנה את התוכנית שלך היום.', 'בוצע שינוי ברמת המשימה שלך.'])
      expect(sanitizeAgentDecision({ message: { body } }, snap()).message, body).toBeNull();
    expect(soundsLikeASystem('ראיתי שהערב היה קשה. איך את עכשיו?')).toBe(false);
  });
  it('leaves a task whose level changed in the last 72h alone', () => {
    const fresh = snap({ plan: [task({ missedRecentDays: 3, levelChangedHoursAgo: 20 })] });
    expect(sanitizeAgentDecision({ actions: [ease] }, fresh).actions).toEqual([]);
    const old = snap({ plan: [task({ missedRecentDays: 3, levelChangedHoursAgo: 100 })] });
    expect(sanitizeAgentDecision({ actions: [ease] }, old).actions).toHaveLength(1);
  });
  it('caps per cycle and per day, one add_task, no add on a full plan, no harder on a failing task', () => {
    expect(sanitizeAgentDecision({ actions: [ease, follow, add] }, snap()).actions).toHaveLength(2);
    expect(sanitizeAgentDecision({ actions: [ease, follow] }, snap({ agentActionsToday: AGENT_MAX_ACTIONS_PER_DAY - 1 })).actions).toHaveLength(1);
    expect(sanitizeAgentDecision({ actions: [add, { ...add, title: 'עוד משימה' }] }, snap()).actions).toHaveLength(1);
    const full = snap({ plan: [1, 2, 3, 4, 5].map((i) => task({ title: `משימה ${i}` })) });
    expect(sanitizeAgentDecision({ actions: [add] }, full).actions).toEqual([]);
    const failing = snap({ plan: [task({ missedRecentDays: 2 })] });
    expect(sanitizeAgentDecision({ actions: [{ ...ease, direction: 'harder' }] }, failing).actions).toEqual([]);
    const floor = snap({ plan: [task({ canStepDown: false })] });
    expect(sanitizeAgentDecision({ actions: [ease] }, floor).actions).toEqual([]);
  });
  it('rejects malformed input and no message when the day is full', () => {
    expect(sanitizeAgentDecision(null, snap())).toEqual({ observation: '', actions: [], message: null });
    expect(sanitizeAgentDecision({ actions: [{ type: 'delete_account' }, { ...follow, israel_local: 'tomorrow' }] }, snap()).actions).toEqual([]);
    expect(sanitizeAgentDecision({ message: { body: 'מה שלומך היום? רציתי לבדוק.' } }, snap({ touchesToday: 3 })).message).toBeNull();
  });
});

describe('task signals from events', () => {
  it('counts missed days in the last 5 full days since acceptance, and days since done', () => {
    expect(taskSignalsFromEvents(['2026-12-20', '2026-12-18'], '2026-12-21', '2026-12-01')).toEqual({ missedRecentDays: 3, daysSinceDone: 1 });
    expect(taskSignalsFromEvents([], '2026-12-21', '2026-12-19')).toEqual({ missedRecentDays: 2, daysSinceDone: null });
    expect(taskSignalsFromEvents(['2026-12-21'], '2026-12-21', null)).toEqual({ missedRecentDays: 5, daysSinceDone: 0 });
  });
});

describe('snapshot prompt', () => {
  it('shows gender, the last conversation, the plan, and that undone actions must not be repeated', () => {
    const text = formatAgentSnapshot(snap({ recentAgentActions: [{ ago: 'יום', summary: 'הקלתי: חצי כוס', status: 'undone' }] }));
    expect(text).toContain('לשון נקבה');
    expect(text).toContain('הערב היה קשה עם הנשנושים');
    expect(text).toContain('כוס מים לפני ארוחה');
    expect(text).toContain('המשתמש ביטל');
  });
});

describe('chat action intent', () => {
  it('detects requests to act', () => {
    for (const t of ['תזכיר לי מחר ב-8 לשתות מים', 'תוסיף לי את זה לתוכנית', 'סגור, בוא נעשה את זה', 'המטרה החדשה שלי היא ללכת כל יום', 'תבדוק איתי בערב'])
      expect(hasAgentActionIntent(t), t).toBe(true);
  });
  it('ignores plain conversation', () => {
    for (const t of ['היה לי יום קשה', 'מה דעתך על פסטה?', '', 'תודה'])
      expect(hasAgentActionIntent(t), t).toBe(false);
  });
  it('a short yes to Almog\'s suggestion is an agreement to act', () => {
    const offer = 'מה דעתך שנכניס כוס מים לפני כל ארוחה?';
    for (const t of ['כן', 'אוקיי בוא', 'סבבה 👍', 'נשמע טוב', 'יאללה'])
      expect(isAnswerToAlmogOffer(t, offer), t).toBe(true);
    expect(isAnswerToAlmogOffer('כן', 'כל הכבוד על היום.')).toBe(false);
    expect(isAnswerToAlmogOffer('היה לי יום קשה', offer)).toBe(false);
  });
});

describe('findPlanTask', () => {
  const pt = (id: string, title: string, is_main = false) =>
    ({ id, status: 'accepted', is_main, level: { level: 0, title, times_per_day: 1 }, definition: { title } }) as unknown as PlanTask;
  const plan = [pt('a', 'כוס מים לפני ארוחה', true), pt('b', 'הליכה 10 דקות')];
  it('matches by words, falls back to the only/main task', () => {
    expect(findPlanTask(plan, 'הליכה')?.id).toBe('b');
    expect(findPlanTask(plan, '')?.id).toBe('a');
    expect(findPlanTask(plan, 'יוגה')).toBeNull();
    expect(findPlanTask([plan[1]!], 'יוגה')?.id).toBe('b');
  });
});

describe('privacy wiring', () => {
  it('encrypts the action log text and keeps the agent task marker plain', () => {
    expect(FIELD_V2_TABLES).toContain('almog_agent_actions');
    expect(Object.keys(encryptedTable('almog_agent_actions')?.columns ?? {}).sort()).toEqual(['reason', 'summary', 'undo']);
    expect(PLAIN_SENTINELS.has('almog_agent')).toBe(true);
  });
});

describe('tasks Almog gives can be eased', () => {
  it('get a one-step-easier level, so "קשה לי" / the monitor / the agent work on them', () => {
    const def = { title: 'כוס מים לפני ארוחה', times_per_day: 1, ladder: almogTaskLadder('כוס מים לפני ארוחה', 'חצי כוס מים לפני ארוחה'), floor_level: -1, max_level: 0 };
    expect(resolveLadder(def).map((l) => l.level)).toEqual([-1, 0]);
    const down = stepDown(def, 0);
    expect(down.ok && down.level.title).toBe('חצי כוס מים לפני ארוחה');
    expect(almogTaskLadder('הליכה 10 דקות')[0]!.title).toContain('הליכה 10 דקות');
  });
});

describe('reminders: whose initiative', () => {
  it('a reminder the user asked for is theirs; Almog\'s own reminder / follow-up is his initiative', () => {
    expect(isUserRequestedReminder({ kind: 'reminder', source: null, metadata: null })).toBe(true);
    expect(isUserRequestedReminder({ kind: 'reminder', source: 'almog_agent_reminder', metadata: { agent_origin: 'chat' } })).toBe(true);
    expect(isUserRequestedReminder({ kind: 'reminder', source: 'almog_agent_reminder', metadata: { agent_origin: 'agent_cycle' } })).toBe(false);
    expect(isUserRequestedReminder({ kind: 'followup', source: null, metadata: null })).toBe(false);
  });
});

describe('human voice', () => {
  it('names the task, gets gender right, and varies by day', () => {
    const base = { firstName: 'דנה', taskTitle: 'חצי כוס מים', direction: 'harder' as const };
    const all = new Set(Array.from({ length: 20 }, (_, d) => ladderChangeMessage({ ...base, gender: 'female', seed: `u|2026-12-${d + 1}` })));
    expect(all.size).toBeGreaterThan(1);
    for (const m of all) {
      expect(m).toContain('"חצי כוס מים"');
      expect(m).not.toMatch(/אתה סוחב|תגיד /);
      expect(soundsLikeASystem(m)).toBe(false);
    }
  });
});
