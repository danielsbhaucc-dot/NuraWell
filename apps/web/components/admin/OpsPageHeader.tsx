import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type OpsPageHeaderProps = {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  /** Tools of the whole screen. On the band they turn to clear glass; a primary one turns gold. */
  actions?: ReactNode;
  /** More of the band itself, e.g. the numbers on the home screen. */
  children?: ReactNode;
  className?: string;
};

/**
 * The band on top of an Ops screen: title, one line about it, its tools. It continues the top bar (see .ops-band in
 * globals.css) and spans the whole sheet, so it must be the first thing on the screen and not inside a narrower wrapper.
 */
export function OpsPageHeader({ icon: Icon, title, description, actions, children, className }: OpsPageHeaderProps) {
  return (
    <header className={cn('ops-band', className)}>
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-on-dark/10 text-on-dark ring-1 ring-on-dark/20">
            <Icon className="size-6" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="text-balance font-display text-2xl font-extrabold leading-tight text-on-dark sm:text-3xl">{title}</h1>
            {description ? <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-on-dark-soft">{description}</p> : null}
          </div>
        </div>
        {actions ? <div className="ops-band-tools flex min-w-0 flex-wrap items-center gap-2 md:shrink-0 md:justify-end">{actions}</div> : null}
      </div>
      {children}
    </header>
  );
}
