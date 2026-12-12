'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Repeat,
  Sparkles,
  Snowflake,
  X,
} from 'lucide-react';
import { fetchUserTaskSnapshot } from '@/lib/client/user-task-snapshot';
import { isAlmogOpenStatus, type UserTaskSnapshotCounts } from '@/lib/tasks/user-task-ssot';
import { AlmogAvatarChip } from './AlmogPresence';

/* טיפוסי תצוגה — תואמים ל-API /api/v1/almog-assignments */
interface AssignmentView {
  id: string;
  title: string;
  reason: string | null;
  detail: string | null;
  status: 'proposed' | 'active' | 'frozen' | 'completed' | 'dropped';
  schedule: 'one_time' | 'daily' | 'weekly';
  given_at: string;
  due_at: string | null;
  last_done_at: string | null;
  done_count: number;
}

interface FocusView {
  id: string;
  status: 'proposed' | 'active';
  reason: string | null;
  paused_scope: 'reminders' | 'reminders_and_dim';
  ends_at: string | null;
}

interface CompletedView {
  id: string;
  title: string;
  reason: string | null;
  schedule: 'one_time' | 'daily' | 'weekly';
  given_at: string;
  last_done_at: string | null;
  done_count: number;
}

const SCHEDULE_LABEL: Record<AssignmentView['schedule'], string> = {
  one_time: 'חד-פעמי',
  daily: 'כל יום',
  weekly: 'שבועי',
};

const PAGE_SIZE = 3;

function formatDay(iso: string | null): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit' }).format(new Date(t));
}

function buildDynamicHeadline(
  visible: AssignmentView[],
  focus: FocusView | null
): { title: string; subtitle: string } {
  if (focus?.status === 'active') {
    return {
      title: 'בוא נתמקד רק במה שחשוב עכשיו',
      subtitle: focus.reason
        ? `אני מרכז אותך ב${focus.reason}`
        : 'שאר המשימות מחכות בצד — בלי לחץ',
    };
  }
  if (focus?.status === 'proposed') {
    return {
      title: 'יש לי רעיון — בוא נוריד רעש',
      subtitle: 'אפשר לעצור תזכורות על שאר המשימות לרגע',
    };
  }
  if (visible.length === 1) {
    return {
      title: 'דיברנו על משימה אחת',
      subtitle: 'תסמן לי כשעשית — אני איתך',
    };
  }
  if (visible.length > 1) {
    return {
      title: `יש לנו ${visible.length} משימות פתוחות`,
      subtitle: 'נעשה אחת בכל פעם, בסדר?',
    };
  }
  return {
    title: 'רוצה לראות מה עוד יש?',
    subtitle: 'פתח ונעבור על זה יחד',
  };
}

