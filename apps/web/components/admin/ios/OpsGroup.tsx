import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronLeft, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/** iPhone-Settings-style grouped section: small gray caption, white rounded card, hairline dividers between rows. */
export function OpsGroup({ title, footer, children, className }: { title?: string; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0', className)}>
      {title ? <h2 className="mb-2 px-1 font-display text-base font-bold text-ink">{title}</h2> : null}
      <div className="overflow-hidden rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float backdrop-blur-md divide-y divide-hairline/70">
        {children}
      </div>
      {footer ? <p className="mt-2 px-1 text-xs leading-relaxed text-ink-faint">{footer}</p> : null}
    </section>
  );
}

export type OpsTone = 'emerald' | 'violet' | 'sky' | 'amber' | 'rose' | 'cyan' | 'slate';
const ICON_BG: Record<OpsTone, string> = {
  emerald: 'bg-primary-700',
  violet: 'bg-iris-600',
  sky: 'bg-secondary-700',
  amber: 'bg-accent-700',
  rose: 'bg-coral-600',
  cyan: 'bg-secondary-600',
  slate: 'bg-ink-600',
};

/** One row: colored rounded-square icon, title + subtitle, chevron (points left in RTL). */
export function OpsRow({ href, icon: Icon, tone = 'emerald', title, desc, trailing }: { href: string; icon: LucideIcon; tone?: OpsTone; title: string; desc?: string; trailing?: ReactNode }) {
  return (
    <Link
      prefetch={false}
      href={href}
      className="group/row flex min-h-15 items-center gap-3 px-4 py-2.5 transition-colors duration-200 hover:bg-forest-950/3 active:bg-forest-950/5 focus-visible:bg-forest-950/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-600"
    >
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl text-on-dark shadow-[inset_0_1px_0_rgba(246,242,233,0.25)]', ICON_BG[tone])}>
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{title}</span>
        {desc ? <span className="block truncate text-[13px] text-ink-faint">{desc}</span> : null}
      </span>
      {trailing}
      <ChevronLeft
        className="h-4 w-4 shrink-0 text-ink-500 transition-transform duration-200 ease-(--ease-spring) group-hover/row:-translate-x-0.5 motion-reduce:transition-none"
        aria-hidden
      />
    </Link>
  );
}
