import type {
  AlmogHabitCheckpointPayload,
  HabitCheckpointCadenceStage,
  HabitCheckpointCompletionStatus,
  HabitCheckpointNudgeLevel,
  HabitCheckpointSlot,
  HabitCheckpointUrgencyLevel,
} from './almog-habit-checkpoint-payload';
import {
  fetchUserIdsWithChatToday,
  mergeHabitsDoneTodayFromRows,
} from '@/lib/module-api/agent/lib-ai-almog-daily-context';
import { isHabitDoneTodayFromTasks } from '@/lib/module-api/journey/lib-journey-habit-progress';
import { parseJourneyTasksFull } from '@/lib/module-api/journey/lib-journey-journey-report-parse';
import {
  filterHabitsForSlot,
  jerusalemCalendarParts,
  parseJourneyHabitsJson,
  type ParsedJourneyHabit,
} from './habit-checkpoint-eligibility';
import {
  normalizeTaskSchedule,
  normalizeMealTiming,
  resolveTaskSchedule,
  scheduleLabel as scheduleLabelHe,
  slotLabel as slotLabelHe,
  slotsForSchedule,
  type UserMealProfile,
} from '@/lib/module-api/journey/lib-journey-task-schedule';
import type {
  JourneyTask,
  JourneyTaskSchedule,
  JourneyTaskSlot,
  MealTiming,
} from '../types/journey';
import {
  computeTaskLevelProgressSnapshot,
  recommendTaskLevelAdjustment,
} from '@/lib/module-api/journey/lib-journey-task-level-progress';
import {
  computeEngagementStatus,
  computeReengagementMove,
  isActiveReengagementMove,
  isReturnFromAbsence,
  shouldSilenceForReengagement,
  type ReengagementMove,
} from '../churn/reengagement-moves';
import type { IdentityContext } from '../churn/reengagement-prompt-blocks';
import {
  resolveCheckpointTaskTitle,
  type UserRecoveryState,
} from '../ai/almog-commitments/recovery-state';

/**
 * שדות לקריאה מ-journey_progress + מ-journey_steps לחישוב התראות.
 * הוסיפו `tasks` ו-`task_statuses` כדי לזהות משימות שהמשתמש קיבל אבל לא ביצע.
 */
export type ProgressRow = {
  user_id: string;
  step_id?: string;
  updated_at: string;
  is_completed: boolean | null;
  task_statuses: unknown;
  habits_progress: unknown;
  task_level_meta?: unknown;
  journey_steps: {
    title: string | null;
    habits: unknown;
    tasks: unknown;
    journey_stations: unknown;
  } | null;
};

/**
 * ביצועי-סלוטים של היום פר משימה למשתמש.
 *  key = task_id → Set<slot שבוצע היום בלוח ירושלים>.
 */
export type TodayExecutionsByUser = Map<string, Map<string, Set<string>>>;

type ParsedTask = {
  id: string;
  title: string;
  schedule: JourneyTaskSchedule;
  times_per_day: number;
  weekly_day: number;
  meal_timing: MealTiming;
  meal_target: 'fixed' | 'all';
};

type TaskStatusEntry = {
  status?: unknown;
  execution_done?: unknown;
};

function parseJourneyTasksJson(
  raw: unknown,
  userMealProfile?: UserMealProfile | null
): ParsedTask[] {
  if (!Array.isArray(raw)) return [];
  const out: ParsedTask[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id : '';
    const title = typeof row.title === 'string' ? row.title : '';
    if (!id || !title) continue;
    const tpdRaw = row.times_per_day;
    const wdRaw = row.weekly_day;
    const resolved = resolveTaskSchedule(
      {
        schedule: normalizeTaskSchedule(row.schedule),
        times_per_day:
          typeof tpdRaw === 'number' && tpdRaw >= 1 && tpdRaw <= 6 ? tpdRaw : null,
        weekly_day:
          typeof wdRaw === 'number' && wdRaw >= 0 && wdRaw <= 6 ? wdRaw : null,
        meal_timing: normalizeMealTiming(row.meal_timing),
        meal_target: row.meal_target === 'all' ? 'all' : 'fixed',
      },
      userMealProfile
    );
    out.push({
      id,
      title,
      schedule: resolved.schedule,
      times_per_day: resolved.times_per_day,
      weekly_day: resolved.weekly_day,
      meal_timing: resolved.meal_timing,
      meal_target: resolved.meal_target,
    });
  }
  return out;
}

/**
 * Mapping מ-cron slot ל-slot ספציפי במשימת `per_meal`.
 * משתמש בעיקר כדי לקבוע "האם המשתמש כבר ביצע את הסלוט הרלוונטי לחלון הזה".
 */
function perMealSlotForCronSlot(slot: HabitCheckpointSlot): JourneyTaskSlot {
  if (slot === 'morning') return 'meal_breakfast';
  if (slot === 'midday') return 'meal_lunch';
  return 'meal_dinner';
}

/**
 * עבור משימת multi_daily — אילו מהסלוטים הצפויים שייכים לחלון ה-cron הנוכחי.
 *
 * דרישת מוצר: מספר התזכורות ביום = times_per_day, וכל תזכורת נשלחת בחלון
 * המתאים לה (ולא תזכורת בכל חלון כל עוד לא הכל בוצע).
 *   - 1 (full_day):              רק בוקר → תזכורת אחת ביום.
 *   - 2 (morning,evening):       בוקר→morning, ערב→evening, צהריים→אין.
 *   - 3 (morning,noon,evening):  בוקר→morning, צהריים→noon, ערב→evening.
 *   - 4+ (slot_1..slot_n):       מחולקים לשלישים בין שלושת החלונות (cap ל-3).
 */
function multiDailySlotsForCronWindow(
  expected: JourneyTaskSlot[],
  cronSlot: HabitCheckpointSlot
): JourneyTaskSlot[] {
  if (expected.length === 0) return [];
  if (expected.length === 1) {
    /** full_day / times_per_day<=1 → תזכורת אחת ביום, בבוקר בלבד. */
    return cronSlot === 'morning' ? [expected[0]!] : [];
  }
  if (expected.length === 2) {
    if (cronSlot === 'morning') return [expected[0]!];
    if (cronSlot === 'evening') return [expected[1]!];
    return [];
  }
  if (expected.length === 3) {
    if (cronSlot === 'morning') return [expected[0]!];
    if (cronSlot === 'midday') return [expected[1]!];
    return [expected[2]!];
  }
  /** 4+ סלוטים — מחולקים לשלישים בין בוקר/צהריים/ערב (יש רק 3 חלונות cron). */
  const n = expected.length;
  const windowIndex = cronSlot === 'morning' ? 0 : cronSlot === 'midday' ? 1 : 2;
  return expected.filter((_, i) => Math.floor((i * 3) / n) === windowIndex);
}

/**
 * האם משימה חוזרת "סגורה" לחלון הזמן הנוכחי?
 *  - per_meal: הסלוט המתאים לחלון בוצע היום.
 *  - daily/weekly: הסלוט היחיד full_day בוצע היום.
 *  - multi_daily: התזכורת נשלחת רק בחלון שממופה לסלוט של המשימה (לפי
 *    times_per_day), והסלוט הזה עדיין לא בוצע. חלון שלא ממופה לאף סלוט →
 *    "סגור" (אין תזכורת), כדי שמספר התזכורות יהיה בדיוק times_per_day.
 */
