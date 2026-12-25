'use client';

import { motion } from 'framer-motion';
import { ChevronLeft } from 'lucide-react';
import { Pressable } from '@/components/ui';
import { AlmogAvatarChip } from '@/lib/module-api/journey/components-journey-AlmogPresence';
import type { AlmogGreeting } from '@/lib/module-api/agent/lib-ai-almog-greeting';
import { dispatchOpenAlmogChat, dispatchOpenAlmogChatWithPrefill } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import { usePersonalGreeting } from '../../lib/time/usePersonalGreeting';

const RING = 2 * Math.PI * 24;

/** Today's progress as a ring; tapping it opens the task list. */
function DayRing({ done, total, onClick }: { done: number; total: number; onClick: () => void }) {
  const part = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <Pressable onClick={onClick} aria-label={`${done} מתוך ${total} משימות בוצעו היום. פתיחת הרשימה`} className="relative size-16 shrink-0 rounded-full">
      <svg viewBox="0 0 56 56" className="size-full -rotate-90" aria-hidden>
        <circle cx="28" cy="28" r="24" fill="none" stroke="var(--color-ink-200)" strokeWidth="4.5" />
        <motion.circle
          cx="28" cy="28" r="24" fill="none" stroke="var(--hs-amber)" strokeWidth="4.5" strokeLinecap="round" strokeDasharray={RING}
          initial={{ strokeDashoffset: RING }} animate={{ strokeDashoffset: RING * (1 - part) }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
          opacity={part > 0 ? 1 : 0}
        />
      </svg>
      <span className="absolute inset-0 grid place-content-center text-center leading-none">
        <span className="text-base font-black tabular-nums" dir="ltr">{done}/{total}</span>
        <span className="mt-0.5 text-xs font-semibold text-ink-soft">היום</span>
      </span>
    </Pressable>
  );
}

/** Top of home: who, what part of the day, how today is going, and one line from Almog. */
export function HomeGreeting({ firstName, line, done, total, onOpenTasks }: {
  firstName: string;
  /** null while today's tasks are loading */
  line: AlmogGreeting | null;
  done: number;
  total: number;
  onOpenTasks: () => void;
}) {
  const greeting = usePersonalGreeting();
  return (
    <header className="px-5 pb-5 pt-5">
      <div className="flex min-h-16 items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[28px] font-black leading-[1.15] tracking-[-0.01em]">
            {greeting.timeGreeting} <span className="text-(--hs-amber)">{firstName}</span>
          </h1>
          {greeting.occasionGreeting ? <p className="mt-1 text-sm font-semibold text-ink-soft">{greeting.occasionGreeting}</p> : null}
        </div>
        {total > 0 ? <DayRing done={done} total={total} onClick={onOpenTasks} /> : null}
      </div>

      <div className="mt-4 flex items-start gap-3">
        <AlmogAvatarChip size={44} />
        <Pressable
          onClick={() => (line?.chatPrefill ? dispatchOpenAlmogChatWithPrefill(line.chatPrefill) : dispatchOpenAlmogChat())}
          className="hs-card min-h-16 min-w-0 flex-1 px-4 py-3 text-start [--hs-r:22px_6px_22px_22px]"
        >
          {line ? (
            <motion.span key={line.text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="block">
              <span className="block text-pretty text-base font-semibold leading-snug">{line.text}</span>
              <span className="mt-1.5 inline-flex items-center gap-0.5 text-sm font-bold text-(--hs-teal)">
                {line.chatLabel} <ChevronLeft className="size-4" aria-hidden />
              </span>
            </motion.span>
          ) : (
            <span className="block space-y-2.5 py-1" aria-busy="true" aria-label="טוען את היום שלך">
              <span className="block h-3 w-4/5 animate-pulse rounded-full bg-ink-200" />
              <span className="block h-3 w-2/5 animate-pulse rounded-full bg-ink-100" />
            </span>
          )}
        </Pressable>
      </div>
    </header>
  );
}
