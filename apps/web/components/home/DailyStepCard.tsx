'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, MessageCircle } from 'lucide-react';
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
    <div className="mt-4 flex items-center justify-between gap-3 border-t border-hairline pt-3">
      <span className="text-sm font-semibold text-ink-soft">{done === 0 ? 'השבוע' : done === 1 ? 'יום אחד השבוע' : `${done} ימים השבוע`}</span>
      <span className="flex gap-1" aria-hidden>
        {week.map((d, i) => (
          <span key={i} className={`grid size-6 place-items-center rounded-full text-xs font-bold ${d === 'done' ? 'bg-(--hs-teal) text-forest-950' : d ? 'text-ink ring-1 ring-inset ring-(--hs-teal)' : 'text-ink-faint'}`}>
            {DAY[(todayIndex - 6 + i + 7) % 7]}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * "הצעד הקטן להיום". The step comes from the live plan (lib/ai/daily-step); the answers here complete or ease the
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

  const shown = finished ?? step;

  return (
    <section dir="rtl" aria-label="הצעד הקטן להיום" className="hs-card relative overflow-hidden p-5">
      <span aria-hidden className="absolute inset-y-5 start-0 w-1 rounded-e-full bg-(--hs-amber)" />
      <h2 className="text-sm font-bold text-(--hs-amber)">הצעד הקטן להיום</h2>
      <div aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          {finished ? (
            <motion.div key="done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 24 }} className="mt-3 flex items-start gap-3">
              <span className="relative grid size-12 shrink-0 place-items-center rounded-full bg-(--hs-teal) text-forest-950">
                <motion.span aria-hidden className="absolute inset-0 rounded-full ring-2 ring-(--hs-teal) motion-reduce:hidden" initial={{ scale: 1, opacity: 0.9 }} animate={{ scale: 1.9, opacity: 0 }} transition={{ duration: 0.8, ease: 'easeOut' }} />
                <Check className="size-6" strokeWidth={3} aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="font-display text-xl font-extrabold leading-snug">
                  {shown.streakDays >= 1 ? `יום ${shown.streakDays + 1} ברצף` : shown.target.type !== 'none' ? 'נרשם בתוכנית שלך' : 'נרשם'}
                </p>
                <p className="mt-1 text-base leading-snug text-ink-soft">{shown.title}</p>
              </div>
            </motion.div>
          ) : (
            <motion.div key={`${step.key}:${step.title}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.28 }}>
              <p className="mt-1.5 font-display text-[22px] font-extrabold leading-snug">{step.title}</p>
              <p className="mt-1.5 text-base leading-snug text-ink-soft">{step.why}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {finished ? (
        <Button variant="secondary" className="mt-4 w-full" onClick={() => setFinished(null)}>{step.kind === 'closed' ? 'לסיכום היום' : 'מה הצעד הבא?'}</Button>
      ) : step.kind === 'start' ? (
        <Button variant="amber" className="mt-4 w-full" onClick={dispatchOpenAlmogChat}><MessageCircle className="size-5" aria-hidden /> לדבר עם אלמוג</Button>
      ) : step.kind !== 'closed' ? (
        <div className="mt-4 flex gap-2">
          <Button variant="amber" className="min-w-28 flex-[2] whitespace-nowrap px-3" loading={busy === 'done'} disabled={busy !== null} onClick={() => void answer('done')}>
            {busy === 'done' ? null : <Check className="size-5" strokeWidth={2.6} aria-hidden />} עשיתי
          </Button>
          {step.easeAssignmentId ? (
            <Button variant="secondary" className="flex-1 whitespace-nowrap px-3" loading={busy === 'easier'} disabled={busy !== null} onClick={() => void answer('easier')}>
              להקטין
            </Button>
          ) : null}
          <Button variant="ghost" className="whitespace-nowrap px-2.5" loading={busy === 'later'} disabled={busy !== null} onClick={() => void answer('later')}>לא היום</Button>
        </div>
      ) : null}
      {failed ? <p role="alert" className="mt-3 text-sm font-semibold text-(--hs-coral)">זה לא נשמר. אפשר לנסות שוב.</p> : null}
      <Week week={finished && step.week[6] !== 'done' ? [...step.week.slice(0, 6), 'done'] : step.week} todayIndex={weekday} />
    </section>
  );
}
