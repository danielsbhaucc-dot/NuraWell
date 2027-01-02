import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Tone = 'emerald' | 'violet' | 'sky' | 'amber' | 'rose' | 'slate';

const ICON_TONES: Record<Tone, string> = {
  emerald: 'from-ok-ink to-ok text-on-dark shadow-primary-600/25',
  violet: 'from-iris-800 to-iris-700 text-on-dark shadow-iris-600/25',
  sky: 'from-secondary-800 to-secondary-700 text-on-dark shadow-secondary-600/25',
  amber: 'from-accent-800 to-energy-800 text-on-dark shadow-accent-600/25',
  rose: 'from-coral-800 to-coral-700 text-on-dark shadow-coral-600/25',
  slate: 'from-ink-700 to-ink-900 text-on-dark shadow-ink-900/20',
};

export const opsGlassCardClass =
  'relative overflow-hidden rounded-3xl bg-surface p-4 ring-1 ring-hairline/70 shadow-float sm:p-6';

export const opsInputClass =
  'w-full min-h-11 rounded-xl bg-surface-sunken/70 px-3 py-2.5 text-sm font-medium text-ink ring-1 ring-hairline outline-hidden transition-[background-color,box-shadow] duration-200 placeholder:text-ink-faint focus:bg-surface focus:ring-2 focus:ring-primary-600/45 disabled:opacity-60';

/** כפתור זכוכית שקוף — לפעולות משניות */
export const opsGlassBtnClass =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl ops-btn bg-surface/85 px-3.5 py-2 text-sm font-bold text-ink ring-1 ring-hairline shadow-float transition-[background-color,transform] duration-200 ease-(--ease-spring) hover:bg-surface-elevated active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 disabled:opacity-50';

/** כפתור זכוכית מודגש — לפעולה ראשית */
export const opsGlassBtnPrimaryClass =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-linear-to-br from-primary-800 to-primary-700 px-4 py-2 text-sm font-bold text-on-dark shadow-btn transition-[filter,transform] duration-200 ease-(--ease-spring) hover:brightness-110 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 disabled:opacity-50';

const opsTintBtn =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-bold ring-1 transition-[background-color,transform] duration-200 ease-(--ease-spring) active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50';
/** חיבור, קישור, עדכון */
export const opsGlassBtnInfoClass = `${opsTintBtn} bg-secondary-700/12 text-secondary-900 ring-secondary-700/40 hover:bg-secondary-700/20 focus-visible:outline-secondary-700`;
/** השהיה, הסתרה, ניתוק זמני */
export const opsGlassBtnWarnClass = `${opsTintBtn} bg-accent-300/40 text-accent-900 ring-accent-700/45 hover:bg-accent-300/60 focus-visible:outline-accent-700`;

/** כפתור זכוכית מסוכן */
export const opsGlassBtnDangerClass =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-coral-600/10 px-3.5 py-2 text-sm font-bold text-coral-800 ring-1 ring-coral-600/40 transition-[background-color,transform] duration-200 ease-(--ease-spring) hover:bg-coral-600/18 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral-700 disabled:opacity-50';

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
    <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-hairline pb-4', className)}>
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

/** A quiet line between two parts of one screen. */
export function OpsDivider({ className }: { className?: string }) {
  return <div aria-hidden className={cn('h-px bg-linear-to-l from-hairline via-hairline/70 to-transparent', className)} />;
}
