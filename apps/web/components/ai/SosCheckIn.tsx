'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Button } from '@/components/ui';
import type { SosRecentEvent } from '../../lib/ai/guardian/sos-memory';
import { reportSosOutcome } from '../../lib/client/sos-api';
import { formatHebrewRelative } from '../../lib/time/hebrew-relative';

const MIN_AGE_MS = 15 * 60_000;
const MAX_AGE_MS = 48 * 3_600_000;

/** The latest hard moment that never got an ending: old enough to ask about, recent enough to remember. */
export function openSosMoment(events: SosRecentEvent[], now = Date.now()): SosRecentEvent | null {
  const last = events[0];
  if (!last || last.outcome !== 'unknown') return null;
  const age = now - Date.parse(last.created_at);
  return age >= MIN_AGE_MS && age <= MAX_AGE_MS ? last : null;
}

const ANSWERS = [
  { label: 'הצעד עזר', passed: true, helped: true, thanks: 'מעולה. שמרתי, ואחזור לזה ברגע דומה.' },
  { label: 'עבר מעצמו', passed: true, helped: false, thanks: 'טוב שעבר. בפעם הבאה אציע משהו אחר.' },
  { label: 'עדיין קשה', passed: false, helped: false, thanks: 'תודה שסיפרת. אבדוק איתך שוב בהמשך, ואפשר לדבר עכשיו.' },
];

/** One question on the next visit. The answer teaches the next suggestion and stops needless follow-up messages. */
export function SosCheckIn({ events }: { events: SosRecentEvent[] }) {
  const [moment] = useState(() => openSosMoment(events));
  const [state, setState] = useState<{ thanks?: string; busy?: string; failed?: boolean }>({});
  if (!moment) return null;

  async function answer(a: (typeof ANSWERS)[number]) {
    if (!moment || state.busy) return;
    setState({ busy: a.label });
    try {
      await reportSosOutcome({ eventId: moment.id, interventionId: moment.intervention_id, passed: a.passed, helped: a.helped });
      setState({ thanks: a.thanks });
    } catch {
      setState({ failed: true });
    }
  }

  return (
    <section dir="rtl" aria-label="איך נגמר הרגע הקשה" aria-live="polite" className="hs-card p-5">
      <AnimatePresence mode="wait" initial={false}>
        {state.thanks ? (
          <motion.p key="thanks" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="text-base font-semibold leading-snug">{state.thanks}</motion.p>
        ) : (
          <motion.div key="ask" exit={{ opacity: 0 }}>
            <h2 className="font-display text-lg font-extrabold leading-snug">
              {moment.task_title ? `איך נגמר הרגע עם "${moment.task_title}"?` : 'איך נגמר הרגע הקשה?'}
            </h2>
            <p className="mt-0.5 text-sm text-ink-soft" suppressHydrationWarning>{formatHebrewRelative(moment.created_at)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {ANSWERS.map((a) => (
                <Button key={a.label} variant="secondary" className="flex-1 whitespace-nowrap px-3 text-sm" loading={state.busy === a.label} disabled={Boolean(state.busy)} onClick={() => void answer(a)}>{a.label}</Button>
              ))}
            </div>
            {state.failed ? <p role="alert" className="mt-2 text-sm font-semibold text-(--hs-coral)">זה לא נשמר. אפשר לנסות שוב.</p> : null}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