function isRecurringTaskClosedForSlot(
  task: ParsedTask,
  doneSlots: Set<string>,
  cronSlot: HabitCheckpointSlot,
  jerusalemWeekday: number
): boolean {
  if (task.schedule === 'one_time') return false;
  if (task.schedule === 'weekly') {
    if (jerusalemWeekday !== task.weekly_day) return true; /** לא רלוונטי היום בכלל */
    return doneSlots.has('full_day');
  }
  if (task.schedule === 'daily') {
    return doneSlots.has('full_day');
  }
  if (task.schedule === 'per_meal') {
    const expected = slotsForSchedule(task.schedule, task.times_per_day);
    const windowSlots =
      expected.length <= 3
        ? [perMealSlotForCronSlot(cronSlot)]
        : multiDailySlotsForCronWindow(expected, cronSlot);
    if (windowSlots.length === 0) return true;
    return windowSlots.every((s) => doneSlots.has(s));
  }
  /** multi_daily — רק הסלוט(ים) שממופים לחלון ה-cron הנוכחי. */
  const expected = slotsForSchedule(task.schedule, task.times_per_day);
  const windowSlots = multiDailySlotsForCronWindow(expected, cronSlot);
  if (windowSlots.length === 0) return true; /** החלון לא רלוונטי למשימה הזו. */
  return windowSlots.every((s) => doneSlots.has(s));
}

/** אם משימה חוזרת — מחזיר אילו סלוטים עוד פתוחים היום (לרמז ב-pendingTasks). */
function pendingSlotLabelsForToday(
  task: ParsedTask,
  doneSlots: Set<string>,
  jerusalemWeekday: number
): JourneyTaskSlot[] {
  if (task.schedule === 'one_time') return [];
  if (task.schedule === 'weekly' && jerusalemWeekday !== task.weekly_day) return [];
  const expected = slotsForSchedule(task.schedule, task.times_per_day);
  return expected.filter((s) => !doneSlots.has(s));
}

/** הרגלים שבוצעו היום — לפי משימות (לא checkbox ידני). */
function habitsDoneTodayFromTaskRows(
  rows: ProgressRow[],
  userTodayDone: ReadonlyMap<string, ReadonlySet<string>>,
  todayKey: string
): Set<string> {
  const done = new Set<string>();
  for (const r of rows) {
    if (!r.journey_steps) continue;
    const habits = parseJourneyHabitsJson(r.journey_steps.habits);
    const tasks = parseJourneyTasksFull(r.journey_steps.tasks);
    const statuses = asStatusMap(r.task_statuses);
    const executions: Array<{ task_id: string; date_key: string; slot: string }> = [];
    for (const [taskId, slots] of userTodayDone) {
      for (const slot of slots) {
        executions.push({ task_id: taskId, date_key: todayKey, slot });
      }
    }
    for (const h of habits) {
      if (
        isHabitDoneTodayFromTasks(tasks, statuses as Record<string, { status?: string; execution_done?: boolean }>, executions, todayKey)
      ) {
        done.add(h.id);
      }
    }
  }
  return done;
}

function asStatusMap(raw: unknown): Record<string, TaskStatusEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Record<string, TaskStatusEntry>;
}

/**
 * מזהה משימות שהמשתמש סימן `accepted` ועדיין לא בוצעו בחלון הנוכחי.
 *  - one_time:  `execution_done !== true`
 *  - daily / weekly / per_meal / multi_daily: לפי `today_task_executions` של היום
 *    (כל הסלוטים הנדרשים בוצעו → לא pending; אחרת — pending עם רמז על
 *    הסלוטים שעוד פתוחים).
 */
export type MealProfileByUser = ReadonlyMap<string, UserMealProfile>;

export type RecoveryStateByUser = ReadonlyMap<string, UserRecoveryState>;

export function collectPendingAcceptedTasks(
  rows: ProgressRow[],
  options: {
    todayDoneByTask?: ReadonlyMap<string, ReadonlySet<string>>;
    cronSlot?: HabitCheckpointSlot;
    jerusalemWeekday?: number;
    userMealProfile?: UserMealProfile | null;
    recoveryState?: UserRecoveryState | null;
  } = {}
): Array<{
  id: string;
  title: string;
  stepTitle: string | null;
  /** מחזיר רק אם זו משימה חוזרת — סלוטים שנשארו היום (לתצוגה ל-AI). */
  pendingSlots?: JourneyTaskSlot[];
  /** Label עברי קריא לסלוטים שעוד פתוחים — לפרומפט אלמוג. */
  pendingSlotLabels?: string[];
  /** Label עברי לתזמון ("3 פעמים ביום" / "לפני כל ארוחה"). */
  scheduleLabel?: string;
  /** true כשהכותרת הוחלפה לצעד מותאם מעמוד התוכנית. */
  fromPlansPage?: boolean;
}> {
  const seen = new Set<string>();
  const out: Array<{
    id: string;
    title: string;
    stepTitle: string | null;
    pendingSlots?: JourneyTaskSlot[];
    pendingSlotLabels?: string[];
    scheduleLabel?: string;
    fromPlansPage?: boolean;
  }> = [];

  const sortedByRecent = [...rows].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );

  const todayDone = options.todayDoneByTask;
  const cronSlot = options.cronSlot ?? 'morning';
  const weekday = options.jerusalemWeekday ?? 0;

  for (const r of sortedByRecent) {
    if (!r.journey_steps) continue;
    const tasks = parseJourneyTasksJson(r.journey_steps.tasks, options.userMealProfile);
    if (tasks.length === 0) continue;
    const statuses = asStatusMap(r.task_statuses);
    const stepTitle = r.journey_steps.title?.trim() ?? null;
    for (const t of tasks) {
      if (seen.has(t.id)) continue;
      const s = statuses[t.id];
      if (!s) continue;
      if (s.status !== 'accepted') continue;
      if (s.execution_done === true) continue;
      if (t.schedule === 'one_time') {
        seen.add(t.id);
        const resolved = options.recoveryState
          ? resolveCheckpointTaskTitle(t.id, t.title, options.recoveryState)
          : { title: t.title, inRecovery: false };
        out.push({
          id: t.id,
          title: resolved.title,
          stepTitle: resolved.inRecovery ? 'התוכנית שלי' : stepTitle,
          ...(resolved.inRecovery ? { fromPlansPage: true } : {}),
        });
        continue;
      }
      /** משימה חוזרת — בודק את הסלוטים שבוצעו היום. */
      const doneSlots = (todayDone?.get(t.id) ?? new Set<string>()) as Set<string>;
      const closed = isRecurringTaskClosedForSlot(t, doneSlots, cronSlot, weekday);
      if (closed) continue;
      const pending = pendingSlotLabelsForToday(t, doneSlots, weekday);
      seen.add(t.id);
      const resolved = options.recoveryState
        ? resolveCheckpointTaskTitle(t.id, t.title, options.recoveryState)
        : { title: t.title, inRecovery: false };
      out.push({
        id: t.id,
        title: resolved.title,
        stepTitle: resolved.inRecovery ? 'התוכנית שלי' : stepTitle,
        ...(resolved.inRecovery ? { fromPlansPage: true } : {}),
        pendingSlots: pending.length > 0 ? pending : undefined,
        pendingSlotLabels:
          pending.length > 0
            ? pending.map((s) =>
                slotLabelHe(s, t.schedule === 'per_meal' ? t.meal_timing : undefined)
              )
            : undefined,
        scheduleLabel: scheduleLabelHe(
          t.schedule,
          t.times_per_day,
          t.weekly_day,
          t.meal_timing,
          t.meal_target
        ),
      });
    }
  }

  return out;
}

