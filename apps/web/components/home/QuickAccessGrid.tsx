'use client';

import Link from 'next/link';
import type { ElementType } from 'react';
import { BookOpen, ClipboardCheck, FileText, ListChecks, Route, Settings, TrendingUp, UserRound } from 'lucide-react';
import { Pressable } from '@/components/ui';

type Tile = { icon: ElementType; label: string; accent: string } & (
  | { kind: 'link'; href: string }
  | { kind: 'action'; onClick: () => void; ariaLabel: string }
);

/** Shortcuts. onOpenTasks opens today's task list (not a dead link). */
export function QuickAccessGrid({ simplifiedDashboard = false, onOpenTasks }: { simplifiedDashboard?: boolean; onOpenTasks: () => void }) {
  const tiles: Tile[] = [
    { kind: 'link', href: '/journey', icon: Route, label: 'המסע', accent: 'var(--hs-teal)' },
    { kind: 'link', href: '/plans', icon: ListChecks, label: 'התוכנית', accent: 'var(--hs-teal)' },
    { kind: 'action', icon: ClipboardCheck, label: 'משימות', accent: 'var(--hs-amber)', onClick: onOpenTasks, ariaLabel: 'פתח את רשימת המשימות להיום' },
    { kind: 'link', href: '/progress', icon: TrendingUp, label: 'התקדמות', accent: 'var(--hs-iris)' },
    ...(simplifiedDashboard
      ? []
      : ([
          { kind: 'link', href: '/guides', icon: BookOpen, label: 'מדריכים', accent: 'var(--hs-amber)' },
          { kind: 'link', href: '/summaries', icon: FileText, label: 'סיכומים', accent: 'var(--hs-sky)' },
          { kind: 'link', href: '/profile', icon: UserRound, label: 'פרופיל', accent: 'var(--hs-coral)' },
          { kind: 'link', href: '/settings/almog', icon: Settings, label: 'אלמוג', accent: 'var(--hs-sky)' },
        ] satisfies Tile[])),
  ];
  const cls = 'hs-press flex min-h-20 w-full flex-col items-center justify-center gap-1.5 rounded-2xl';
  // one glass tray, icons inside it with no boxes of their own
  return (
    <nav aria-label="קיצורי דרך" className="hs-card grid grid-cols-4 p-2">
      {tiles.map((t) => {
        const face = (
          <>
            <t.icon className="size-6" strokeWidth={1.9} style={{ color: t.accent }} aria-hidden />
            <span className="text-sm font-bold">{t.label}</span>
          </>
        );
        return t.kind === 'action' ? (
          <Pressable key={t.label} onClick={t.onClick} aria-label={t.ariaLabel} className={cls}>{face}</Pressable>
        ) : (
          <Link key={t.label} href={t.href} prefetch className={cls}>{face}</Link>
        );
      })}
    </nav>
  );
}
