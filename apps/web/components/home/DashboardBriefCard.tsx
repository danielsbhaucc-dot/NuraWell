'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { Button, Pressable } from '@/components/ui';
import { normalizeHebrewDashes } from '../../lib/text/hebrew-dashes';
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

  // an optional extra: no skeleton that may resolve to nothing
  if (loading || !brief) return null;

  return (
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' as const }} dir="rtl" aria-label="התקציר של היום" className="hs-card p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold leading-snug">{normalizeHebrewDashes(brief.headline)}</h2>
        <Pressable onClick={() => void load(true)} disabled={refreshing} aria-label="רענון התקציר" className="-me-2 -mt-2 grid size-11 shrink-0 place-items-center text-ink-faint">
          <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden />
        </Pressable>
      </div>
      <p className="mt-1 text-base leading-relaxed text-ink-soft">{normalizeHebrewDashes(brief.body)}</p>
      <Button variant="secondary" className="mt-4" onClick={handleCta}>{brief.cta_label}</Button>
    </motion.section>
  );
}
