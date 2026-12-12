import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Tone = 'emerald' | 'violet' | 'sky' | 'amber' | 'rose' | 'slate';

const ICON_TONES: Record<Tone, string> = {
  emerald: 'from-primary-700 to-secondary-700 text-on-dark shadow-primary-600/25',
  violet: 'from-iris-800 to-iris-700 text-on-dark shadow-iris-600/25',
  sky: 'from-secondary-800 to-secondary-700 text-on-dark shadow-secondary-600/25',
  amber: 'from-accent-800 to-energy-800 text-on-dark shadow-accent-600/25',
  rose: 'from-coral-800 to-coral-700 text-on-dark shadow-coral-600/25',
  slate: 'from-ink-700 to-ink-900 text-gc shadow-ink-900/20',
};

export const opsGlassCardClass =
  'relative overflow-hidden rounded-3xl bg-surface/85 p-4 ring-1 ring-hairline/70 shadow-float backdrop-blur-md sm:p-6';

export const opsInputClass =
  'w-full min-h-11 rounded-xl bg-surface-sunken/70 px-3 py-2.5 text-sm font-medium text-ink ring-1 ring-hairline outline-hidden transition-[background-color,box-shadow] duration-200 placeholder:text-ink-faint focus:bg-surface focus:ring-2 focus:ring-primary-600/45 disabled:opacity-60';

/** כפתור זכוכית שקוף — לפעולות משניות */
export const opsGlassBtnClass =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-surface/85 px-3.5 py-2 text-[13px] font-bold text-ink ring-1 ring-hairline shadow-float backdrop-blur-md transition-[background-color,transform] duration-200 ease-(--ease-spring) hover:bg-surface-elevated active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 disabled:opacity-50';

/** כפתור זכוכית מודגש — לפעולה ראשית */
export const opsGlassBtnPrimaryClass =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-linear-to-br from-primary-800 to-primary-700 px-4 py-2 text-[13px] font-bold text-on-dark shadow-btn transition-[filter,transform] duration-200 ease-(--ease-spring) hover:brightness-110 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 disabled:opacity-50';

/** כפתור זכוכית מסוכן */
export const opsGlassBtnDangerClass =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-surface/85 px-3.5 py-2 text-[13px] font-bold text-coral-800 ring-1 ring-coral-500/35 shadow-float backdrop-blur-md transition-[background-color,transform] duration-200 ease-(--ease-spring) hover:bg-coral-500/10 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral-700 disabled:opacity-50';

export function OpsPanelHeader({
  icon: Icon,
  title,
  description,
  tone = 'emerald',
  actions,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  tone?: Tone;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between', className)}>
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br shadow-md',
            ICON_TONES[tone],
          )}
        >
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-black leading-tight text-ink">{title}</h2>
          {description ? <p className="mt-1 text-sm leading-relaxed text-ink-soft">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** Ops section divider: a single-hue teal hairline that fades out, anchored by a small gold jewel dot. */
export function OpsDivider({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('relative flex h-3 items-center px-4 sm:px-5', className)}>
      <span className="size-1.5 shrink-0 rotate-45 rounded-[2px] bg-accent-500/80 shadow-[0_0_0_3px_rgba(245,158,11,0.12)]" />
      <span className="ms-2 h-px flex-1 bg-gradient-to-r from-secondary-700/45 via-secondary-700/20 to-transparent rtl:bg-gradient-to-l" />
    </div>
  );
}