/**
 * משימות שבוצעו היום במלואן — מקור האמת לחיזוק חברי.
 *  - one_time: לפי `execution_done === true`.
 *  - חוזרות: לפי `today_task_executions` (כל הסלוטים של היום בוצעו).
 */
export function collectCompletedAcceptedTasks(
  rows: ProgressRow[],
  options: {
    todayDoneByTask?: ReadonlyMap<string, ReadonlySet<string>>;
    jerusalemWeekday?: number;
    userMealProfile?: UserMealProfile | null;
  } = {}
): Array<{ id: string; title: string }> {
  const seen = new Set<string>();
  const out: Array<{ id: string; title: string }> = [];
  const todayDone = options.todayDoneByTask;
  const weekday = options.jerusalemWeekday ?? 0;

  const sortedByRecent = [...rows].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );

  for (const r of sortedByRecent) {
    if (!r.journey_steps) continue;
    const tasks = parseJourneyTasksJson(r.journey_steps.tasks, options.userMealProfile);
    if (tasks.length === 0) continue;
    const statuses = asStatusMap(r.task_statuses);
    for (const t of tasks) {
      if (seen.has(t.id)) continue;
      const s = statuses[t.id];
      if (!s || s.status !== 'accepted') continue;
      if (t.schedule === 'one_time') {
        if (s.execution_done !== true) continue;
        seen.add(t.id);
        out.push({ id: t.id, title: t.title });
        continue;
      }
      /** משימה חוזרת — נחשבת "בוצעה היום" רק כשכל הסלוטים הנדרשים מוצו. */
      const doneSlots = (todayDone?.get(t.id) ?? new Set<string>()) as Set<string>;
      if (t.schedule === 'weekly' && weekday !== t.weekly_day) continue;
      const expected = slotsForSchedule(t.schedule, t.times_per_day);
      const allDone = expected.every((sl) => doneSlots.has(sl));
      if (!allDone) continue;
      seen.add(t.id);
      out.push({ id: t.id, title: t.title });
    }
  }

  return out;
}

function stationTitleFromJoin(raw: unknown): string | null {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    const t = raw[0] && typeof raw[0] === 'object' ? (raw[0] as { title?: string }).title : undefined;
    return typeof t === 'string' ? t : null;
  }
  if (typeof raw === 'object' && 'title' in raw) {
    const t = (raw as { title?: unknown }).title;
    return typeof t === 'string' ? t : null;
  }
  return null;
}

/** הרגלים מצעדים שהושלמו + מכל הצעדים הפעילים (לא הושלמו) — לפי עדכון אחרון */
export function collectUserJourneyHabits(rows: ProgressRow[]): ParsedJourneyHabit[] {
  const byId = new Map<string, ParsedJourneyHabit>();

  for (const r of rows) {
    if (!r.journey_steps) continue;
    const habits = parseJourneyHabitsJson(r.journey_steps.habits);
    if (r.is_completed) {
      for (const h of habits) byId.set(h.id, h);
    }
  }

  const incomplete = [...rows]
    .filter((r) => !r.is_completed)
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());

  for (const r of incomplete) {
    if (!r.journey_steps) continue;
    for (const h of parseJourneyHabitsJson(r.journey_steps.habits)) {
      byId.set(h.id, h);
    }
  }

  return [...byId.values()];
}

function pickDisplayRow(rows: ProgressRow[]): ProgressRow | null {
  const incomplete = [...rows]
    .filter((r) => !r.is_completed)
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  if (incomplete[0]) return incomplete[0];
  const sorted = [...rows].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
  return sorted[0] ?? null;
}

export type HabitCheckpointPlanItem = {
  userId: string;
  payload: AlmogHabitCheckpointPayload;
};

/* ============================================================
 * State machine רב-יומי — Dormancy tracking
 *
 *  הגדרת "פעיל" = המשתמש *ענה* בפועל: כתב בצ'אט או סימן משימה/הרגל.
 *  *פתיחת אפליקציה לבדה לא נחשבת* — middleware מטריא את
 *  profiles.last_active_at בכל בקשת דף (כולל Service Worker pings),
 *  אז הוא לא משקף "המשתמש ענה". לכן ה-dormancy מחושב מ-fetchTrueLastActiveByUser
 *  שמסתמך על אותות תגובה אמיתיים בלבד (צ'אט + ביצוע משימות), עם
 *  created_at כרצפה כדי שמשתמש חדש שעוד לא ענה לא ייחשב Ghosted.
 * ============================================================ */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** מחשב מספר ימים שלמים בין שני תאריכים. החזרה — מספר שלם >= 0. */
export function daysBetween(fromIso: string | null | undefined, now: Date): number {
  if (!fromIso) return Infinity;
  const fromMs = new Date(fromIso).getTime();
  if (!Number.isFinite(fromMs)) return Infinity;
  const diff = now.getTime() - fromMs;
  if (diff <= 0) return 0;
  return Math.floor(diff / MS_PER_DAY);
}

/** ספי ימים של מכונת הדעיכה (source of truth אחד לכל המערכות). */
export const CADENCE_DORMANT_EARLY_FROM_DAYS = 3;
export const CADENCE_WITHDRAWING_FROM_DAYS = 6;
export const CADENCE_EXTENDED_ABSENCE_FROM_DAYS = 9;
export const CADENCE_GHOSTED_FROM_DAYS = 14;
export const CADENCE_DORMANT_LONG_FROM_DAYS = 42;
/** cooldown של מגעי נוכחות (ימים) — ghosted שבועי, dormant_long חודשי. */
export const GHOSTED_TOUCH_COOLDOWN_DAYS = 7;
export const DORMANT_LONG_TOUCH_COOLDOWN_DAYS = 30;

/**
 * Mapping של dormancy → nudge level (קריא ב-LLM וב-cron back-off).
 *  0: 0–2d   (Active)            — שגרה רגילה, עד 3/יום
 *  1: 3–5d   (Dormant Early)     — 2/יום (בוקר + ערב)
 *  2: 6–13d  (Withdrawing/Ext.)  — 1/יום אמפתי
 *  3: >=14d  (Ghosted/Long)      — 1/שבוע → 1/חודש מ-42
 */
export function computeNudgeLevel(daysSinceLastActive: number): HabitCheckpointNudgeLevel {
  if (!Number.isFinite(daysSinceLastActive) || daysSinceLastActive >= CADENCE_GHOSTED_FROM_DAYS) return 3;
  if (daysSinceLastActive >= CADENCE_WITHDRAWING_FROM_DAYS) return 2;
  if (daysSinceLastActive >= CADENCE_DORMANT_EARLY_FROM_DAYS) return 1;
  return 0;
}