function useAlmogAssignments() {
  const [assignments, setAssignments] = useState<AssignmentView[]>([]);
  const [proposed, setProposed] = useState<AssignmentView[]>([]);
  const [focus, setFocus] = useState<FocusView | null>(null);
  const [completed, setCompleted] = useState<CompletedView[]>([]);
  const [ssotCounts, setSsotCounts] = useState<UserTaskSnapshotCounts | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, snapshot] = await Promise.all([
        fetch('/api/v1/almog-assignments', { credentials: 'include' }),
        fetchUserTaskSnapshot(),
      ]);
      if (!res.ok) return;
      const json = (await res.json()) as {
        assignments: AssignmentView[];
        proposed?: AssignmentView[];
        focus: FocusView | null;
        completed?: CompletedView[];
      };
      setAssignments(Array.isArray(json.assignments) ? json.assignments : []);
      setProposed(Array.isArray(json.proposed) ? json.proposed : []);
      setFocus(json.focus ?? null);
      setCompleted(Array.isArray(json.completed) ? json.completed : []);
      if (snapshot?.counts) setSsotCounts(snapshot.counts);
    } catch {
      /* שקט — לא שוברים את עמוד המסע */
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = useCallback(
    async (payload: Record<string, unknown>, key: string) => {
      setBusyId(key);
      try {
        await fetch('/api/v1/almog-assignments', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        await load();
      } catch {
        /* ignore */
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

  // SSOT: active|frozen = משימה פתוחה (זהה לתוכנית / בית).
  const visible = assignments.filter((a) => isAlmogOpenStatus(a.status));
  const openCount = ssotCounts?.almog.active ?? visible.length;

  return { visible, proposed, openCount, focus, completed, ssotCounts, loaded, busyId, act };
}

/** משימות אישיות שהושלמו — בתחתית העמוד */
export function AlmogCompletedSection() {
  const { completed, loaded } = useAlmogAssignments();
  if (!loaded || completed.length === 0) return null;

  return (
    <div className="mt-6">
      <div className="mb-2.5 flex items-center gap-2.5 px-1">
        <AlmogAvatarChip size={28} />
        <div className="text-start">
          <p
            className="text-[14px] font-black leading-snug"
            style={{ color: '#1A1730', fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
          >
            {completed.length === 1
              ? 'סגרנו משימה אחת ביחד'
              : `סגרנו ${completed.length} משימות ביחד`}
          </p>
          <p className="text-xs text-primary-800/65">זה מה שכבר עשית — שווה לזכור</p>
        </div>
      </div>
      <CompletedList items={completed} compact />
    </div>
  );
}

/**
 * פאנל תחתון — משימות פעילות מאלמוג + מצב פוקוס, באקורדיון שלא מציף את המסך.
 */
export function AlmogAssignmentsSection() {
  const { visible, proposed, openCount, focus, completed, ssotCounts, loaded, busyId, act } =
    useAlmogAssignments();
  const [expanded, setExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  if (loaded && visible.length === 0 && proposed.length === 0 && !focus) return null;
  if (!loaded) return null;

  const headline = buildDynamicHeadline(visible, focus);
  const shown = visible.slice(0, visibleCount);
  const hasMore = visible.length > visibleCount;
  const summaryCount = openCount + proposed.length + (focus ? 1 : 0);

  return (
    <motion.section
      data-ssot-almog-active={openCount}
      data-ssot-unified-active={ssotCounts?.unified.active ?? ''}
      data-ssot-unified-rejected={ssotCounts?.unified.rejected ?? ''}
      dir="rtl"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] as const }}
      className="mt-7"
    >
      <div
        className="overflow-hidden rounded-[24px]"
        style={{
          background:
            'linear-gradient(135deg, rgba(246,242,233,0.92) 0%, rgba(232,232,237,0.72) 100%)',
          backdropFilter: 'blur(14px) saturate(160%)',
          WebkitBackdropFilter: 'blur(14px) saturate(160%)',
          border: '1px solid rgba(110,231,183,0.45)',
          boxShadow: '0 8px 22px rgba(6,78,59,0.10), inset 0 1px 0 rgba(248,251,246,0.55)',
        }}
      >
        {/* כותרת אקורדיון */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center gap-3 px-4 py-4 text-start no-tap-highlight"
          aria-expanded={expanded}
        >
          <AlmogAvatarChip size={40} />
          <div className="min-w-0 flex-1">
            <p
              className="text-[15px] font-black leading-snug"
              style={{ color: '#1A1730', fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
            >
              {headline.title}
            </p>
            <p className="mt-0.5 text-xs text-primary-800/70">{headline.subtitle}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {summaryCount > 0 ? (
              <span
                className="rounded-full px-2 py-0.5 text-xs font-bold text-primary-800"
                style={{ background: 'rgba(16,185,129,0.16)' }}
              >
                {summaryCount}
              </span>
            ) : null}
            <ChevronDown
              className={`h-5 w-5 text-primary-800 transition-transform ${expanded ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </div>
        </button>

        <AnimatePresence initial={false}>
          {expanded ? (
            <motion.div
              key="panel-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] as const }}
              className="overflow-hidden"
            >
              <div className="border-t border-primary-200/50 px-4 pb-4 pt-3">
                <div className="mb-3 flex justify-end">
                  <Link
                    href="/plans"
                    prefetch
                    className="shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold text-primary-900 no-tap-highlight"
                    style={{
                      background: 'rgba(207,208,214,0.55)',
                      border: '1px solid rgba(52,211,153,0.45)',
                    }}
                  >
                    לכל התוכנית
                  </Link>
                </div>

                <AnimatePresence initial={false}>
                  {focus ? (
                    <FocusBanner
                      focus={focus}
                      busy={busyId === `focus-${focus.id}`}
                      onConfirm={() =>
                        act({ action: 'confirm_focus', focus_id: focus.id }, `focus-${focus.id}`)
                      }
                      onDecline={() =>
                        act({ action: 'decline_focus', focus_id: focus.id }, `focus-${focus.id}`)
                      }
                      onEnd={() =>
                        act({ action: 'end_focus', focus_id: focus.id }, `focus-${focus.id}`)
                      }
                    />
                  ) : null}
                </AnimatePresence>

                {proposed.length > 0 ? (
                  <div className="mb-3 space-y-2">
                    <p className="text-xs font-bold text-accent-900/85 px-0.5">
                      משימות דומות — ממתינות לאישור
                    </p>
                    {proposed.map((a) => (
                      <ProposedAssignmentCard
                        key={a.id}
                        assignment={a}
                        busy={busyId === `prop-${a.id}`}
                        onApprove={() =>
                          act({ action: 'approve', assignment_id: a.id }, `prop-${a.id}`)
                        }
                        onDecline={() =>
                          act({ action: 'decline', assignment_id: a.id }, `prop-${a.id}`)
                        }
                      />
                    ))}
                  </div>
                ) : null}

                <div className="space-y-3">
                  <AnimatePresence initial={false}>
                    {shown.map((a) => (
                      <AssignmentCard
                        key={a.id}
                        assignment={a}
                        busy={busyId === a.id}
                        onDone={() => act({ action: 'done', assignment_id: a.id }, a.id)}
                        onDrop={() => act({ action: 'drop', assignment_id: a.id }, a.id)}
                      />
                    ))}
                  </AnimatePresence>
                </div>

                {hasMore ? (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                    className="mt-3 w-full rounded-xl py-2.5 text-[13px] font-bold text-primary-800 transition active:scale-[0.98]"
                    style={{
                      background: 'rgba(16,185,129,0.12)',
                      border: '1px solid rgba(110,231,183,0.35)',
                    }}
                  >
                    הצג עוד ({visible.length - visibleCount} נוספות)
                  </button>
                ) : null}

                {visible.length === 0 && !focus && completed.length > 0 ? (
                  <p className="py-2 text-center text-[13px] text-primary-800/70">
                    אין כרגע משימות פתוחות — כל הכבוד על מה שסיימת 🙌
                  </p>
                ) : null}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

function CompletedList({
  items,
  compact = false,
}: {
  items: CompletedView[];
  compact?: boolean;
}) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  return (
    <ul className={compact ? 'space-y-1.5' : 'space-y-1.5'}>
      {items.map((c) => {
        const when = formatDay(c.last_done_at) ?? formatDay(c.given_at);
        const expanded = Boolean(expandedIds[c.id]);
        const longTitle = c.title.trim().length > 42;
        return (
          <li
            key={c.id}
            dir="rtl"
            className="flex items-start gap-2.5 rounded-2xl px-3 py-2.5"
            style={{
              background:
                'linear-gradient(135deg, rgba(246,242,233,0.62) 0%, rgba(232,232,237,0.38) 100%)',
              backdropFilter: 'blur(10px) saturate(140%)',
              WebkitBackdropFilter: 'blur(10px) saturate(140%)',
              border: '1px solid rgba(110,231,183,0.32)',
            }}
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" />
            <div className="min-w-0 flex-1 text-start">
              <p
                className={[
                  'text-[13px] font-bold text-primary-900/85 line-through decoration-primary-700/40',
                  expanded ? 'whitespace-normal wrap-break-word' : 'truncate',
                ].join(' ')}
              >
                {c.title}
              </p>
              {longTitle ? (
                <button
                  type="button"
                  className="mt-1 text-xs font-bold text-primary-800 underline-offset-2 hover:underline"
                  onClick={() =>
                    setExpandedIds((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                  }
                  aria-expanded={expanded}
                >
                  {expanded ? 'הצג פחות' : 'הצג במלואו'}
                </button>
              ) : null}
            </div>
            {when ? (
              <span className="shrink-0 pt-0.5 text-xs font-semibold text-primary-800/60">
                {when}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function FocusBanner({
  focus,
  busy,
  onConfirm,
  onDecline,
  onEnd,
}: {
  focus: FocusView;
  busy: boolean;
  onConfirm: () => void;
  onDecline: () => void;
  onEnd: () => void;
}) {
  const until = formatDay(focus.ends_at);
  const isProposed = focus.status === 'proposed';
  const pausesReminders =
    focus.paused_scope === 'reminders' || focus.paused_scope === 'reminders_and_dim';

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.4 }}
      className="relative mb-3 overflow-hidden rounded-[22px]"
      style={{
        background:
          'linear-gradient(135deg, rgba(246,242,233,0.92) 0%, rgba(246,242,233,0.88) 55%, rgba(232,232,237,0.82) 100%)',
        backdropFilter: 'blur(14px) saturate(150%)',
        WebkitBackdropFilter: 'blur(14px) saturate(150%)',
        border: '1px solid rgba(52,211,153,0.42)',
        boxShadow: '0 8px 22px rgba(6,78,59,0.08), inset 0 1px 0 rgba(246,242,233,0.75)',
      }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-s-8 -top-8 h-28 w-28 rounded-full"
        style={{
          background: 'radial-gradient(circle, rgba(207,208,214,0.45) 0%, transparent 70%)',
          filter: 'blur(16px)',
        }}
      />
      <div className="relative px-4 py-4">
        <div className="flex items-start gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
            style={{ background: 'rgba(16,185,129,0.14)', border: '1px solid rgba(52,211,153,0.35)' }}
          >
            <Snowflake className="h-4 w-4 text-primary-800" />
          </div>
          <div className="min-w-0 flex-1">
            <p
              className="text-xs font-black tracking-wide text-primary-800"
              style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
            >
              {isProposed ? 'הצעה שלי: מצב פוקוס' : 'אנחנו במצב פוקוס'}
            </p>
            <p
              className="mt-1 text-[14px] font-bold leading-relaxed text-primary-950"
              style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
            >
              {isProposed
                ? `אני מציע שנוריד רגע את שאר המשימות מהמסך${focus.reason ? ` ונתמקד ב${focus.reason}` : ''}.`
                : `אנחנו במצב פוקוס${until ? ` עד ${until}` : ''}${focus.reason ? ` — ${focus.reason}` : ''}.`}
            </p>
            <ul className="mt-2.5 space-y-1.5 text-[12.5px] leading-relaxed text-primary-900/80">
              {pausesReminders ? (
                <li>· אעצור תזכורות על משימות אחרות — פחות רעש בפעמון</li>
              ) : null}
              <li>· ההתקדמות שלך נשמרת, שום דבר לא נמחק</li>
              <li>· הרגלים יומיים (כמו מים) ממשיכים להיספר אם סימנת</li>
              <li>· כשתרגיש מוכן — תלחץ &quot;חזרתי לשגרה&quot; ואחזיר הכל</li>
            </ul>
          </div>
        </div>

        {isProposed ? (
          <div className="mt-3.5 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-[13.5px] font-black text-on-dark transition-transform active:scale-95 disabled:opacity-60"
              style={{
                background: 'linear-gradient(135deg, #047857, #10b981)',
                boxShadow: '0 4px 12px rgba(16,185,129,0.28)',
              }}
            >
              <Check className="h-4 w-4" strokeWidth={2.6} />
              כן, בוא נתמקד
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDecline}
              className="flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-bold text-primary-800 transition-transform active:scale-95 disabled:opacity-60"
              style={{ background: 'rgba(246,242,233,0.85)', border: '1px solid rgba(52,211,153,0.35)' }}
            >
              לא עכשיו
            </button>
          </div>
        ) : (
          <div className="mt-3.5">
            <button
              type="button"
              disabled={busy}
              onClick={onEnd}
              className="w-full rounded-xl px-3 py-2.5 text-[13px] font-bold text-primary-800 transition-transform active:scale-95 disabled:opacity-60"
              style={{ background: 'rgba(246,242,233,0.85)', border: '1px solid rgba(52,211,153,0.35)' }}
            >
              חזרתי לשגרה
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function ProposedAssignmentCard({
  assignment,
  busy,
  onApprove,
  onDecline,
}: {
  assignment: AssignmentView;
  busy: boolean;
  onApprove: () => void;
  onDecline: () => void;
}) {
  return (
    <div
      dir="rtl"
      className="rounded-[18px] px-3.5 py-3"
      style={{
        background: 'linear-gradient(135deg, rgba(246,242,233,0.9) 0%, rgba(246,242,233,0.55) 100%)',
        border: '1px solid rgba(245,158,11,0.35)',
      }}
    >
      <p className="text-xs font-bold text-accent-900/80 mb-1">דומה למשימה שכבר יש לך</p>
      <p
        className="text-[14px] font-black leading-snug text-accent-950"
        style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
      >
        {assignment.title}
      </p>
      {assignment.reason ? (
        <p className="mt-1 text-[12px] leading-relaxed text-accent-950/75">{assignment.reason}</p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onApprove}
          className="rounded-xl py-2 text-[12px] font-black text-on-dark disabled:opacity-60"
          style={{ background: 'linear-gradient(145deg, #047857, #10b981)' }}
        >
          אשר
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDecline}
          className="rounded-xl py-2 text-[12px] font-black text-accent-950 disabled:opacity-60"
          style={{
            background: 'rgba(246,242,233,0.75)',
            border: '1px solid rgba(245,158,11,0.35)',
          }}
        >
          דחה
        </button>
      </div>
    </div>
  );
}

function AssignmentCard({
  assignment,
  busy,
  onDone,
  onDrop,
}: {
  assignment: AssignmentView;
  busy: boolean;
  onDone: () => void;
  onDrop: () => void;
}) {
  const given = formatDay(assignment.given_at);
  const isRecurring = assignment.schedule !== 'one_time';
  const doneToday =
    Boolean(assignment.last_done_at) &&
    formatDay(assignment.last_done_at) === formatDay(new Date().toISOString());

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] as const }}
      className="relative overflow-hidden rounded-[20px]"
      style={{
        background: 'linear-gradient(135deg, rgba(246,242,233,0.72) 0%, rgba(246,242,233,0.55) 100%)',
        backdropFilter: 'blur(14px) saturate(160%)',
        WebkitBackdropFilter: 'blur(14px) saturate(160%)',
        border: '1px solid rgba(110,231,183,0.4)',
        boxShadow: '0 6px 18px rgba(6,78,59,0.08), inset 0 1px 0 rgba(246,242,233,0.5)',
      }}
    >
      <div className="relative p-4">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <span
            className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
            style={{ background: 'rgba(16,185,129,0.14)', color: '#047857' }}
          >
            {isRecurring ? <Repeat className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
            {SCHEDULE_LABEL[assignment.schedule]}
          </span>
          {given ? (
            <span className="flex items-center gap-1 text-xs text-primary-800/70">
              <Clock className="h-3 w-3" />
              נתתי לך {given}
            </span>
          ) : null}
          {assignment.done_count > 0 ? (
            <span className="ms-auto text-xs font-bold text-primary-600">
              עשית {assignment.done_count}×
            </span>
          ) : null}
        </div>

        <h3
          className="text-[16px] font-black leading-snug"
          style={{ color: '#0f3d2e', fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
        >
          {assignment.title}
        </h3>

        {assignment.reason ? (
          <p className="mt-1.5 text-[13px] leading-relaxed text-primary-900/75">
            <span className="font-bold text-primary-800">למה בחרתי בזה: </span>
            {assignment.reason}
          </p>
        ) : null}
        {assignment.detail ? (
          <p className="mt-1 text-[12.5px] leading-relaxed text-primary-900/60">{assignment.detail}</p>
        ) : null}

        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            disabled={busy || doneToday}
            onClick={onDone}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-[13.5px] font-black text-on-dark transition-transform active:scale-95 disabled:opacity-60"
            style={{
              background: doneToday
                ? 'linear-gradient(135deg, #34d399, #059669)'
                : 'linear-gradient(135deg, #047857, #10b981)',
              boxShadow: '0 4px 12px rgba(16,185,129,0.3)',
            }}
          >
            {doneToday ? <CheckCircle2 className="h-4 w-4" /> : <Check className="h-4 w-4" strokeWidth={2.6} />}
            {doneToday ? 'עשית היום ✨' : isRecurring ? 'סמן שעשית' : 'סיימתי'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onDrop}
            aria-label="כבר לא רלוונטי"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-on-dark transition-transform active:scale-95 disabled:opacity-50"
            style={{
              background: 'linear-gradient(135deg, #dc2626, #ef4444)',
              border: 'none',
              boxShadow: '0 4px 10px rgba(220,38,38,0.28)',
            }}
          >
            <X className="h-4 w-4 text-on-dark" strokeWidth={2.6} />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
