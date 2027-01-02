'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { SectionTitle } from '@/components/shared/SectionTitle';
import { ArrowLeft, Footprints, MessageCircle } from 'lucide-react';
import { Button, buttonClass } from '@/components/ui';
import { AlmogAvatarChip } from './AlmogPresence';
import {
  dispatchOpenAlmogChatWithPrefill,
} from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';

export type NextStepCardData = AdaptiveNextStep;
type AdaptiveNextStep = {
  step_id: string | null;
  step_number: number | null;
  step_title: string | null;
  headline: string;
  why: string;
  nudge: string;
  commitment_suggestion: string | null;
  pace: 'start' | 'continue' | 'return' | 'complete';
};

/**
 * Renders instantly from server-computed `initial` (deterministic); the AI-personalised text
 * (cached per user per day on the server) replaces it when it arrives — no skeleton wait.
 */
export function JourneyNextStepCard({ initial = null }: { initial?: AdaptiveNextStep | null }) {
  const [rec, setRec] = useState<AdaptiveNextStep | null>(initial);
  const [loading, setLoading] = useState(!initial);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/v1/ai/journey-next-step', { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as { recommendation?: AdaptiveNextStep };
        if (alive && json.recommendation) setRec(json.recommendation);
      } catch {
        /* silent */
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return (
      <>
      <SectionTitle title="ממשיכים מכאן" subtitle="הצעד שהכי מתאים עכשיו" />
      <div
        dir="rtl"
        aria-busy="true"
        className="glass-surface mb-6 overflow-hidden rounded-[22px]"
      >
        <div className="h-20 bg-linear-to-l from-header-from to-secondary-700" />
        <div className="animate-pulse space-y-2 p-5 motion-reduce:animate-none">
          <div className="h-4 w-full rounded-full bg-secondary-800/15" />
          <div className="h-4 w-4/5 rounded-full bg-secondary-800/15" />
          <div className="mt-4 h-12 rounded-2xl bg-secondary-800/15" />
        </div>
      </div>
      </>
    );
  }

  if (!rec) return null;

  // The generic text already repeats the step's name; only a personal line from Almog adds something under the title.
  const title = rec.step_title ?? rec.headline;
  const personal = rec.step_title && !rec.headline.includes(rec.step_title) ? rec.headline : null;

  return (
    <>
    <SectionTitle title="ממשיכים מכאן" subtitle="הצעד שהכי מתאים עכשיו" />
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      dir="rtl"
      aria-labelledby="next-step-title"
      className="glass-surface mb-6 overflow-hidden rounded-[22px]"
    >
      <header className="flex items-center gap-3 bg-linear-to-l from-header-from to-secondary-700 px-5 py-4 text-on-dark">
        <AlmogAvatarChip size={44} />
        <div className="min-w-0 flex-1 text-start">
          <p className="text-sm font-medium text-on-dark-soft">
            {rec.step_id && rec.step_number ? `אלמוג ממליץ, צעד ${rec.step_number}` : 'אלמוג ממליץ'}
          </p>
          <h3 id="next-step-title" className="text-balance font-display text-xl font-extrabold leading-snug">
            {title}
          </h3>
        </div>
      </header>

      <div className="p-5">
        {personal ? <p className="mb-1 text-balance text-base font-bold leading-snug text-ink">{personal}</p> : null}
        <p className="text-pretty text-base leading-relaxed text-ink-soft">{rec.why}</p>

        {rec.commitment_suggestion ? (
          <p className="member-well mt-4 flex items-start gap-2.5 rounded-xl p-3 text-sm leading-relaxed text-ink">
            <Footprints className="mt-0.5 size-4 shrink-0 text-primary-800" aria-hidden />
            {rec.commitment_suggestion}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          {rec.step_id ? (
            <Link href={`/journey/${rec.step_id}`} className={buttonClass('primary', 'md', 'min-h-12 flex-1 whitespace-nowrap')}>
              {rec.pace === 'return' ? 'חוזרים לצעד' : rec.pace === 'start' ? 'מתחילים' : 'קדימה לצעד'}
              <ArrowLeft className="size-4" aria-hidden />
            </Link>
          ) : null}
          <Button
            variant="ghost"
            onClick={() =>
              dispatchOpenAlmogChatWithPrefill(
                rec.step_title
                  ? `אלמוג, רציתי לדבר על "${rec.step_title}". על מה הכי כדאי לי לשים דגש?`
                  : 'אלמוג, מה הצעד הבא שהכי מתאים לי עכשיו?'
              )
            }
            className="min-h-12 whitespace-nowrap"
          >
            <MessageCircle className="size-4" aria-hidden />
            יש לי שאלה
          </Button>
        </div>
      </div>
    </motion.article>
    </>
  );
}
