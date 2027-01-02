/**
 * "צעד קטן להיום", pure part (no DB, no LLM).
 *
 * The step is chosen from the user's LIVE plan every time home loads: what keeps slipping, which streak is at
 * stake, the main task, the hour they told us is hardest, and what they answered on previous days. It costs no
 * LLM call. The nightly mentorship strategy is only one input, used while it is fresh (it once showed the same
 * sentence for two months because nothing checked its age).
 *
 * Answers are remembered in profiles.ai_context.daily_step (encrypted) and read by Almog in chat and by the
 * background agent, see dailyStepForAlmog.
 */

import { partOfDayInIsrael, type PartOfDay } from '../momentum-psychology';

export type DailyStepKind = 'rescue' | 'streak' | 'task' | 'helped' | 'strategy' | 'closed' | 'start';
export type DailyStepAnswer = 'done' | 'easier' | 'later';

/** How the client completes the step through the existing task endpoints. */
export type DailyStepTarget =
  | { type: 'journey'; stepId: string; taskId: string }
  | { type: 'almog'; assignmentId: string }
  | { type: 'plan'; assignmentId: string }
  | { type: 'none' };

export type DailyStep = {
  key: string;
  kind: DailyStepKind;
  title: string;
  /** one factual sentence: why this step, today */
  why: string;
  target: DailyStepTarget;
  /** current streak of this task, before today's completion */
  streakDays: number;
  /** user_task_assignments.id when one ladder step down is possible */
  easeAssignmentId: string | null;
};

/** What the card gets: the step plus the last week and the best live streak (for the greeting). */
export type DailyStepView = DailyStep & { week: Array<DailyStepAnswer | null>; topStreak: number };

export type DailyStepLogEntry = { date: string; key: string; kind: DailyStepKind; title: string; answer: DailyStepAnswer };
export type DailyStepMemory = { log: DailyStepLogEntry[] };

export const DAILY_STEP_LOG_MAX = 21;
export const STRATEGY_FRESH_DAYS = 7;

export type DailyStepTask = {
  assignmentId: string;
  title: string;
  isMain: boolean;
  doneToday: number;
  targetToday: number;
  streakDays: number;
  missedRecentDays: number;
  canStepDown: boolean;
  target: DailyStepTarget;
  /** the part of the day this task belongs to, when its name says so */
  bestPart?: 'morning' | 'evening' | null;
};

export type DailyStepSignals = {
  todayKey: string;
  now: Date;
  tasks: DailyStepTask[];
  memory: DailyStepMemory | null;
  /** profiles.weakest_time_of_day */
  weakestTime: string | null;
  /** user marked today as overloaded */
  lowDay: boolean;
  /** last strategy that helped in a hard moment */
  helped: { text: string; taskTitle: string | null } | null;
  strategy: { text: string; updatedAt: string; isDefault: boolean } | null;
};

const DAY_MS = 86_400_000;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS);

export function parseDailyStepMemory(raw: unknown): DailyStepMemory {
  const log = raw && typeof raw === 'object' && Array.isArray((raw as { log?: unknown }).log) ? (raw as { log: unknown[] }).log : [];
  return {
    log: log
      .filter((e): e is DailyStepLogEntry => {
        const x = e as Partial<DailyStepLogEntry> | null;
        return Boolean(x && typeof x.date === 'string' && typeof x.key === 'string' && typeof x.title === 'string' && (x.answer === 'done' || x.answer === 'easier' || x.answer === 'later'));
      })
      .slice(-DAILY_STEP_LOG_MAX),
  };
}

/** One answer per step per day: answering again replaces the earlier answer. */
export function rememberAnswer(memory: DailyStepMemory, entry: DailyStepLogEntry): DailyStepMemory {
  const rest = memory.log.filter((e) => !(e.date === entry.date && e.key === entry.key));
  return { log: [...rest, entry].slice(-DAILY_STEP_LOG_MAX) };
}

const HARD_HOUR: Record<string, { label: string; before: PartOfDay[] }> = {
  morning: { label: 'בבוקר', before: ['night'] },
  noon: { label: 'בצהריים', before: ['morning'] },
  afternoon: { label: 'אחר הצהריים', before: ['morning', 'noon'] },
  evening_night: { label: 'בערב', before: ['morning', 'noon'] },
};

