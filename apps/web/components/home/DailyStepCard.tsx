'use client';

import { useState } from 'react';
import { Check, Footprints, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui';
import type { DailyStepAnswer, DailyStepView } from '@/lib/module-api/agent/lib-ai-daily-step-core';
import { dispatchOpenAlmogChat } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import { answerDailyStep, completeAlmogTask, completeJourneyTask, completePlanTask, easePlanTask } from '../../lib/client/complete-task';

const DAY = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];

function complete(step: DailyStepView, slot?: string): Promise<boolean> {
  const t = step.target;
  if (t.type === 'journey') return completeJourneyTask(t.stepId, t.taskId, slot);
  if (t.type === 'almog') return completeAlmogTask(t.assignmentId);
  if (t.type === 'plan') return completePlanTask(t.assignmentId);
  return Promise.resolve(true);
}

/** Last 7 days of answers: which days a step was done. Shown only once there is something to show. */
function Week({ week, todayIndex }: { week: DailyStepView['week']; todayIndex: number }) {
  const done = week.filter((d) => d === 'done').length;
  if (!week.some(Boolean)) return null;
  return (
    <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-primary-950/10 pt-3">
      <span className="text-sm font-semibold text-ink-soft">{done === 0 ? 'השבוע' : done === 1 ? 'יום אחד השבוע' : `${done} ימים השבוע`}</span>
      <span className="flex gap-1" aria-hidden>
        {week.map((d, i) => (
          <span key={i} className={`grid size-6 place-items-center rounded-full text-xs font-bold ${d === 'done' ? 'bg-primary-700 text-on-dark' : d ? 'text-primary-900 ring-1 ring-inset ring-primary-700' : 'text-ink-faint'}`}>
            {DAY[(todayIndex - 6 + i + 7) % 7]}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * "צעד קטן להיום". The step comes from the live plan (lib/ai/daily-step); the answers here complete or ease the
 * real task and are remembered, so tomorrow's pick and Almog both know.
 */
export function DailyStepCard({ step, weekday, pendingSlot, onChanged }: {
  step: DailyStepView;
  /** 0 = Sunday, Israel time */
  weekday: number;
  pendingSlot?: string;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<DailyStepAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  /** the step just finished; stays on screen until the user asks for the next one */
  const [finished, setFinished] = useState<DailyStepView | null>(null);

  async function answer(kind: DailyStepAnswer) {
    if (busy || step.kind === 'closed') return;
    setBusy(kind);
    setFailed(false);
    const done = kind === 'done' ? await complete(step, pendingSlot) : kind === 'easier' && step.easeAssignmentId ? await easePlanTask(step.easeAssignmentId) : true;
    if (done) {
      const saved = await answerDailyStep({ key: step.key, kind: step.kind, title: step.title.slice(0, 220), answer: kind });
      if (kind === 'done') {
        navigator.vibrate?.(12);
        setFinished(step);
      } else if (!saved && kind === 'later') setFailed(true);
      onChanged();
    } else setFailed(true);
    setBusy(null);
  }

  const title = finished
    ? finished.streakDays >= 1 ? `יום ${finished.streakDays + 1} ברצף!` : finished.target.type !== 'none' ? 'נרשם בתוכנית שלך' : 'נרשם'
    : step.title;
  const Icon = finished ? Check : Footprints;

  return (
    <section dir="rtl" aria-label="צעד קטן להיום" className="glass-surface-home rounded-[22px] p-4">
      <div className="flex items-start gap-3" aria-live="polite">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
          style={{ background: 'linear-gradient(145deg, var(--color-primary-700), var(--color-primary-500))', boxShadow: '0 6px 16px rgba(4,120,87,0.22), inset 0 1px 0 rgba(246,242,233,0.25)' }}
        >
          <Icon className="h-5 w-5 text-on-dark" strokeWidth={2.4} aria-hidden />
        </span>
        <div className="min-w-0 flex-1 text-start">
          <h2 className="text-sm font-bold text-ink-soft">צעד קטן להיום</h2>
          <p className="mt-0.5 font-display text-lg font-extrabold leading-snug text-primary-950">{title}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink">{finished ? finished.title : step.why}</p>
        </div>
      </div>

      {finished ? (
        <Button variant="soft" className="mt-3.5 w-full" onClick={() => setFinished(null)}>{step.kind === 'closed' ? 'לסיכום היום' : 'מה הצעד הבא?'}</Button>
      ) : step.kind === 'start' ? (
        <Button className="mt-3.5 w-full" onClick={dispatchOpenAlmogChat}><MessageCircle className="size-5" aria-hidden /> לדבר עם אלמוג</Button>
      ) : step.kind !== 'closed' ? (
        <div className="mt-3.5 flex gap-2">
          <Button className="flex-[2] whitespace-nowrap px-3" loading={busy === 'done'} disabled={busy !== null} onClick={() => void answer('done')}>
            {busy === 'done' ? null : <Check className="size-5" strokeWidth={2.6} aria-hidden />} עשיתי
          </Button>
          {step.easeAssignmentId ? (
            <Button variant="soft" className="flex-1 whitespace-nowrap px-3" loading={busy === 'easier'} disabled={busy !== null} onClick={() => void answer('easier')}>להקטין</Button>
          ) : null}
          <Button variant="ghost" className="whitespace-nowrap px-2.5" loading={busy === 'later'} disabled={busy !== null} onClick={() => void answer('later')}>לא היום</Button>
        </div>
      ) : null}
      {failed ? <p role="alert" className="mt-3 text-sm font-semibold text-coral-800">זה לא נשמר. אפשר לנסות שוב.</p> : null}
      <Week week={finished && step.week[6] !== 'done' ? [...step.week.slice(0, 6), 'done'] : step.week} todayIndex={weekday} />
    </section>
  );
}
