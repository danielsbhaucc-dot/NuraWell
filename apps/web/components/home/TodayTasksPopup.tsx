'use client';

import { useId, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, MessageCircle, X } from 'lucide-react';
import { Button, Pressable } from '@/components/ui';
import { buildTaskDoneChatPrefill } from '@/lib/module-api/agent/lib-ai-almog-greeting';
import { buildTaskReportHintFromPendingRow, type TaskReportHint } from '@/lib/module-api/agent/lib-ai-task-report-hint';
import type { PendingTaskTodayRow } from '@/lib/module-api/journey/lib-journey-journey-report-parse';
import { buildTaskTimeHint, pickNextTaskForNow, type UserScheduleProfile } from '@/lib/module-api/journey/lib-journey-pick-next-task-for-now';
import { slotLabel } from '@/lib/module-api/journey/lib-journey-task-schedule';
import type { AlmogTodayRow } from '@/lib/module-api/journey/lib-tasks-user-task-ssot';
import { completeAlmogTask, completeJourneyTask } from '../../lib/client/complete-task';
import type { JourneyTaskSlot } from '../../lib/types/journey';
import { AnimatedDialog } from '../shared/AnimatedDialog';

interface TodayTasksPopupProps {
  tasks: PendingTaskTodayRow[];
  /** משימות אלמוג פתוחות, מאותו SSOT כמו בית/תוכנית/מסע */
  almogTasks: AlmogTodayRow[];
  doneCount: number;
  pendingCount: number;
  userSchedule?: UserScheduleProfile;
  onClose: () => void;
  /** full progress report (partial, slots, past days) */
  onReport: () => void;
  onOpenChat: (prefill: string, hint?: TaskReportHint) => void;
  onChanged: () => void;
}

type Row = { key: string; title: string; detail: string | null; emoji?: string; now: boolean; complete: () => Promise<boolean>; chat: () => void };

function timeHint(task: PendingTaskTodayRow, profile: UserScheduleProfile): string | null {
  const slot = task.pendingSlots.find((s) => s !== 'once') ?? task.pendingSlots[0];
  if (!slot) return null;
  return buildTaskTimeHint(slot, slot === 'once' ? 'היום' : slotLabel(slot as JourneyTaskSlot, task.meal_timing), task, profile, new Date());
}