/** "after dinner" is not a step for 8 in the morning. Only clear words count; anything else fits any hour. */
export function bestPartFromTitle(title: string): 'morning' | 'evening' | null {
  if (/ארוחת הערב|ארוחת ערב|בערב|לפני השינה|לפני שינה|בלילה/.test(title)) return 'evening';
  if (/ארוחת הבוקר|ארוחת בוקר|בבוקר|כשקמים/.test(title)) return 'morning';
  return null;
}

function daysHe(n: number): string {
  return n === 1 ? 'יום אחד' : n === 2 ? 'יומיים' : `${n} ימים`;
}

/** Points for a task. Behaviour first (slipping, streak), then the user's own answers. */
function scoreTask(t: DailyStepTask, s: DailyStepSignals, part: PartOfDay): number {
  let score = t.isMain ? 10 : 0;
  if (t.missedRecentDays >= 2) score += 14 + t.missedRecentDays;
  if (t.streakDays >= 2) score += Math.min(t.streakDays, 10) + (part === 'evening' || part === 'night' ? 8 : 2);
  if (t.targetToday > 1 && t.doneToday > 0) score += 4;
  // not yet time for it, or its time passed: anything that fits now comes first
  if ((t.bestPart === 'evening' && (part === 'morning' || part === 'noon')) || (t.bestPart === 'morning' && (part === 'evening' || part === 'night'))) score -= 30;
  // overloaded day: protect what already works, do not reopen what keeps failing
  if (s.lowDay) score += t.streakDays >= 2 ? 8 : t.canStepDown ? 0 : -6;
  for (const e of s.memory?.log ?? []) {
    if (e.key !== `task:${t.assignmentId}`) continue;
    const ago = dayDiff(s.todayKey, e.date);
    if (ago < 1 || ago > 7) continue;
    if (e.answer === 'done') score += 1;
    if (e.answer === 'later') score -= 5;
  }
  return score;
}

function whyTask(t: DailyStepTask, s: DailyStepSignals, part: PartOfDay): { kind: DailyStepKind; why: string } {
  const hard = s.weakestTime ? HARD_HOUR[s.weakestTime] : undefined;
  if (t.bestPart === 'evening' && (part === 'morning' || part === 'noon')) return { kind: 'task', why: 'זה מחכה לך לערב. עד אז אין מה למהר.' };
  if (s.lowDay) return { kind: 'task', why: 'היום עמוס, אז רק הדבר האחד הזה. השאר יכול לחכות.' };
  if (t.missedRecentDays >= 2) {
    const base = `לא יצא ב־${t.missedRecentDays} מתוך 5 הימים האחרונים.`;
    return { kind: 'rescue', why: t.canStepDown ? `${base} אפשר לחזור בגרסה קטנה יותר.` : `${base} פעם אחת היום מחזירה אותך לקצב.` };
  }
  if (t.streakDays >= 2) return { kind: 'streak', why: `כבר ${daysHe(t.streakDays)} ברצף. היום זה היום ה־${t.streakDays + 1}.` };
  if (t.targetToday > 1 && t.doneToday > 0) return { kind: 'task', why: `כבר ${t.doneToday} מתוך ${t.targetToday} היום. ממשיכים מפה.` };
  if (hard && hard.before.includes(part)) return { kind: 'task', why: `סיפרת שהכי קשה לך ${hard.label}. עדיף לסגור את זה לפני.` };
  return { kind: 'task', why: t.isMain ? 'זו המשימה המרכזית שבחרת.' : 'צעד אחד שמקדם את התוכנית שלך היום.' };
}

