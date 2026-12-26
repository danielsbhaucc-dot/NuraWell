'use client';

import { MessageCircle } from 'lucide-react';
import { AlmogAvatarChipWithNameTag } from '@/lib/module-api/journey/components-journey-AlmogPresence';
import { dispatchOpenAlmogChatWithGuideContext, dispatchOpenAlmogChatWithPrefill } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import type { GuideContextHint } from '../../lib/ai/guide-context-hint';

type AlmogScreenCoachProps = {
  title: string;
  body: string;
  prompt: string;
  cta?: string;
  tone?: 'emerald' | 'amber' | 'violet' | 'teal';
  guideContext?: GuideContextHint;
};

const toneMap = {
  emerald: {
    bg: 'linear-gradient(145deg, #047857, #10b981)',
    soft: 'rgba(16,185,129,0.10)',
    border: 'rgba(16,185,129,0.28)',
    text: '#065f46',
    title: 'var(--color-ink)',
    body: 'var(--color-ink-soft)',
  },
  amber: {
    bg: 'linear-gradient(145deg, #b45309, #f59e0b)',
    soft: 'rgba(245,158,11,0.12)',
    border: 'rgba(245,158,11,0.28)',
    text: '#78350f',
    title: '#451a03',
    body: 'var(--color-ink-soft)',
  },
  violet: {
    bg: 'linear-gradient(145deg, #6d28d9, #a855f7)',
    soft: 'rgba(168,85,247,0.12)',
    border: 'rgba(168,85,247,0.28)',
    text: '#6d28d9',
    title: '#3b0764',
    body: '#4c1d95',
  },
  teal: {
    bg: 'linear-gradient(145deg, #0f766e, #14b8a6)',
    soft: 'rgba(20,184,166,0.12)',
    border: 'rgba(20,184,166,0.30)',
    text: '#115e59',
    title: '#134e4a',
    body: 'var(--color-ink-soft)',
  },
} as const;

const hebrewFont = "var(--font-rubik),var(--font-heebo),sans-serif";

export function AlmogScreenCoach({
  title,
  body,
  prompt,
  cta = 'דבר איתי',
  tone = 'emerald',
  guideContext,
}: AlmogScreenCoachProps) {
  const palette = toneMap[tone];

  const openChat = () => {
    if (guideContext) {
      dispatchOpenAlmogChatWithGuideContext(prompt, guideContext);
    } else {
      dispatchOpenAlmogChatWithPrefill(prompt);
    }
  };

  return (
    <section
      dir="rtl"
      className="glass-surface relative overflow-hidden rounded-[22px] p-4"
    >
      <div className="flex items-start gap-3">
        <AlmogAvatarChipWithNameTag size={48} />
        <div className="min-w-0 flex-1 text-start">
          <h3
            className="text-base font-black leading-snug"
            style={{ fontFamily: hebrewFont, color: palette.title, letterSpacing: '-0.01em' }}
          >
            {title}
          </h3>
          <p
            className="mt-1.5 text-sm leading-[1.65]"
            style={{ color: palette.body }}
          >
            {body}
          </p>
          <button
            type="button"
            onClick={openChat}
            className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition active:scale-[0.98]"
            style={{ background: palette.soft, border: `1px solid ${palette.border}`, color: palette.text }}
          >
            <MessageCircle className="h-4 w-4" />
            {cta}
          </button>
        </div>
      </div>
    </section>
  );
}