/**
 * שלב cadence מדויק — קובע גם תדירות (אילו slots מותרים) וגם טון ההודעה.
 * זה ה-source-of-truth של "כמה הודעות ביום וכמה מהן אמפתיות":
 *
 *   active            (0–2d):    3/יום (בוקר/צהריים/ערב). יום 2 = "יום עמוס?"
 *   dormant_early     (3–5d):    2/יום (בוקר + ערב). חבר שמרגיש שקט.
 *   withdrawing       (6–8d):    1/יום (רק בוקר). אמפתי: "אני מבין שאתה בעומס".
 *   extended_absence  (9–13d):   1/יום (רק צהריים). נוכחות שקטה.
 *   ghosted           (14–41d):  1/שבוע (cooldown 7 ימים).
 *   dormant_long      (42+d):    1/חודש (cooldown 30 יום). "הדלת פתוחה", בלי אשמה.
 *
 * חזרה לפעילות (צ'אט/ביצוע/עדכון פרוגרס) מאפסת את daysSinceLastActive → active מיד.
 */
export function computeCadenceStage(
  daysSinceLastActive: number
): HabitCheckpointCadenceStage {
  if (!Number.isFinite(daysSinceLastActive) || daysSinceLastActive >= CADENCE_DORMANT_LONG_FROM_DAYS) {
    return 'dormant_long';
  }
  if (daysSinceLastActive >= CADENCE_GHOSTED_FROM_DAYS) return 'ghosted';
  if (daysSinceLastActive >= CADENCE_EXTENDED_ABSENCE_FROM_DAYS) return 'extended_absence';
  if (daysSinceLastActive >= CADENCE_WITHDRAWING_FROM_DAYS) return 'withdrawing';
  if (daysSinceLastActive >= CADENCE_DORMANT_EARLY_FROM_DAYS) return 'dormant_early';
  return 'active';
}

/** cooldown (ימים) למגעי נוכחות לפי שלב; null = אין cooldown נוסף (ה-slots מסננים). */
export function presenceCooldownDaysForCadenceStage(
  stage: HabitCheckpointCadenceStage
): number | null {
  if (stage === 'dormant_long') return DORMANT_LONG_TOUCH_COOLDOWN_DAYS;
  if (stage === 'ghosted') return GHOSTED_TOUCH_COOLDOWN_DAYS;
  return null;
}

/**
 * אילו slots מותרים בכל שלב cadence — קובע את התדירות היומית.
 *  - active: בוקר + צהריים + ערב
 *  - dormant_early: רק בוקר + ערב (בלי הצהריים)
 *  - withdrawing: רק בוקר (אמפתי, מסר אחד)
 *  - extended_absence: רק צהריים (נוכחות אחת בלי לחץ)
 *  - ghosted: רק בוקר (ובנוסף weekly cooldown של 7 ימים)
 *  - dormant_long: רק בוקר (ובנוסף monthly cooldown של 30 יום)
 */
export function allowedSlotsForCadenceStage(
  stage: HabitCheckpointCadenceStage
): ReadonlySet<HabitCheckpointSlot> {
  switch (stage) {
    case 'active':
      return new Set<HabitCheckpointSlot>(['morning', 'midday', 'evening']);
    case 'dormant_early':
      return new Set<HabitCheckpointSlot>(['morning', 'evening']);
    case 'withdrawing':
      return new Set<HabitCheckpointSlot>(['morning']);
    case 'extended_absence':
      return new Set<HabitCheckpointSlot>(['midday']);
    case 'ghosted':
    case 'dormant_long':
      return new Set<HabitCheckpointSlot>(['morning']);
  }
}

/** האם ה-slot הנוכחי מותר עבור משתמש שנמצא בשלב cadence הנתון. */
export function isSlotAllowedForCadenceStage(
  slot: HabitCheckpointSlot,
  stage: HabitCheckpointCadenceStage
): boolean {
  return allowedSlotsForCadenceStage(stage).has(slot);
}

/**
 * 🎚️ רמת דחיפות רגשית (5 רמות) — מודולציית טון לפי המסמך המקורי של Claude.
 *
 * המיפוי בא משילוב של (slot, daysSinceLastActive) — שונה מ-`computeCadenceStage`
 * שמטפל בתדירות. כאן אנחנו רק קובעים *טון*:
 *
 *   0 ימים, בוקר/צהריים  → gentle          (חם, מעודד)
 *   0 ימים, ערב           → friendly_nudge  (היום כמעט נגמר)
 *   1 יום                 → friendly_nudge  (שובב, לא שיפוטי)
 *   2 ימים                → concerned       (קצת מודאג, אנושי)
 *   3-6 ימים              → worried         (מתגעגע, חם, מקבל)
 *   7+ ימים               → check_in        (רגוע ונוכח כמו חבר ישן)
 *
 * זה כללי "STYLE_GUIDE" שהיו בהנחיה המקורית, מותאמים לציר ה-state machine
 * הקיים. ה-LLM כבר מקבל את שלב ה-cadence (active/ghosted/...) — ה-urgency
 * הוא layer נוסף שאומר לו *באיזה רגש* לכתוב, לא *מתי*.
 */
export function computeUrgencyLevel(
  slot: HabitCheckpointSlot,
  daysSinceLastActive: number
): HabitCheckpointUrgencyLevel {
  const d = Number.isFinite(daysSinceLastActive) ? Math.max(0, daysSinceLastActive) : 999;
  if (d === 0) return slot === 'evening' ? 'friendly_nudge' : 'gentle';
  if (d === 1) return 'friendly_nudge';
  if (d === 2) return 'concerned';
  if (d <= 6) return 'worried';
  return 'check_in';
}

/**
 * 📡 חישוב שעות מאז `profiles.last_responded_at`.
 * מוחזר `undefined` אם אין רישום (משתמש שלא ענה אי-פעם).
 * נשמר כמספר שלם של שעות — מספיק לכל החלטות ה-UX (קפיצה של 6h, 24h וכו').
 */
export function hoursSinceLastResponse(
  lastRespondedAtIso: string | null | undefined,
  now: Date
): number | undefined {
  if (!lastRespondedAtIso) return undefined;
  const ms = Date.parse(lastRespondedAtIso);
  if (!Number.isFinite(ms)) return undefined;
  const diffMs = now.getTime() - ms;
  if (diffMs < 0) return 0;
  return Math.round(diffMs / (1000 * 60 * 60));
}

/**
 * 🔇 חוק "responded recently" מהמסמך המקורי: אם המשתמש פעיל בצ'אט
 * בשעות האחרונות — לדלג על slot ההתראה הקרוב. ההיגיון: הוא כבר בלולאה,
 * עוד push זה רעש שיגרום לו לסלוד מהמערכת.
 */
export const RESPONDED_RECENTLY_HOURS = 6;

export function isUserRespondedRecently(
  hoursSinceResp: number | undefined
): boolean {
  if (typeof hoursSinceResp !== 'number') return false;
  return hoursSinceResp < RESPONDED_RECENTLY_HOURS;
}

