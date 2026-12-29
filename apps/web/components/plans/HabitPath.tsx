'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { BookOpen, Check } from 'lucide-react';
import { Pressable, cn } from '@/components/ui';
import type { DailyStepTarget } from '@/lib/module-api/agent/lib-ai-daily-step-core';
import { completeAlmogTask, completeJourneyTask, completePlanTask } from '@/lib/client/complete-task';
import { fetchUserTaskSnapshot, invalidateUserTaskSnapshotCache } from '@/lib/client/user-task-snapshot';
import { formatPlanDate, type PlanHabit } from '@/lib/plans/plan-document';
import type { StepStop } from '@/lib/plans/habit-path';
import { LadderActions } from './LadderActions';

/** Same record home writes. A lesson task is reported on its next open part of the day, so both screens count alike. */
async function report(target: DailyStepTarget): Promise<boolean> {
  if (target.type === 'almog') return completeAlmogTask(target.assignmentId);
  if (target.type === 'plan') return completePlanTask(target.assignmentId);
  if (target.type !== 'journey') return false;
  invalidateUserTaskSnapshotCache();
  const today = await fetchUserTaskSnapshot().catch(() => null);
  const row = today?.journey_today?.find((t) => t.id === target.taskId && t.stepId === target.stepId);
  if (!today) return false;
  if (row?.done) return true; // already reported elsewhere, the refresh shows it
  return completeJourneyTask(target.stepId, target.taskId, row?.pendingSlots[0]);
}

const BEAD = 'relative z-1 flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold';
const ROW = 'relative flex min-h-11 w-full items-start gap-2 py-2';

function Stop({ bead, title, note, now = false, walked, first = false, last = false }: { bead: ReactNode; title: ReactNode; note: string; now?: boolean; /** the stretch after this stop is behind the member */ walked: boolean; first?: boolean; last?: boolean }) {
  return (
    <li className="relative" aria-current={now ? 'step' : undefined}>
      {!first ? <span aria-hidden className={cn('absolute start-3.5 top-0 -ms-px h-2 w-0.5', walked || now ? 'bg-primary-800' : 'bg-header-from/30')} /> : null}
      {!last ? <span aria-hidden className={cn('absolute bottom-0 start-3.5 top-9 -ms-px w-0.5', walked ? 'bg-primary-800' : 'bg-header-from/30')} /> : null}
      {now ? <span aria-hidden className="absolute -start-4 top-5 h-1 w-6 bg-accent-300" /> : null}
      <div className={ROW}>
        {bead}
        <span className="min-w-0 flex-1 pt-0.5 text-start">
          {title}
          <span className={cn('block text-ink', now ? 'pt-0.5 text-sm font-semibold' : 'text-xs')}>{note}</span>
        </span>
      </div>
    </li>
  );
}

const NOTE: Record<StepStop['state'], string> = { passed: 'עברת', easier: 'ליום קשה', now: 'עכשיו', next: 'הצעד הבא' };
const stopTitle = 'block text-sm font-semibold leading-snug text-ink [overflow-wrap:anywhere]';

/**
 * The member's action plan for their main habit: the step of now, large, beside the whole way.
 * The other habits stay in PlanHabitCard.
 */
