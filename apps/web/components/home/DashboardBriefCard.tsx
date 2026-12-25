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

const MOOD_STYLE: Record<
  Mood,
  { from: string; to: string; chip: string; icon: React.ElementType }
> = {
  celebrate: { from: '#047857', to: '#10b981', chip: 'rgba(16,185,129,0.16)', icon: TrendingUp },
  encourage: { from: '#0d9488', to: '#14b8a6', chip: 'rgba(20,184,166,0.16)', icon: Sparkles },
  gentle: { from: '#7c3aed', to: '#a855f7', chip: 'rgba(168,85,247,0.16)', icon: Heart },
  neutral: { from: '#0f766e', to: '#10b981', chip: 'rgba(16,185,129,0.14)', icon: Sparkles },
};

interface DashboardBriefCardProps {
  onOpenTasks: () => void;
  firstName?: string;
}

export function DashboardBriefCard({ onOpenTasks, firstName }: DashboardBriefCardProps) {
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

  const style = MOOD_STYLE[brief.mood] ?? MOOD_STYLE.neutral;
  const MoodIcon = style.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' as const }}
      dir="rtl"
      className="glass-surface-home relative rounded-[22px] p-4"
      style={{ borderRadius: '22px' }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-4 top-px h-px"
        style={{
          background: 'linear-gradient(90deg, transparent, rgba(246,242,233,0.75), transparent)',
        }}
      />

      {firstName && firstName !== 'משתמש' ? (
        <p className="mb-2 text-sm font-semibold text-ink-soft">
          קצר ואישי בשבילך, {firstName}
        </p>
      ) : null}

      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2">
          <div
            className="flex items-center justify-center"
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '11px',
              background: `linear-gradient(145deg, ${style.from}, ${style.to})`,
              boxShadow: `0 4px 12px ${style.chip}`,
            }}
          >
            <MoodIcon className="w-4 h-4 text-on-dark" strokeWidth={2.4} />
          </div>
          <span
            style={{
              fontSize: '15px',
              fontWeight: 800,
              color: '#022c22',
              fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
            }}
          >
            {brief.headline}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          aria-label="רענן תקציר"
          className="-m-3 grid size-11 place-items-center text-ink-faint transition hover:text-primary-700"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden />
        </button>
      </div>

      <p
        style={{
          fontSize: '15px',
          lineHeight: 1.6,
          color: 'var(--color-ink)',
          margin: '0 0 14px',
        }}
      >
        {brief.body}
      </p>

      <button
        type="button"
        onClick={handleCta}
        className="inline-flex min-h-11 items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-on-dark active:scale-[0.98] transition"
        style={{
          background: `linear-gradient(145deg, ${style.from}, ${style.to})`,
          boxShadow: `0 6px 16px ${style.chip}`,
        }}
      >
        {brief.cta_label}
        <ArrowLeft className="w-4 h-4" aria-hidden />
      </button>
    </motion.div>
  );
}