/**
 * True last-*responded* per user = MAX של שלושה אותות תגובה אמיתיים:
 *  1. ai_interactions.created_at where role='user' — כתיבה אמיתית בצ'אט.
 *  2. journey_task_executions.completed_at — סימון ביצוע משימה/הרגל ב-DB.
 *  3. journey_progress.last_engaged_at — *עדכון פרוגרס אמיתי*: קבלת/דחיית
 *     משימה, סימון הרגל, צפייה/חידון/התחייבות, פידבק רמה (POST
 *     /api/v1/journey-progress, mark-task-execution, micro-win-habit,
 *     task-level-feedback).
 *
 * ⚠️ *קריטי* — למה last_engaged_at ולא updated_at: על journey_progress יש
 *    trigger `update_journey_progress_updated_at` שמרים את updated_at ל-NOW()
 *    בכל UPDATE, כולל ה-cron הרקעי `habit-target-tune` (התאמת יעד אוטומטית
 *    שכותבת habit_meta). שימוש ב-updated_at היה מאפס dormancy בטעות למשתמש
 *    דורמנטי שקיבל התאמה אוטומטית. last_engaged_at נכתבת *רק* ע"י פעולות
 *    משתמש אמיתיות (migration 000047), וה-trigger לא נוגע בה → אות נקי.
 *
 * 🔑 אות (3) מתקן באג reset: משתמש שחזר "לעדכן" (קיבל משימה / סימן הרגל)
 *    בלי לכתוב בצ'אט ובלי לסגור execution מלא — לא היה מאפס את ה-dormancy,
 *    נשאר ב-cadence מדוכא (withdrawing/ghosted) ואחרי breakup אף הושתק
 *    לצמיתות. עכשיו עדכון פרוגרס מאפס כמו צ'אט/ביצוע.
 *
 * 🚫 *לא* משתמשים יותר ב-profiles.last_active_at: הוא מטריא ב-middleware
 *    בכל בקשת דף (כולל Service Worker pings), כך ש"פתיחת אפליקציה" הייתה
 *    מנפחת אותו ל-"עכשיו" וכל המשתמשים נראו תמיד active. דרישת המוצר:
 *    "פעיל" = *ענה* (צ'אט/משימה/עדכון פרוגרס), לא "פתח את האפליקציה".
 *
 * רצפה: profiles.created_at. אם למשתמש אין שום אות תגובה בחלון, ה-dormancy
 * נמדד מרגע ההצטרפות — כך משתמש חדש שעוד לא ענה לא ייחשב מיידית Ghosted
 * (Infinity), אלא "צעיר" לפי גיל החשבון.
 *
 * חלון 14 ימים לכולם, ואז pass שני עד 45 ימים רק למי שאין לו אות ב-14 —
 * כדי להבחין בין ghosted (14–41) ל-dormant_long (42+) בלי שהרצפה
 * created_at תסווג בטעות משתמש ותיק שנעלם לפני 20 יום כ-42+.
 */
const TRUE_ACTIVE_WINDOW_DAYS = 14;
const TRUE_ACTIVE_LONG_WINDOW_DAYS = 45;

/**
 * Maps whose activity lookup hit a query error. A missing signal there means "unknown", not
 * "inactive": callers must not mark anyone churned or send dormancy touches from such a map.
 */
const INCOMPLETE_ACTIVITY = new WeakSet<Map<string, string | null>>();
export function isActivityLookupIncomplete(map: Map<string, string | null>): boolean {
  return INCOMPLETE_ACTIVITY.has(map);
}

async function mergeTrueActivitySignals(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  ids: string[],
  windowIso: string,
  result: Map<string, string | null>
): Promise<void> {
  const [chatRes, execRes, progressRes] = await Promise.all([
    admin
      .from('ai_interactions')
      .select('user_id, created_at')
      .in('user_id', ids)
      .eq('role', 'user')
      .gte('created_at', windowIso)
      .order('created_at', { ascending: false })
      .limit(8000),
    admin
      .from('journey_task_executions')
      .select('user_id, completed_at')
      .in('user_id', ids)
      .gte('completed_at', windowIso)
      .order('completed_at', { ascending: false })
      .limit(8000),
    /**
     * אות (3): עדכון פרוגרס אמיתי דרך last_engaged_at (נקי מ-trigger ומ-cron
     * הרקעי — ראה doc-comment למעלה). מאפס dormancy גם בלי צ'אט/execution.
     */
    admin
      .from('journey_progress')
      .select('user_id, last_engaged_at')
      .in('user_id', ids)
      .gte('last_engaged_at', windowIso)
      .order('last_engaged_at', { ascending: false })
      .limit(8000),
  ]);

  const upsertMax = (userId: string, iso: string | null | undefined) => {
    if (!userId || !iso) return;
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return;
    const current = result.get(userId);
    if (!current) {
      result.set(userId, iso);
      return;
    }
    if (new Date(current).getTime() < ms) {
      result.set(userId, iso);
    }
  };

  if (chatRes?.error || execRes?.error || progressRes?.error) INCOMPLETE_ACTIVITY.add(result);

  if (Array.isArray(chatRes?.data)) {
    for (const row of chatRes.data as Array<{ user_id?: string; created_at?: string | null }>) {
      if (typeof row.user_id === 'string') upsertMax(row.user_id, row.created_at);
    }
  }

  if (Array.isArray(execRes?.data)) {
    for (const row of execRes.data as Array<{ user_id?: string; completed_at?: string | null }>) {
      if (typeof row.user_id === 'string') upsertMax(row.user_id, row.completed_at);
    }
  }

  if (Array.isArray(progressRes?.data)) {
    for (const row of progressRes.data as Array<{ user_id?: string; last_engaged_at?: string | null }>) {
      if (typeof row.user_id === 'string') upsertMax(row.user_id, row.last_engaged_at);
    }
  }

}

export async function fetchTrueLastActiveByUser(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  userIds: string[],
  now = new Date()
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  if (userIds.length === 0) return result;

  const cappedIds = userIds.slice(0, 2000);
  const windowIso = new Date(
    now.getTime() - TRUE_ACTIVE_WINDOW_DAYS * MS_PER_DAY
  ).toISOString();

  const profileRes = await admin
    .from('profiles')
    .select('id, created_at')
    .in('id', cappedIds);

  if (profileRes?.error) INCOMPLETE_ACTIVITY.add(result);
  // רצפה: created_at. *לא* last_active_at — ראה הסבר ב-doc-comment למעלה.
  if (Array.isArray(profileRes?.data)) {
    for (const row of profileRes.data as Array<{ id?: string; created_at?: string | null }>) {
      if (typeof row.id === 'string') {
        result.set(row.id, row.created_at ?? null);
      }
    }
  }
  const floorById = new Map(result);

  await mergeTrueActivitySignals(admin, cappedIds, windowIso, result);

  /** pass שני: רק מי שאין לו אות ב-14 ימים וגיל החשבון > 14 ימים. */
  const windowMs = new Date(windowIso).getTime();
  const staleIds = cappedIds.filter((id) => {
    const cur = result.get(id);
    if (cur !== floorById.get(id)) return false;
    const ms = cur ? new Date(cur).getTime() : NaN;
    return !Number.isFinite(ms) || ms < windowMs;
  });
  if (staleIds.length > 0) {
    const longWindowIso = new Date(
      now.getTime() - TRUE_ACTIVE_LONG_WINDOW_DAYS * MS_PER_DAY
    ).toISOString();
    await mergeTrueActivitySignals(admin, staleIds, longWindowIso, result);
  }

  return result;
}