export function HabitPath({ habit, stops, tip, target, lesson, canStepDown, canStepUp, highlighted }: {
  habit: PlanHabit;
  stops: StepStop[];
  /** how to do it, in the lesson's words */
  tip: string | null;
  target: DailyStepTarget;
  lesson: { href: string; title: string; done: boolean } | null;
  canStepDown: boolean;
  canStepUp: boolean;
  highlighted?: boolean;
}) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const goal = Math.max(1, habit.targetToday);
  const doneToday = Math.min(habit.doneToday, goal);
  const allDone = doneToday >= goal;
  const streak = habit.streakDays > 1 ? `, ${habit.streakDays}\u00a0ימים ברצף` : '';
  const busy = sending || refreshing;
  const alone = stops.length < 2 && !lesson;
  const headingId = `plan-step-${habit.id}`;

  const done = async () => {
    if (busy) return;
    setSending(true);
    setStatus(null);
    const ok = await report(target);
    setStatus(ok ? { ok, text: 'נרשם' } : { ok, text: 'זה לא נשמר. אפשר לנסות שוב.' });
    setSending(false);
    invalidateUserTaskSnapshotCache();
    startRefresh(() => router.refresh());
  };

  return (
    <article
      id={`task-${habit.id}`}
      data-task-id={habit.id}
      data-highlight={highlighted ? 'true' : undefined}
      aria-labelledby={headingId}
      className="scroll-mt-24 space-y-4 rounded-2xl data-[highlight=true]:ring-4 data-[highlight=true]:ring-primary-300/70"
    >
      <div className={cn('grid gap-4', !alone && 'grid-cols-[minmax(0,1fr)_7rem] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        <div className="flex flex-col items-start gap-6 rounded-2xl bg-header-from p-4 text-on-dark-cream sm:p-6">
          <div className="w-full flex-1">
            <p className="text-sm font-semibold text-accent-300">הצעד שלך עכשיו</p>
            <h3 id={headingId} className="mt-2 text-balance font-display text-xl font-semibold leading-tight sm:text-2xl">{habit.currentStep}</h3>
            {tip ? <p className="mt-3 text-sm leading-relaxed">{tip}</p> : null}
          </div>
          <div className="w-full">
            {goal > 1 && goal <= 6 ? (
              <div aria-hidden className="mb-2 flex gap-1">
                {Array.from({ length: goal }, (_, i) => <span key={i} className={cn('h-2 flex-1 rounded-full', i < doneToday ? 'bg-accent-300' : 'bg-on-dark-cream/25')} />)}
              </div>
            ) : null}
            {allDone ? null : <p className="mb-3 text-sm">{goal > 1 ? `${doneToday} מתוך ${goal} היום` : 'פעם אחת היום'}{streak}</p>}
            {allDone ? (
              <p className="flex items-start gap-2 text-base font-semibold"><Check aria-hidden className="mt-0.5 size-5 shrink-0 text-accent-300" strokeWidth={3} /><span>עשית הכול להיום{streak}</span></p>
            ) : (
              <Pressable
                onClick={() => void done()}
                aria-disabled={busy || undefined}
                aria-describedby={headingId}
                className={cn('flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent-300 px-3 text-base font-semibold text-ink focus-visible:outline-accent-300', busy && 'opacity-60')}
              >
                {busy ? 'רגע, רושמים' : 'עשיתי'}
              </Pressable>
            )}
          </div>
        </div>

        {alone ? null : (
          <ol aria-label={`הצעדים אל: ${habit.habitTitle}`} className="self-center">
            {lesson ? (
              <Stop
                first
                walked={lesson.done}
                bead={<span aria-hidden className={cn(BEAD, lesson.done ? 'bg-primary-800 text-on-dark-cream' : 'border-2 border-header-from bg-surface text-header-from')}><BookOpen className="size-4" /></span>}
                title={<Link href={lesson.href} className="-my-3 flex min-h-11 items-center rounded-lg text-sm font-semibold leading-snug text-header-from underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-header-from">השיעור<span className="sr-only">: {lesson.title}</span></Link>}
                note="למה זה עוזר"
              />
            ) : null}
            {stops.map((s, i) => {
              const now = s.state === 'now';
              return (
                <Stop
                  key={s.level}
                  first={i === 0 && !lesson}
                  last={i === stops.length - 1}
                  now={now}
                  walked={s.state === 'passed'}
                  bead={
                    <span aria-hidden className={cn(BEAD, now ? 'bg-accent-300 text-ink' : s.state === 'passed' ? 'bg-primary-800 text-on-dark-cream' : 'border-2 border-header-from bg-surface text-header-from')}>
                      {s.state === 'passed' ? <Check className="size-4" strokeWidth={3} /> : s.number}
                    </span>
                  }
                  title={now ? <span className="sr-only">{s.title}, </span> : <span className={stopTitle}>{s.title}</span>}
                  note={s.isFullHabit && !now ? 'ההרגל המלא' : NOTE[s.state]}
                />
              );
            })}
          </ol>
        )}
      </div>

      <p role="status" className={cn('text-sm font-semibold', status ? (status.ok ? 'text-primary-800' : 'text-coral-800') : 'sr-only')}>{status?.text ?? ''}</p>

      <LadderActions assignmentId={habit.id} title={habit.currentStep} eased={habit.status === 'eased'} canStepDown={canStepDown} canStepUp={canStepUp} />

      <div className="space-y-2 text-sm leading-relaxed text-ink">
        <p>{habit.progressNote}</p>
        {habit.latestNote && habit.latestNote.direction !== 'start' ? (
          <p className="border-s-2 border-header-from ps-3">
            <span className="block text-xs font-semibold">למה אלמוג שינה, {formatPlanDate(habit.latestNote.at)}</span>
            {habit.latestNote.text}
          </p>
        ) : null}
      </div>
    </article>
  );
}
