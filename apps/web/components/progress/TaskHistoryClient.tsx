'use client';

import Link from 'next/link';
import { PageBackButton } from '../shared/PageBackButton';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useProgressLiveRefresh } from '../../lib/journey/use-progress-live-refresh';
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Flame,
  History,
  Loader2,
  MapPin,
  Target,
  TrendingUp,
} from 'lucide-react';
import { slotLabel } from '../../lib/journey/task-schedule';
import type {
  TaskHistoryDay,
  TaskHistoryDayStatus,
  TaskHistoryEntry,
  TaskHistoryRange,
  TaskHistoryReport,
} from '../../lib/journey/build-task-history';
import type { JourneyTaskSlot } from '../../lib/types/journey';
import { AlmogScreenCoach } from '@/lib/module-api/agent/components-ai-AlmogScreenCoach';
import { AlmogAvatarChipWithNameTag } from '../journey/AlmogPresence';
import { DayDetailPopup, type DayExecRow } from '../tasks/DayDetailPopup';
import { LeafDivider, SectionTitle } from '../shared/SectionTitle';
import { SectionTabs } from '@/components/shared/SectionTabs';
import { StatTile } from '@/components/shared/StatTile';
import { RevealList } from '../shared/RevealList';
import { hebrewDaysLabel } from '../../lib/text/hebrew-plural';
import { formatHebrewRelativeFromDateKey } from '../../lib/time/hebrew-relative';
import { usePersonalGreeting } from '../../lib/time/usePersonalGreeting';
import {
  historyPageGreeting,
  historyPageAlmogHeroBody,
  historyPageSuccessEncouragement,
  type ProfileGender,
} from '@/lib/module-api/auth-signup/lib-profile-personalized-copy';

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};
const itemAnim = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: 'easeOut' as const } },
};

const PERIOD_TABS: { id: TaskHistoryRange; label: string }[] = [
  { id: 'day', label: 'היום' },
  { id: 'week', label: 'שבוע' },
  { id: 'month', label: 'חודש' },
  { id: 'year', label: 'שנה' },
  { id: 'all', label: 'הכל' },
];

/* ── Status config ──────────────────────────────────────────────── */
const DAY_STATUS: Record<
  TaskHistoryDayStatus,
  { label: string; dot: string; bg: string; text: string; border: string }
> = {
  done: {
    label: 'הושלם',
    dot: 'bg-primary-500',
    bg: 'rgba(16,185,129,0.14)',
    text: 'text-primary-900',
    border: 'border-primary-300/60',
  },
  in_progress: {
    label: 'בתהליך',
    dot: 'bg-secondary-400',
    bg: 'rgba(14,165,233,0.12)',
    text: 'text-secondary-900',
    border: 'border-secondary-300/60',
  },
  partial: {
    label: 'חלקי',
    dot: 'bg-accent-500',
    bg: 'rgba(245,158,11,0.14)',
    text: 'text-accent-900',
    border: 'border-accent-300/60',
  },
  pending: {
    label: 'פתוח',
    dot: 'bg-secondary-300',
    bg: 'rgba(14,165,233,0.08)',
    text: 'text-secondary-800',
    border: 'border-secondary-200/50',
  },
  missed: {
    label: 'פספוס',
    dot: 'bg-coral-300/90',
    bg: 'rgba(244,63,94,0.09)',
    text: 'text-coral-800/90',
    border: 'border-coral-200/50',
  },
  off: {
    label: 'לא פעיל',
    dot: 'bg-ink-200/80',
    bg: 'rgba(158,187,193,0.2)',
    text: 'text-ink-500',
    border: 'border-ink-200/40',
  },
  before_accept: {
    label: 'לפני קבלה',
    dot: 'bg-ink-100',
    bg: 'rgba(158,187,193,0.14)',
    text: 'text-ink-500',
    border: 'border-ink-100/40',
  },
};