/**
 * סטטוס ביצוע מ-Supabase בלבד (SSOT).
 *  none    — שום משימה/הרגל לא נסגרו היום, ויש פתוחים.
 *  partial — חלק נסגרו, חלק עדיין פתוחים.
 *  full    — הכל נסגר היום (אין שום פתוח).
 */
export function computeCompletionStatus(args: {
  completedHabitsCount: number;
  completedTasksCount: number;
  pendingHabitsCount: number;
  pendingTasksCount: number;
}): HabitCheckpointCompletionStatus {
  const completed = args.completedHabitsCount + args.completedTasksCount;
  const pending = args.pendingHabitsCount + args.pendingTasksCount;
  if (completed === 0 && pending === 0) return 'none';
  if (pending === 0 && completed > 0) return 'full';
  if (completed > 0 && pending > 0) return 'partial';
  return 'none';
}

/**
 * מחשב למי לשלוח בדיקה בחלון הנתון — ללא קריאות AI (רק נתונים).
 *
 * מדלג על משתמש אם:
 *  - אין לו הרגלים תואמי slot באותו יום, **וגם**
 *  - אין לו משימות שהוא סימן כ-accepted אבל עדיין לא דיווח על ביצוע.
 *
 * מי שיש לו משימות פתוחות יקבל התראה גם בלי הרגלים תואמי slot — האחריות
 * של הזרימה הזו היא לעודד למלא את מה שכבר הסכים לו.
 *
 * `lastActiveByUser` — Map מ-userId ל-ISO של תגובה אמיתית אחרונה
 * (צ'אט משתמש או ביצוע משימה), עם profiles.created_at כרצפה למשתמש חדש.
 * ה-cron route אחראי להחיל back-off של שבוע על Ghosted לפני הטריגר ל-Workflow.
 */
/**
 * Per-user response/notification tracking — מוזרק מ-`profiles` (עמודות
 * `last_responded_at`, `notification_count`) לפני התכנון.
 *
 * המסמך המקורי של Claude ביקש: דלג אם המשתמש הגיב ב-6h האחרונות, והעבר
 * ל-LLM את `notification_count` וה-`hoursSinceLastResponse` כדי שהטון
 * יוכל להתאים למשתמש שכבר קיבל הרבה התראות.
 */
export interface UserResponseInfo {
  lastRespondedAt: string | null;
  notificationCount: number;
}

export type RecentExecutionsByUser = Map<
  string,
  Array<{ task_id: string; date_key: string; slot: string; outcome?: string | null }>
>;

/**
 * מידע churn / re-engagement פר משתמש — מוזרק מה-cron route (שיודע על
 * ה-feature flag וקורא את `ai_context.reengagement`). ה-planner משתמש בזה
 * כדי לחשב מהלך תוכן ייעודי שגובר על שערי ה-cadence הרגילים.
 */
export type ReengagementUserInfo = {
  /** האם churn re-engagement מופעל למשתמש זה (feature flag + rollout). */
  enabled: boolean;
  /** מהלכים שכבר נשלחו (dedup). */
  sentMoves: ReengagementMove[];
  /** ISO של breakup — אם קיים, מפסיקים מגעים יומיים (רק passive presence). */
  breakupSentAt: string | null;
  /** קונטקסט זהות מ-onboarding (ל-Identity Reconnection, יום 7). */
  identityContext?: IdentityContext;
  /**
   * מצב המעורבות ה-persisted מהריצה הקודמת (profiles.engagement_status).
   * משמש לזיהוי חזרה מהיעדרות (welcome_back): אם היה at_risk/dormant/churned
   * ועכשיו פעיל שוב — מגיע מהלך "כיף שחזרת".
   */
  previousEngagementStatus?: string | null;
  /** סיבת העזיבה האחרונה מ-Exit Survey (churn_feedback.reason) — ל-welcome_back. */
  lastChurnReason?: string | null;
};

export type ReengagementInfoByUser = ReadonlyMap<string, ReengagementUserInfo>;

function mergeTaskLevelMetaFromRows(rows: ProgressRow[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    const meta = row.task_level_meta;
    if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
      Object.assign(out, meta as Record<string, unknown>);
    }
  }
  return out;
}

function pickTaskLevelTune(
  rows: ProgressRow[],
  userExecutions: Array<{ task_id: string; date_key: string; slot: string; outcome?: string | null }>,
  recoveryState?: UserRecoveryState | null
): NonNullable<AlmogHabitCheckpointPayload['taskLevelTune']> | undefined {
  const taskLevelMeta = mergeTaskLevelMetaFromRows(rows);

  for (const row of rows) {
    const tasks = parseJourneyTasksFull(row.journey_steps?.tasks);
      const statuses = asStatusMap(row.task_statuses);
    for (const task of tasks) {
      if (!task.leveling?.levels?.length) continue;
      if (statuses[task.id]?.status !== 'accepted') continue;

      const taskExecs = userExecutions
        .filter((e) => e.task_id === task.id)
        .map((e) => ({
          task_id: e.task_id,
          date_key: e.date_key,
          slot: e.slot as JourneyTaskSlot,
          outcome: e.outcome,
        }));
      const snapshot = computeTaskLevelProgressSnapshot({
        task,
        executions: taskExecs,
        taskLevelMeta,
      });

      if (!snapshot.shouldSuggestLevelUp && !snapshot.shouldSuggestDowngrade) continue;

      const adjustment = recommendTaskLevelAdjustment(snapshot, task);
      if (adjustment.kind === 'none' || !adjustment.nextLevelId) continue;

      const nextLabel =
        adjustment.kind === 'level_up'
          ? snapshot.nextLevelLabel
          : task.leveling.levels.find((l) => l.id === adjustment.nextLevelId)?.label ?? null;

      return {
        taskId: task.id,
        taskTitle: recoveryState
          ? resolveCheckpointTaskTitle(task.id, task.title, recoveryState).title
          : task.title,
        currentLevelLabel: snapshot.currentLevelLabel ?? 'רמה נוכחית',
        nextLevelLabel: nextLabel,
        kind: adjustment.kind,
        reason: adjustment.reason,
        successStreakDays: snapshot.successStreakCurrentLevel,
      };
    }
  }
  return undefined;
}