/** Today's list: one tap on the circle marks it done, the bubble talks about it with Almog. */
export function TodayTasksPopup({ tasks, almogTasks, doneCount, pendingCount, userSchedule, onClose, onReport, onOpenChat, onChanged }: TodayTasksPopupProps) {
  const titleId = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [justDone, setJustDone] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<string | null>(null);

  const rows = useMemo<Row[]>(() => {
    const schedule = userSchedule ?? {};
    const next = pickNextTaskForNow(tasks, schedule);
    const chat = (prefill: string, hint?: TaskReportHint) => () => {
      onClose();
      onOpenChat(prefill, hint);
    };
    const journey = tasks
      .filter((t) => !t.done)
      .sort((a, b) => Number(b.id === next?.taskId) - Number(a.id === next?.taskId) || a.stepNumber - b.stepNumber)
      .map((t): Row => {
        const slot = t.pendingSlots.find((s) => s !== 'once');
        return {
          // a task with several slots a day is a new row for each slot
          key: `${t.stepId}:${t.id}:${t.pendingSlots[0] ?? ''}`,
          title: t.title,
          detail: (t.id === next?.taskId ? next.timeHint : timeHint(t, schedule)) || t.stepTitle,
          emoji: t.emoji,
          now: t.id === next?.taskId,
          complete: () => completeJourneyTask(t.stepId, t.id, t.pendingSlots[0]),
          chat: chat(buildTaskDoneChatPrefill(t.title, slot ? slotLabel(slot as JourneyTaskSlot) : null), buildTaskReportHintFromPendingRow(t, 'home_tasks_popup')),
        };
      });
    const almog = almogTasks.map((t): Row => ({
      key: `almog:${t.id}`,
      title: t.title,
      detail: 'מהשיחה עם אלמוג',
      now: false,
      complete: () => completeAlmogTask(t.id, t.groupedIds),
      chat: chat(buildTaskDoneChatPrefill(t.title, null)),
    }));
    return [...journey, ...almog];
  }, [tasks, almogTasks, userSchedule, onClose, onOpenChat]);

  const doneTasks = tasks.filter((t) => t.done);
  const total = pendingCount + doneCount;

  async function mark(row: Row) {
    if (busy) return;
    setBusy(row.key);
    setFailed(null);
    if (await row.complete()) {
      navigator.vibrate?.(12);
      setJustDone((prev) => new Set(prev).add(row.key));
      onChanged();
    } else setFailed(row.key);
    setBusy(null);
  }

  return (
    <AnimatedDialog open onClose={onClose} aria-labelledby={titleId} backdropClassName="absolute inset-0 bg-forest-950/60" panelClassName="nura-glass nura-glass-panel flex max-h-full max-w-md flex-col overflow-hidden rounded-[28px] text-start">
      <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-5">
        <div>
          <h2 id={titleId} className="font-display text-[22px] font-black leading-tight">המשימות להיום</h2>
          <p className="mt-1 text-sm font-semibold text-ink-soft">
            {total === 0 ? 'אין משימות פתוחות' : pendingCount === 0 ? 'הכול בוצע' : `${doneCount} מתוך ${total} בוצעו`}
          </p>
        </div>
        <Pressable onClick={onClose} aria-label="סגירה" className="grid size-11 shrink-0 place-items-center rounded-full bg-ink-100"><X className="size-5" aria-hidden /></Pressable>
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-hairline overflow-y-auto overscroll-contain px-5">
        {rows.map((row) => {
          const isDone = justDone.has(row.key);
          return (
            <motion.li key={row.key} layout="position" className="flex items-center gap-3 py-3">
              <Pressable
                onClick={() => void mark(row)}
                disabled={busy !== null || isDone}
                aria-label={`לסמן שבוצע: ${row.title}`}
                className="grid size-11 shrink-0 place-items-center disabled:opacity-100"
              >
                <span className={`grid size-7 place-items-center rounded-full ring-2 ring-inset transition-colors ${isDone ? 'bg-(--hs-teal) ring-(--hs-teal)' : 'ring-ink-400'} ${busy === row.key ? 'animate-pulse' : ''}`}>
                  {isDone ? <Check className="size-4 text-forest-950" strokeWidth={3} aria-hidden /> : null}
                </span>
              </Pressable>
              <div className="min-w-0 flex-1">
                <p className={`text-base font-bold leading-snug ${isDone ? 'text-ink-soft line-through' : ''}`}>{row.emoji ? `${row.emoji} ` : ''}{row.title}</p>
                {failed === row.key ? (
                  <p role="alert" className="mt-0.5 text-sm font-semibold text-(--hs-coral)">לא נשמר. אפשר לנסות שוב.</p>
                ) : row.detail ? (
                  <p className={`mt-0.5 text-sm ${row.now ? 'font-bold text-(--hs-amber)' : 'text-ink-soft'}`}>{row.now ? 'מתאים לעכשיו' : row.detail}</p>
                ) : null}
              </div>
              <Pressable onClick={row.chat} aria-label={`לדבר עם אלמוג על ${row.title}`} className="grid size-11 shrink-0 place-items-center rounded-full text-(--hs-teal)"><MessageCircle className="size-5" aria-hidden /></Pressable>
            </motion.li>
          );
        })}
        {doneTasks.map((t) => (
          <li key={`done:${t.stepId}:${t.id}`} className="flex items-center gap-3 py-3">
            <span className="grid size-11 shrink-0 place-items-center"><Check className="size-5 text-(--hs-teal)" strokeWidth={3} aria-hidden /></span>
            <p className="min-w-0 flex-1 text-base text-ink-soft"><span className="sr-only">בוצע: </span>{t.title}</p>
          </li>
        ))}
        {rows.length === 0 && doneTasks.length === 0 ? <li className="py-4 text-base text-ink-soft">עוד אין כאן משימות. אפשר לבחור אחת ראשונה יחד עם אלמוג.</li> : null}
      </ul>

      <div className="flex gap-2 p-4">
        {rows.length > 0 ? <Button variant="secondary" className="flex-1" onClick={onReport}>דיווח מפורט</Button> : null}
        <Button variant={rows.length > 0 ? 'secondary' : 'amber'} className="flex-1" onClick={() => { onClose(); onOpenChat('מה כדאי לי לעשות היום?'); }}>לדבר עם אלמוג</Button>
      </div>
    </AnimatedDialog>
  );
}