/* ── Formatters ─────────────────────────────────────────────────── */
function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('he-IL', {
    timeZone: 'Asia/Jerusalem',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('he-IL', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function jerusalemTodayKey(): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/* ── Aggregate day status across all tasks ──────────────────────── */
type AggStatus = 'done' | 'partial' | 'in_progress' | 'pending' | 'missed' | 'off';

function aggregateDayStatus(days: TaskHistoryDay[]): AggStatus {
  const visible = days.filter((d) => d.status !== 'off' && d.status !== 'before_accept');
  if (visible.length === 0) return 'off';
  const hasDone = visible.some((d) => d.status === 'done');
  const hasPartial = visible.some((d) => d.status === 'partial');
  const hasInProgress = visible.some((d) => d.status === 'in_progress');
  const hasPending = visible.some((d) => d.status === 'pending');
  const hasMissed = visible.some((d) => d.status === 'missed');
  if (visible.every((d) => d.status === 'done')) return 'done';
  if (hasInProgress || (hasDone && (hasPartial || hasPending))) return 'in_progress';
  if (hasPartial || hasDone) return 'partial';
  if (hasPending) return 'pending';
  if (hasMissed) return 'missed';
  return 'off';
}

const AGG_DOT: Record<AggStatus, string> = {
  done: 'bg-primary-500',
  partial: 'bg-accent-500',
  in_progress: 'bg-secondary-400',
  pending: 'bg-secondary-300',
  missed: 'bg-coral-300/85',
  off: 'bg-ink-200/70',
};

/* ── Period timeline strip (week/month/year) ────────────────────── */
function PeriodTimeline({
  tasks,
  todayKey,
  onSelectDay,
  activeKey,
}: {
  tasks: TaskHistoryEntry[];
  todayKey: string;
  onSelectDay: (dateKey: string) => void;
  activeKey: string | null;
}) {
  const dateKeys = useMemo(() => {
    const set = new Set<string>();
    for (const task of tasks) {
      for (const day of task.days) {
        if (day.status !== 'off' && day.status !== 'before_accept') {
          set.add(day.date_key);
        }
      }
    }
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [tasks]);

  if (dateKeys.length === 0) return null;

  return (
    <div className="crystal-surface rounded-[22px] p-4">
      <p className="mb-2 text-start text-sm font-bold text-ink-soft">
        {hebrewDaysLabel(dateKeys.length)}
      </p>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
        {dateKeys.map((dateKey) => {
          const dayRows = tasks.flatMap((t) => t.days.filter((d) => d.date_key === dateKey));
          const agg = aggregateDayStatus(dayRows);
          const isToday = dateKey === todayKey;
          const isActive = activeKey === dateKey;
          const totalExec = dayRows.reduce((s, d) => s + d.done_slots, 0);
          return (
            <button
              key={dateKey}
              type="button"
              onClick={() => onSelectDay(dateKey)}
              className={`flex min-w-[38px] flex-col items-center gap-0.5 px-1 py-1.5 rounded-xl transition active:scale-95 no-tap-highlight touch-manipulation shrink-0 ${
                isActive ? 'bg-primary-100/90 ring-1 ring-primary-400/60' : 'hover:bg-primary-50/70'
              }`}
            >
              <span className={`h-3 w-3 rounded-full ${AGG_DOT[agg]} ${isToday ? 'ring-2 ring-secondary-300/70' : ''}`} />
              <span className="text-xs font-bold text-ink-soft">{dateKey.slice(8)}</span>
              {totalExec > 0 ? (
                <span className="text-xs font-black text-primary-800">{totalExec}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2 justify-end mt-2 text-xs font-semibold text-ink-soft">
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-primary-500" />הושלם</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent-500" />חלקי</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-secondary-400" />בתהליך</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-secondary-300" />פתוח</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-coral-300/85" />פספוס</span>
      </div>
    </div>
  );
}

/* ── Day row inside expanded task card ─────────────────────────── */
function DayRow({ day, todayKey }: { day: TaskHistoryDay; todayKey: string }) {
  const [open, setOpen] = useState(false);
  const st = DAY_STATUS[day.status];
  const hasExec = day.executions.length > 0;

  if (day.status === 'off' || day.status === 'before_accept') return null;

  return (
    <div className={`rounded-2xl px-3 py-2.5 border ${st.border}`} style={{ background: st.bg }}>
      <button
        type="button"
        onClick={() => hasExec && setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-start"
        disabled={!hasExec}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${st.dot}`} />
          <span className={`text-xs font-bold ${st.text}`}>
            {formatHebrewRelativeFromDateKey(day.date_key, todayKey)}
          </span>
          <span
            className={`text-xs font-semibold px-2 py-0.5 rounded-full ${st.text}`}
            style={{ background: 'rgba(158,187,193,0.34)' }}
          >
            {st.label}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {day.was_due && day.expected_slots > 1 ? (
            <span className="text-xs font-bold text-ink-soft">
              {day.done_slots}/{day.expected_slots}
            </span>
          ) : null}
          {hasExec ? (
            <ChevronDown className={`w-3.5 h-3.5 text-ink-soft transition-transform ${open ? 'rotate-180' : ''}`} />
          ) : null}
        </div>
      </button>

      <AnimatePresence initial={false}>
        {open && hasExec ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <ul className="mt-2 space-y-1.5 pt-2" style={{ borderTop: '1px solid rgba(11,74,92,0.14)' }}>
              {day.executions.map((ex, i) => (
                <li key={`${ex.slot}-${ex.completed_at}-${i}`} className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-primary-800 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    {slotLabel(ex.slot as JourneyTaskSlot)}
                  </span>
                  <span className="text-ink-soft font-medium tabular-nums">
                    {formatTimeOnly(ex.completed_at)}
                  </span>
                </li>
              ))}
            </ul>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ── Task encouragement helper ──────────────────────────────────── */
function getTaskEncouragement(task: TaskHistoryEntry, gender: ProfileGender): string | null {
  if (task.missed_days_in_range === 0 && task.active_days_in_range > 0) {
    return 'הכל מתועד, כל יום שנחשב נמצא כאן';
  }
  if (task.current_streak >= 3) {
    return `🔥 ${task.current_streak} ימים ברצף. ככה הרגל נבנה`;
  }
  if (task.partial_days_in_range > 0) {
    return `כל צעד קטן נחשב, גם ${task.partial_days_in_range} ימים חלקיים הם תנועה`;
  }
  if (task.pending_days_in_range > 0) {
    return 'היום עוד פתוח, אפשר להשלים עכשיו';
  }
  if (task.missed_days_in_range > 0) {
    return gender === 'female'
      ? 'אל תוותרי, מחר מתחיל יום חדש'
      : 'אל תוותר, מחר מתחיל יום חדש';
  }
  return null;
}

/* ── Task card — glass, expandable ──────────────────────────────── */
function TaskCard({
  task,
  todayKey,
  gender,
}: {
  task: TaskHistoryEntry;
  todayKey: string;
  gender: ProfileGender;
}) {
  const [expanded, setExpanded] = useState(false);
  const visibleDays = task.days.filter(
    (d) => d.status !== 'off' && d.status !== 'before_accept'
  );

  const encouragement = getTaskEncouragement(task, gender);

  return (
    <article className="crystal-surface rounded-[22px] overflow-hidden">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="w-full p-4 text-start">
        <div className="flex items-start gap-3">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl member-well"
          >
            {task.task_emoji}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-base font-black text-primary-950 leading-snug line-clamp-2">
                  {task.task_title}
                </p>
                <p className="text-xs font-semibold text-ink-soft mt-0.5 flex items-center gap-1 flex-wrap">
                  <MapPin className="w-3 h-3 shrink-0" />
                  {task.step_number > 0 ? `צעד ${task.step_number}: ${task.step_title}` : task.step_title}
                </p>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-ink-soft shrink-0 mt-1 transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </div>

            <div className="flex flex-wrap gap-1.5 mt-2">
              <span
                className="text-xs font-bold px-2 py-0.5 rounded-full text-primary-900"
                style={{ background: 'rgba(16,185,129,0.16)', border: '1px solid rgba(4,120,87,0.24)' }}
              >
                {task.schedule_label}
              </span>
              {task.schedule === 'one_time' && task.execution_done ? (
                <span
                  className="text-xs font-bold px-2 py-0.5 rounded-full text-secondary-900"
                  style={{ background: 'rgba(20,184,166,0.18)', border: '1px solid rgba(15,118,110,0.26)' }}
                >
                  בוצע ✓
                </span>
              ) : null}
              {task.current_streak > 0 ? (
                <span
                  className="text-xs font-bold px-2 py-0.5 rounded-full text-energy-900 inline-flex items-center gap-0.5"
                  style={{ background: 'rgba(245,158,11,0.18)', border: '1px solid rgba(180,83,9,0.26)' }}
                >
                  <Flame className="w-3 h-3" />
                  רצף {task.current_streak}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-primary-900/10" aria-hidden>
            <div className="h-full rounded-full bg-linear-to-l from-brand-700 to-primary-500" style={{ width: `${task.success_rate_pct}%` }} />
          </div>
          <span className="shrink-0 text-xs font-bold text-primary-900">
            {task.success_rate_pct}% הצלחה, {task.total_executions_in_range} ביצועים
          </span>
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 space-y-3 pt-3" style={{ borderTop: '1px solid rgba(11,74,92,0.14)' }}>
              <div className="grid grid-cols-4 gap-1.5">
                <StatCell label="ביצועים" value={String(task.total_executions_in_range)} accent="emerald" />
                <StatCell label="הצלחה" value={`${task.success_rate_pct}%`} accent="emerald" />
                <StatCell label="חלקי" value={String(task.partial_days_in_range)} accent="amber" />
                <StatCell label="פספוס" value={String(task.missed_days_in_range)} accent="rose" />
              </div>

        {encouragement ? (
          <p
            className="text-start text-sm font-medium leading-relaxed text-ink-soft"
          >
            {encouragement}
          </p>
        ) : null}

              <div
                className="member-well rounded-2xl px-3 py-1 divide-y divide-primary-950/10"
              >
                <MetaRow icon={<CalendarDays className="w-3.5 h-3.5" />} label="קיבלתי על עצמי" value={formatDateTime(task.accepted_at)} />
                <MetaRow icon={<Clock className="w-3.5 h-3.5" />} label="ביצוע ראשון" value={formatDateTime(task.first_execution_at)} />
                <MetaRow icon={<History className="w-3.5 h-3.5" />} label="ביצוע אחרון" value={formatDateTime(task.last_execution_at)} />
                {task.best_streak > 0 ? (
                  <MetaRow icon={<Flame className="w-3.5 h-3.5" />} label="שיא רצף" value={`${task.best_streak} ימים`} />
                ) : null}
              </div>

              {task.task_description ? (
                <p
                  className="text-sm text-ink-soft leading-relaxed"
                >
                  {task.task_description}
                </p>
              ) : null}

              {visibleDays.length > 0 ? (
                <div>
                  <p className="text-sm font-bold text-ink-soft mb-2">יומן לפי יום</p>
                  <div className="space-y-2 max-h-[min(50vh,360px)] overflow-y-auto ps-0.5">
                    {visibleDays.map((day) => (
                      <DayRow key={day.date_key} day={day} todayKey={todayKey} />
                    ))}
                  </div>
                </div>
              ) : (
                <p
                  className="text-sm text-ink-soft text-center py-3"
                >
                  אין ביצועים מתועדים בתקופה זו
                </p>
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </article>
  );
}

function MetaRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div
      className="flex items-center justify-between gap-2 py-2.5 text-sm"
    >
      <span className="font-bold tabular-nums text-primary-900">{value}</span>
      <span className="flex items-center gap-1.5 text-ink-soft font-semibold">
        {label}
        <span className="text-primary-800">{icon}</span>
      </span>
    </div>
  );
}

function StatCell({ label, value, accent }: { label: string; value: string; accent: 'emerald' | 'amber' | 'rose' }) {
  const bg: Record<string, string> = { emerald: 'rgba(16,185,129,0.13)', amber: 'rgba(245,158,11,0.16)', rose: 'rgba(244,63,94,0.10)' };
  const border: Record<string, string> = { emerald: 'rgba(110,231,183,0.4)', amber: 'rgba(251,191,36,0.4)', rose: 'rgba(251,113,133,0.35)' };
  const text: Record<string, string> = { emerald: 'text-primary-900', amber: 'text-accent-900', rose: 'text-coral-800/90' };
  return (
    <div className="rounded-xl px-1.5 py-2 text-center" style={{ background: bg[accent], border: `1px solid ${border[accent]}` }}>
      <p className="text-xs font-semibold text-ink-soft">{label}</p>
      <p className={`text-base font-black tabular-nums ${text[accent]}`}>{value}</p>
    </div>
  );
}

/* ── Main client ────────────────────────────────────────────────── */
export function TaskHistoryClient({
  userId,
  firstName = 'חבר',
  gender = null,
  initialReport,
}: {
  userId: string;
  firstName?: string;
  gender?: ProfileGender;
  initialReport: TaskHistoryReport;
}) {
  const [report, setReport] = useState<TaskHistoryReport>(initialReport);
  const [range, setRange] = useState<TaskHistoryRange>(initialReport.meta.range);
  const [loading, setLoading] = useState(false);
  const [liveRefreshing, setLiveRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [popupDateKey, setPopupDateKey] = useState<string | null>(null);

  const todayKey = jerusalemTodayKey();
  const greeting = usePersonalGreeting();
  const heroSeed = useMemo(
    () => report.total_accepted_lifetime + report.total_executions_in_range,
    [report.total_accepted_lifetime, report.total_executions_in_range]
  );
  const almogHeroBody = historyPageAlmogHeroBody(gender, firstName, heroSeed);

  const fetchReport = useCallback(
    async (next: TaskHistoryRange, opts: { silent?: boolean } = {}) => {
      if (opts.silent) setLiveRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/v1/task-history?range=${next}`, { credentials: 'include' });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `שגיאה ${res.status}`);
        }
        const data = (await res.json()) as TaskHistoryReport;
        setReport(data);
      } catch (e) {
        if (!opts.silent) setError(e instanceof Error ? e.message : 'טעינה נכשלה');
      } finally {
        if (opts.silent) setLiveRefreshing(false);
        else setLoading(false);
      }
    },
    []
  );

  const loadRange = useCallback(
    async (next: TaskHistoryRange) => {
      setRange(next);
      await fetchReport(next);
    },
    [fetchReport]
  );

  const rangeRef = useRef(range);
  rangeRef.current = range;
  useProgressLiveRefresh(userId, () => {
    void fetchReport(rangeRef.current, { silent: true });
  });

  const [justSynced, setJustSynced] = useState(false);
  useEffect(() => {
    if (!liveRefreshing && justSynced) {
      const id = setTimeout(() => setJustSynced(false), 1200);
      return () => clearTimeout(id);
    }
    if (liveRefreshing) setJustSynced(true);
  }, [liveRefreshing, justSynced]);

  const popupRows = useMemo((): DayExecRow[] => {
    if (!popupDateKey) return [];
    const rows: DayExecRow[] = [];
    for (const task of report.tasks) {
      const day = task.days.find((d) => d.date_key === popupDateKey);
      if (!day) continue;
      for (const ex of day.executions) {
        rows.push({
          task_id: task.task_id,
          task_title: task.task_title,
          task_emoji: task.task_emoji,
          step_number: task.step_number,
          step_title: task.step_title,
          slot: ex.slot,
          completed_at: ex.completed_at,
          source: ex.source,
        });
      }
    }
    return rows.sort((a, b) => a.completed_at.localeCompare(b.completed_at));
  }, [popupDateKey, report.tasks]);

  const { meta, tasks, rejected_tasks: rejected } = report;
  const showTimeline = range !== 'day' && tasks.length > 0;
  const successEncouragement = historyPageSuccessEncouragement(gender, report.overall_success_rate_pct);

  const statsGrid = [
    {
      label: 'משימות פעילות',
      value: String(report.total_accepted_lifetime),
      icon: Target,
      iconBg: 'rgba(20,184,166,0.12)',
      iconColor: '#0f766e',
    },
    {
      label: 'ביצועים בתקופה',
      value: String(report.total_executions_in_range),
      icon: CheckCircle2,
      iconBg: 'rgba(99,102,241,0.10)',
      iconColor: '#6366f1',
    },
    {
      label: 'ימים פעילים',
      value: String(report.active_days_in_range),
      icon: CalendarDays,
      iconBg: 'rgba(245,158,11,0.12)',
      iconColor: '#d97706',
    },
    {
      label: 'אחוז הצלחה',
      value: `${report.overall_success_rate_pct}%`,
      icon: TrendingUp,
      iconBg: 'rgba(249,115,22,0.10)',
      iconColor: '#ea580c',
    },
  ];

  return (
    <div
      className="min-h-full"
      dir="rtl"
      data-ssot-history-rejected={rejected.length}
      data-ssot-history-accepted={report.total_accepted_lifetime}
    >
      {/* ─── Hero Header ─── */}
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="member-hero isolate -mt-16 relative overflow-hidden pt-16"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-2/3"
          style={{ background: 'linear-gradient(180deg, rgba(246,242,233,0.22) 0%, rgba(246,242,233,0) 100%)' }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-s-16 -top-12 h-48 w-48 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(246,242,233,0.28), transparent 68%)' }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute -bottom-10 -inset-e-16 h-56 w-56 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(45,212,191,0.45), transparent 70%)' }}
        />

        <div className="relative z-10 mx-auto max-w-136 px-4 pb-14 pt-5">
          <div className="mb-6 flex justify-start">
            <PageBackButton href="/progress" label="להתקדמות" />
          </div>

          {/* Avatar + title side-by-side (same composition as ProgressPageClient) */}
          <div className="flex items-start gap-3">
            <div className="shrink-0">
              <AlmogAvatarChipWithNameTag size={92} nameTagVariant="prominent" />
            </div>
            <div className="min-w-0 flex-1 text-start">
              <p
                className="font-display text-sm font-bold text-on-dark leading-tight"
              >
                {historyPageGreeting(firstName)}
              </p>
              {greeting.occasionGreeting ? (
                <p
                  className="mt-1 text-xs font-bold leading-relaxed wrap-break-word"
                  style={{
                    color:
                      greeting.tone === 'festive'
                        ? '#FFD97D'
                        : greeting.tone === 'solemn'
                          ? 'rgba(246,242,233,0.78)'
                          : 'rgba(246,242,233,0.92)',
                    fontStyle: greeting.tone === 'solemn' ? 'italic' : 'normal',
                  }}
                >
                  {greeting.occasionGreeting}
                </p>
              ) : (
                <p className="mt-1 text-xs font-semibold text-on-dark/80">
                  {greeting.timeGreeting.replace(/,$/, '')}
                </p>
              )}
              <h1
                className="mt-2 font-display text-2xl font-black text-on-dark tracking-tight wrap-break-word leading-snug"
              >
                היסטוריית משימות
              </h1>
              <p
                className="mt-1.5 text-sm font-medium leading-relaxed text-on-dark wrap-break-word"
              >
                {almogHeroBody}
              </p>
            </div>
          </div>
        </div>
      </motion.header>

      <div className="member-sheet relative z-3 -mt-7 rounded-t-[28px] border-t border-on-dark/50 px-4 pb-10 pt-4">
        <div className="mx-auto max-w-lg space-y-6">
        <div className="pt-2">
        {/* ─── Period tabs ─── */}
        <section>
          <h2 className="sr-only">איזו תקופה להציג</h2>
          <div className="crystal-surface rounded-[22px] p-3">
            <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-hide">
              {PERIOD_TABS.map((tab) => {
                const active = range === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={loading}
                    onClick={() => void loadRange(tab.id)}
                    aria-pressed={active}
                    className={`shrink-0 min-h-11 min-w-[52px] px-3 rounded-xl text-sm font-bold transition disabled:opacity-60 ${
                      active ? 'member-hero text-on-dark shadow-md' : 'member-well text-ink-soft'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
              {loading ? (
                <span className="flex items-center px-2 text-primary-800">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </span>
              ) : null}
            </div>
            <p className="text-sm font-semibold text-ink-soft text-center mt-2 px-1 flex items-center justify-center gap-1.5">
              <span>
                {meta.label}
                {meta.range !== 'day' ? `, ${meta.from} עד ${meta.to}` : ''}
              </span>
              <AnimatePresence>
                {liveRefreshing ? (
                  <motion.span
                    key="sync-indicator"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="inline-flex items-center gap-1 text-primary-800"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-primary-500 animate-pulse" />
                    לייב
                  </motion.span>
                ) : justSynced ? (
                  <motion.span
                    key="synced-indicator"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="inline-flex items-center gap-1 text-primary-800"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-primary-500" />
                    סונכרן
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </p>
          </div>
        </section>
        </div>

        {error ? (
          <div
            className="rounded-2xl px-4 py-3 text-sm font-medium text-center text-coral-900"
            style={{ background: 'rgba(255,228,230,0.7)', border: '1px solid rgba(251,113,133,0.35)' }}
          >
            {error}
          </div>
        ) : null}

        <SectionTabs
          label="אזורי ההיסטוריה"
          tabs={[
            {
              id: 'overview',
              label: 'מבט כללי',
              panel: (
                <>
        {/* ─── Stats grid (4 cards — same as progress page) ─── */}
        <section>
          <SectionTitle title="במבט אחד" subtitle={meta.label} />
          <motion.div
            variants={container}
            initial="hidden"
            animate="show"
            className="grid grid-cols-2 gap-3"
          >
            {statsGrid.map((s) => (
              <motion.div
                key={s.label}
                variants={itemAnim}
              >
                <StatTile icon={s.icon} iconBg={s.iconBg} iconColor={s.iconColor} value={s.value} label={s.label} />
              </motion.div>
            ))}
          </motion.div>

          {/* Success encouragement chip */}
          {successEncouragement ? (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.3 }}
              className="mt-3 rounded-2xl border border-primary-600/30 bg-primary-500/20 px-4 py-3 text-start text-sm font-bold text-primary-900"
            >
              {successEncouragement}
            </motion.div>
          ) : null}
        </section>

        {/* ─── Period timeline ─── */}
        {showTimeline ? (
          <section>
            <SectionTitle title="ציר זמן" subtitle="לחיצה על יום מציגה מה קרה בו" />
            <PeriodTimeline
              tasks={tasks}
              todayKey={todayKey}
              onSelectDay={setPopupDateKey}
              activeKey={popupDateKey}
            />
          </section>
        ) : null}

        {/* ─── AlmogScreenCoach ─── */}
        <LeafDivider />
        <AlmogScreenCoach
          title="אלמוג קורא את ההיסטוריה"
          body="המספרים כאן לא נועדו לשפוט. אפשר לבקש מאלמוג לזהות דפוס, להבין איפה זה נשבר, ולהציע שינוי קטן למשימה."
          prompt="אלמוג, תסתכל איתי על היסטוריית המשימות שלי. איזה דפוס אתה רואה ומה שינוי קטן שכדאי לעשות?"
          cta="נתח איתי את הדפוס"
        />
                </>
              ),
            },
            {
              id: 'tasks',
              label: 'משימות',
              count: tasks.length,
              panel: (
                <>
        {/* ─── Task list ─── */}
        {tasks.length === 0 ? (
          <section>
            <SectionTitle title="משימות" subtitle="כל המשימות שלך" />
            <div className="crystal-surface rounded-[22px] text-center py-10 px-4">
              <div className="text-5xl mb-3">📋</div>
              <h3
                className="font-display text-lg font-black text-primary-950 mb-2"
              >
                עדיין אין משימות מקובלות
              </h3>
              <p className="text-ink-soft text-sm mb-6 leading-relaxed">
                במסע, לחץ &quot;מקובל עליי&quot; על משימה, וההיסטוריה תופיע כאן
              </p>
              <Link
                href="/journey"
                className="inline-flex items-center justify-center px-6 py-3 rounded-2xl font-bold text-on-dark member-hero"
              >
                למסע שלי
              </Link>
            </div>
          </section>
        ) : (
          <section>
            <h2 className="sr-only">המשימות שלי</h2>
            <RevealList limit={4} noun="משימות">
              {tasks.map((task) => (
                <TaskCard key={task.task_id} task={task} todayKey={todayKey} gender={gender} />
              ))}
            </RevealList>
          </section>
        )}
                </>
              ),
            },
            ...(rejected.length > 0
              ? [
                  {
                    id: 'rejected',
                    label: 'לא לקחתי',
                    count: rejected.length,
                    panel: (
          <section>
            <h2 className="sr-only">משימות שלא לקחתי על עצמי</h2>
            <div className="crystal-surface rounded-[22px] p-4">
              <ul className="space-y-2">
                {rejected.map((r) => (
                  <li
                    key={`${r.source ?? 'journey'}-${r.task_id}`}
                    className="flex items-center justify-between gap-2 border-b border-primary-950/10 pb-2 text-sm last:border-0 last:pb-0"
                  >
                    <span className="text-ink-soft shrink-0 text-xs tabular-nums">
                      {r.rejected_at ? formatDateTime(r.rejected_at) : ''}
                    </span>
                    <span className="font-medium text-primary-950 text-start min-w-0 line-clamp-1">
                      {r.task_title}
                      <span className="text-ink-soft font-normal">
                        {' '}
                        · {r.source === 'almog' ? 'מאלמוג' : `צעד ${r.step_number}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
                    ),
                  },
                ]
              : []),
          ]}
        />
        </div>
      </div>

      <DayDetailPopup
        open={Boolean(popupDateKey)}
        dateKey={popupDateKey}
        todayKey={todayKey}
        rows={popupRows}
        onClose={() => setPopupDateKey(null)}
      />
    </div>
  );
}