export function planHabitCheckpointTriggers(
  progressRows: ProgressRow[],
  slot: HabitCheckpointSlot,
  now: Date,
  todayExecutionsByUser: TodayExecutionsByUser = new Map(),
  lastActiveByUser: ReadonlyMap<string, string | null> = new Map(),
  userResponseInfo: ReadonlyMap<string, UserResponseInfo> = new Map(),
  recentExecutionsByUser: RecentExecutionsByUser = new Map(),
  reengagementByUser: ReengagementInfoByUser = new Map(),
  mealProfileByUser: MealProfileByUser = new Map(),
  recoveryStateByUser: RecoveryStateByUser = new Map()
): HabitCheckpointPlanItem[] {
  const { dateKey, weekday } = jerusalemCalendarParts(now);
  const byUser = new Map<string, ProgressRow[]>();

  for (const row of progressRows) {
    const uid = row.user_id;
    if (!byUser.has(uid)) byUser.set(uid, []);
    byUser.get(uid)!.push(row);
  }

  const out: HabitCheckpointPlanItem[] = [];

  for (const [userId, rows] of byUser) {
    /**
     * שלב cadence — מחושב מ-fetchTrueLastActiveByUser (צ'אט + executions, עם created_at כרצפה).
     * הוא משפיע רק על "מגעי נוכחות" (משתמש דורמנטי בלי משימה פתוחה).
     * דרישת מוצר: משימה לא בוצעת → 3 תזכורות ביום תמיד, גם במצב dormant.
     */
    const daysSinceLastActive = daysBetween(lastActiveByUser.get(userId) ?? null, now);
    const cadenceStage = computeCadenceStage(daysSinceLastActive);

    /**
     * 🔇 "responded recently" — נחשב כאן, אך *לא* חוסם עדיין. הדילוג מוחל
     * בהמשך רק על מגעי נוכחות (כשאין משימה פתוחה), לא על תזכורות משימה.
     */
    const respInfo = userResponseInfo.get(userId);
    const hoursSinceResp = hoursSinceLastResponse(respInfo?.lastRespondedAt ?? null, now);

    const userTodayDone = todayExecutionsByUser.get(userId) ?? new Map<string, Set<string>>();
    const habits = collectUserJourneyHabits(rows);
    const slotHabits = habits.length > 0 ? filterHabitsForSlot(habits, slot, weekday) : [];
    const habitsDoneToday = habitsDoneTodayFromTaskRows(rows, userTodayDone, dateKey);
    /** תאימות לאחור: סימון ידני ישן ב-habits_progress */
    for (const id of mergeHabitsDoneTodayFromRows(rows)) habitsDoneToday.add(id);
    const due = slotHabits.filter((h) => !habitsDoneToday.has(h.id));
    const completedTodayHabits = habits
      .filter((h) => habitsDoneToday.has(h.id))
      .map((h) => ({ id: h.id, title: h.title }));
    const userMealProfile = mealProfileByUser.get(userId) ?? null;
    const userRecovery = recoveryStateByUser.get(userId) ?? null;
    const pendingTasks = collectPendingAcceptedTasks(rows, {
      todayDoneByTask: userTodayDone,
      cronSlot: slot,
      jerusalemWeekday: weekday,
      userMealProfile,
      recoveryState: userRecovery,
    });
    const completedTodayTasks = collectCompletedAcceptedTasks(rows, {
      todayDoneByTask: userTodayDone,
      jerusalemWeekday: weekday,
      userMealProfile,
    });

    const hasRemindWork = due.length > 0 || pendingTasks.length > 0;

    /**
     * 🔇 דילוג "responded recently" (6h) — חל *רק* כשאין משימה פתוחה.
     * דרישת מוצר: משימה לא בוצעת → 3 תזכורות ביום *תמיד*, גם אם המשתמש
     * דיבר בצ'אט לפני שעה. הדילוג נועד למנוע הצפת נידג'י נוכחות למשתמש
     * שכבר בלולאה — ולא לחסום תזכורת על משימה פתוחה.
     */
    if (!hasRemindWork && isUserRespondedRecently(hoursSinceResp)) continue;

    /**
     * 🔄 שכבת churn / re-engagement — מהלך תוכן ייעודי לפי יום (ספק פרק 4).
     * מחושב רק אם ה-feature flag מופעל למשתמש. אחרי breakup מפסיקים מגעים
     * יומיים (רק passive presence דרך cron נפרד).
     */
    const reInfo = reengagementByUser.get(userId);
    let reengagementMove: ReengagementMove = 'none';
    /**
     * 🔑 reactivation: משתמש שחזר להיות פעיל (daysSinceLastActive<=1, תואם
     * computeEngagementStatus('active')) — flag ה-breakup הישן כבר לא רלוונטי
     * ובאותה ריצת cron updateEngagementStatuses ינקה אותו. בלי הסעיף הזה
     * ה-planner היה משתיק אותו מחזור נוסף (`if (breakupDone) continue`) למרות
     * שהוא חזר וגם יש לו משימה פתוחה. נתייחס אליו כלא-breakup.
     */
    const isReactivatedFromBreakup =
      Number.isFinite(daysSinceLastActive) && daysSinceLastActive <= 1;
    const breakupDone = Boolean(reInfo?.breakupSentAt) && !isReactivatedFromBreakup;
    if (reInfo?.enabled && !breakupDone) {
      reengagementMove = computeReengagementMove({
        daysSinceLastActive,
        slot,
        sentMoves: reInfo.sentMoves,
        cadenceStage,
        breakupSentAt: reInfo.breakupSentAt,
      });
    }

    /**
     * 🎉 WELCOME BACK — המשתמש חזר אחרי היעדרות (היה at_risk/dormant/churned
     * וכעת פעיל שוב). מהלך זה גובר על השגרה: בבוקר אלמוג פותח ב"כיף שחזרת",
     * מתייחס פסיכולוגית להיעדרות וזוכר את הקושי שבגללו עזב (lastChurnReason /
     * המכשול). נשלח פעם אחת — בריצת ה-cron הבאה updateEngagementStatuses כבר
     * יחזיר את הסטטוס ל-active וה-previousEngagementStatus לא יזהה היעדרות.
     */
    if (
      reInfo?.enabled &&
      slot === 'morning' &&
      isReturnFromAbsence({
        previousEngagementStatus: reInfo.previousEngagementStatus ?? null,
        daysSinceLastActive,
      })
    ) {
      reengagementMove = 'welcome_back';
    }
    const hasActiveMove = isActiveReengagementMove(reengagementMove);

    /**
     * 🔇 השהיה מכוונת של churn (ספק 4.4 + 8.5):
     *   - אחרי breakup (יום 10+) — מפסיקים את ערוץ ה-habit-checkpoint לגמרי;
     *     רק passive-presence cron מדבר מכאן והלאה (כולל עצירת תזכורות יומיות).
     *   - יום 6 בוקר/צהריים — "ספייס" מכוון; רק נוכחות ערב רכה נשארת.
     * חל רק כשאין משימה פתוחה אמיתית (hasRemindWork) — חוץ מאחרי breakup, שם
     * עוצרים גם תזכורות. שומר על מהלך ה-Identity של יום 7.
     */
    if (reInfo?.enabled) {
      if (breakupDone) continue;
      /**
       * welcome_back הוא מגע יזום של חזרה — לא משתיקים אותו גם אם נשאר
       * breakup_sent_at ישן (הוא ינוקה ב-updateEngagementStatuses באותה ריצה).
       */
      if (
        reengagementMove !== 'welcome_back' &&
        !hasRemindWork &&
        shouldSilenceForReengagement({
          daysSinceLastActive,
          slot,
          breakupSentAt: reInfo.breakupSentAt ?? null,
        })
      ) {
        continue;
      }
    }

    /**
     * דרישת מוצר:
     *   1) משימה לא בוצעת → 3 תזכורות ביום (כל ה-slots, גם dormant).
     *   2) משימה בוצעה חלקית → התראה מותאמת אישית AI (מטופל ב-pendingSlotLabels).
     *   3) הכל בוצע + אין משימות פתוחות → שקט מוחלט (ללא הודעת חיזוק).
     *
     * מגע נוכחות שקט למשתמשים דורמנטיים: רק אם cadenceStage != 'active'
     * וה-slot מותר לפי allowedSlotsForCadenceStage. ל-active users — אם הכל בוצע,
     * המערכת שותקת לחלוטין.
     *
     * אחרי breakup — אין מגעי נוכחות יומיים (passive presence מטפל).
     */
    const hasDormancyTouch =
      !hasRemindWork &&
      !breakupDone &&
      cadenceStage !== 'active' &&
      isSlotAllowedForCadenceStage(slot, cadenceStage);

    /**
     * מהלך re-engagement פעיל גובר על שערי ה-slot של ה-cadence: למשל breakup
     * ביום 10 חייב לצאת בבוקר אף ש-extended_absence מתיר רק צהריים. ה-slot כבר
     * נאכף בתוך computeReengagementMove, אז אם move != none — ה-slot נכון.
     */
    if (!hasRemindWork && !hasDormancyTouch && !hasActiveMove) continue;

    const display = pickDisplayRow(rows);
    const stepTitle = display?.journey_steps?.title?.trim() ?? null;
    const stationTitle = stationTitleFromJoin(display?.journey_steps?.journey_stations);

    const nudgeLevel = computeNudgeLevel(daysSinceLastActive);
    const completionStatus = computeCompletionStatus({
      completedHabitsCount: completedTodayHabits.length,
      completedTasksCount: completedTodayTasks.length,
      pendingHabitsCount: due.length,
      pendingTasksCount: pendingTasks.length,
    });

    /** רמת דחיפות רגשית (מהמסמך) — מודולציית טון ל-LLM. */
    const urgencyLevel = computeUrgencyLevel(slot, daysSinceLastActive);
    const notificationCount = respInfo?.notificationCount ?? 0;

    /**
     * notifyMode:
     *   remind    — יש משימה/הרגל פתוח (התראה רגילה או מותאמת AI לחלקית).
     *   reinforce — מגע נוכחות שקט למשתמשים דורמנטיים בלבד (active לא מקבל).
     */
    const notifyMode: 'remind' | 'reinforce' = hasRemindWork ? 'remind' : 'reinforce';
    const reinforceKind: 'completion' | 'presence' | undefined = hasRemindWork
      ? undefined
      : 'presence';

    const userRecentExecs = recentExecutionsByUser.get(userId) ?? [];
    const taskLevelTune = pickTaskLevelTune(rows, userRecentExecs, userRecovery);

    out.push({
      userId,
      payload: {
        userId,
        slot,
        checkpointDate: dateKey,
        notifyMode,
        reinforceKind,
        habits: due.map((h) => ({
          id: h.id,
          title: h.title,
          frequency: h.frequency,
        })),
        pendingTasks: pendingTasks.map((t) => ({
          id: t.id,
          title: t.title,
          stepTitle: t.stepTitle,
          scheduleLabel: t.scheduleLabel,
          pendingSlotLabels: t.pendingSlotLabels,
          ...(t.fromPlansPage ? { fromPlansPage: true } : {}),
        })),
        completedTodayHabits,
        completedTodayTasks,
        stepTitle,
        stationTitle,
        nudgeLevel,
        daysSinceLastActive: Number.isFinite(daysSinceLastActive)
          ? Math.min(3650, daysSinceLastActive)
          : 3650,
        completionStatus,
        cadenceStage,
        urgencyLevel,
        notificationCount,
        ...(typeof hoursSinceResp === 'number'
          ? { hoursSinceLastResponse: hoursSinceResp }
          : {}),
        ...(taskLevelTune ? { taskLevelTune } : {}),
        reengagementMove,
        ...((reengagementMove === 'identity' || reengagementMove === 'welcome_back') &&
        reInfo?.identityContext
          ? { identityContext: reInfo.identityContext }
          : {}),
        ...(reengagementMove === 'welcome_back' && reInfo?.lastChurnReason
          ? { churnReason: reInfo.lastChurnReason as AlmogHabitCheckpointPayload['churnReason'] }
          : {}),
        ...(reengagementMove === 'breakup' ? { breakupSurvey: true } : {}),
        engagementStatus: computeEngagementStatus(daysSinceLastActive),
      },
    });
  }

  return out;
}

