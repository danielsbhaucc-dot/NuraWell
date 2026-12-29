'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowLeft, Heart, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';
import {
  dispatchOpenAlmogChat,
  dispatchOpenAlmogChatWithPrefill,
} from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import { fetchDashboardBrief } from '../../lib/client/dashboard-brief';
import { runWhenIdle } from '../../lib/client/run-when-idle';
import { Button, Pressable } from '@/components/ui';

type CtaAction = 'open_chat' | 'open_journey' | 'open_tasks' | 'open_progress' | 'open_courses';
type Mood = 'celebrate' | 'encourage' | 'gentle' | 'neutral';

type DashboardBrief = {
  headline: string;
  body: string;
  cta_label: string;
  cta_action: CtaAction;
  cta_prompt: string | null;
  mood: Mood;
};

/** The mood changes only the small icon; colour and button stay the same every day. */
const MOOD_ICON: Record<Mood, React.ElementType> = {
  celebrate: TrendingUp,
  encourage: Sparkles,
  gentle: Heart,
  neutral: Sparkles,
};

interface DashboardBriefCardProps {
  onOpenTasks: () => void;
}

export function DashboardBriefCard({ onOpenTasks }: DashboardBriefCardProps) {
  const router = useRouter();
  const [brief, setBrief] = useState<DashboardBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const next = await fetchDashboardBrief({ refresh });
      if (next?.headline && next?.body && next.cta_label && next.cta_action && next.mood) {
        setBrief(next as DashboardBrief);
      } else {
        setBrief(null);
      }
    } catch {
      setBrief(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // אותו brief — אחרי idle קצר כדי לא להתחרות עם snapshot/TTI ב-mount.
    return runWhenIdle(() => {
      void load(false);
    }, 1800);
  }, [load]);

  const handleCta = useCallback(() => {
    if (!brief) return;
    switch (brief.cta_action) {
      case 'open_chat':
        if (brief.cta_prompt) dispatchOpenAlmogChatWithPrefill(brief.cta_prompt);
        else dispatchOpenAlmogChat();
        break;
      case 'open_tasks':
        onOpenTasks();
        break;
      case 'open_journey':
        router.push('/journey');
        break;
      case 'open_progress':
        router.push('/progress');
        break;
      case 'open_courses':
        router.push('/guides');
        break;
    }
  }, [brief, onOpenTasks, router]);

  if (loading) {
    return (
      <div
        dir="rtl"
        className="glass-surface-home rounded-[22px] p-4"
      >
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-full bg-primary-200/60 animate-pulse" />
          <div className="h-3 w-28 rounded-full bg-primary-200/60 animate-pulse" />
        </div>
        <div className="h-3 w-full rounded-full bg-primary-100/70 animate-pulse mb-2" />
        <div className="h-3 w-4/5 rounded-full bg-primary-100/70 animate-pulse mb-4" />
        <div className="h-9 w-40 rounded-xl bg-primary-200/60 animate-pulse" />
      </div>
    );
  }

  if (!brief) return null;

  const MoodIcon = MOOD_ICON[brief.mood] ?? MOOD_ICON.neutral;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' as const }}
      dir="rtl"
      aria-labelledby="daily-brief-title"
      className="glass-surface-home rounded-[22px] p-5"
    >
      <div className="flex items-start gap-2.5">
        <MoodIcon className="mt-1 size-5 shrink-0 text-primary-700" strokeWidth={2.2} aria-hidden />
        <h3 id="daily-brief-title" className="min-w-0 flex-1 text-balance font-display text-lg font-extrabold leading-snug text-ink">
          {brief.headline}
        </h3>
        <Pressable
          onClick={() => void load(true)}
          disabled={refreshing}
          aria-label="רענון ההודעה"
          className="-m-2.5 grid place-items-center rounded-full text-ink-faint hover:text-primary-700"
        >
          <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden />
        </Pressable>
      </div>

      <p className="mt-2 text-pretty text-base leading-relaxed text-ink-soft">{brief.body}</p>

      <Button onClick={handleCta} className="mt-4">
        {brief.cta_label}
        <ArrowLeft className="size-4" aria-hidden />
      </Button>
    </motion.section>
  );
}