export function pickDailyStep(s: DailyStepSignals): DailyStep {
  const part = partOfDayInIsrael(s.now);
  const todayAnswers = new Map((s.memory?.log ?? []).filter((e) => e.date === s.todayKey).map((e) => [e.key, e.answer]));
  const open = s.tasks.filter((t) => t.doneToday < Math.max(1, t.targetToday));
  const candidates = open.filter((t) => todayAnswers.get(`task:${t.assignmentId}`) !== 'later');

  const best = candidates
    .map((t) => ({ t, score: scoreTask(t, s, part) }))
    .sort((a, b) => b.score - a.score || a.t.title.localeCompare(b.t.title, 'he'))[0]?.t;
  if (best) {
    return {
      key: `task:${best.assignmentId}`,
      ...whyTask(best, s, part),
      title: best.title,
      target: best.target,
      streakDays: best.streakDays,
      easeAssignmentId: best.canStepDown ? best.assignmentId : null,
    };
  }

  const none: DailyStepTarget = { type: 'none' };
  // everything planned for today is done: say so, never invent another chore
  if (s.tasks.length > 0 && open.length === 0) {
    const top = Math.max(0, ...s.tasks.map((t) => t.streakDays));
    return {
      key: 'closed', kind: 'closed', target: none, streakDays: 0, easeAssignmentId: null,
      title: 'סגרת את מה שתכננת להיום',
      why: top >= 2 ? `הרצף הארוך שלך עומד על ${daysHe(top)}. מחר ממשיכים.` : 'זה מספיק להיום. מחר ממשיכים.',
    };
  }

  const answered = (key: string) => todayAnswers.has(key);
  if (s.helped && !answered('helped')) {
    return {
      key: 'helped', kind: 'helped', target: none, streakDays: 0, easeAssignmentId: null,
      title: s.helped.text,
      why: s.helped.taskTitle ? `זה עזר לך בפעם הקודמת שהיה קשה עם "${s.helped.taskTitle}".` : 'זה עזר לך ברגע קשה קודם.',
    };
  }
  const strategyAge = s.strategy ? (s.now.getTime() - Date.parse(s.strategy.updatedAt)) / DAY_MS : Infinity;
  if (s.strategy && !s.strategy.isDefault && strategyAge <= STRATEGY_FRESH_DAYS && !answered('strategy')) {
    return { key: 'strategy', kind: 'strategy', target: none, streakDays: 0, easeAssignmentId: null, title: s.strategy.text, why: 'לפי מה שדיברנו בימים האחרונים.' };
  }
  if (s.tasks.length > 0) {
    return { key: 'rest', kind: 'closed', target: none, streakDays: 0, easeAssignmentId: null, title: 'היום בקצב רגוע', why: 'דחית את מה שהיה פתוח, וזה בסדר. אפשר לחזור אליו מתי שנוח.' };
  }
  return { key: 'start', kind: 'start', target: none, streakDays: 0, easeAssignmentId: null, title: 'לבחור צעד ראשון עם אלמוג', why: 'עוד אין לך משימות. שיחה קצרה, ויוצאים עם דבר אחד שמתאים לך.' };
}

/**
 * The last 7 days, oldest first, for the small follow-up strip. A day counts as done if any step was done here, or
 * any task of the plan was finished anywhere else (tasks list, chat).
 */
export function weekOfAnswers(memory: DailyStepMemory, todayKey: string, doneDays: ReadonlySet<string> = new Set()): Array<DailyStepAnswer | null> {
  return Array.from({ length: 7 }, (_, i) => {
    const answers = memory.log.filter((e) => dayDiff(todayKey, e.date) === 6 - i).map((e) => e.answer);
    const doneElsewhere = [...doneDays].some((d) => dayDiff(todayKey, d) === 6 - i);
    return answers.includes('done') || doneElsewhere ? 'done' : answers.includes('easier') ? 'easier' : answers.includes('later') ? 'later' : null;
  });
}

/** What Almog should know: today's answer plus the last week in one line. null = nothing answered. */
export function dailyStepForAlmog(raw: unknown, todayKey: string): string | null {
  const log = parseDailyStepMemory(raw).log.filter((e) => { const d = dayDiff(todayKey, e.date); return d >= 0 && d < 7; });
  if (!log.length) return null;
  const he: Record<DailyStepAnswer, string> = { done: 'בוצע', easier: 'הוקל לגרסה קטנה יותר', later: 'נדחה להיום' };
  const count = (a: DailyStepAnswer) => log.filter((e) => e.answer === a).length;
  const today = log.filter((e) => e.date === todayKey).map((e) => `"${e.title.slice(0, 80)}": ${he[e.answer]}`);
  const laterByTitle = new Map<string, number>();
  for (const e of log) if (e.answer === 'later') laterByTitle.set(e.title, (laterByTitle.get(e.title) ?? 0) + 1);
  const stuck = [...laterByTitle].filter(([, n]) => n >= 2).map(([t, n]) => `"${t.slice(0, 80)}" (${n} פעמים)`);
  return [
    today.length ? `היום: ${today.join('; ')}` : 'היום עוד אין תשובה',
    `7 ימים: ${count('done')} בוצעו, ${count('easier')} הוקלו, ${count('later')} נדחו`,
    stuck.length ? `נדחה שוב ושוב: ${stuck.join(', ')}` : null,
  ].filter(Boolean).join(' · ');
}