/**
 * חיזוק נוכחות מצ'אט — מושבת לחלוטין.
 *
 * דרישת מוצר: "אם המשימה בוצעה ואין משימות אחרות פתוחות אז לא תישלח הודעה".
 * זה כולל גם מצב של "המשתמש דיבר בצ'אט היום אבל סיים הכל" — שקט מוחלט.
 *
 * הפונקציה נשמרת בחתימתה לתאימות לאחור (טסטים/imports), אך תמיד מחזירה
 * את התכנון הקיים בלי תוספות.
 */
export function appendPresenceReinforceFromChat(
  plan: HabitCheckpointPlanItem[],
  progressRows: ProgressRow[],
  slot: HabitCheckpointSlot,
  now: Date,
  chatUserIds: Set<string>,
  todayExecutionsByUser: TodayExecutionsByUser = new Map(),
  lastActiveByUser: ReadonlyMap<string, string | null> = new Map()
): HabitCheckpointPlanItem[] {
  void progressRows;
  void slot;
  void now;
  void chatUserIds;
  void todayExecutionsByUser;
  void lastActiveByUser;
  return plan;
}

/** תכנון מלא — appendPresenceReinforceFromChat מושבת לפי דרישת מוצר. */
export async function planHabitCheckpointTriggersWithChat(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  progressRows: ProgressRow[],
  slot: HabitCheckpointSlot,
  now: Date,
  todayExecutionsByUser: TodayExecutionsByUser = new Map(),
  lastActiveByUser: ReadonlyMap<string, string | null> = new Map(),
  userResponseInfo: ReadonlyMap<string, UserResponseInfo> = new Map(),
  recentExecutionsByUser: RecentExecutionsByUser = new Map(),
  reengagementByUser: ReengagementInfoByUser = new Map(),
  mealProfileByUser: MealProfileByUser = new Map(),
  recoveryStateByUser: RecoveryStateByUser = new Map()
): Promise<HabitCheckpointPlanItem[]> {
  const base = planHabitCheckpointTriggers(
    progressRows,
    slot,
    now,
    todayExecutionsByUser,
    lastActiveByUser,
    userResponseInfo,
    recentExecutionsByUser,
    reengagementByUser,
    mealProfileByUser,
    recoveryStateByUser
  );
  const chatIds = await fetchUserIdsWithChatToday(admin, now);
  return appendPresenceReinforceFromChat(
    base,
    progressRows,
    slot,
    now,
    chatIds,
    todayExecutionsByUser,
    lastActiveByUser
  );
}
