import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type OpsAreaProps = {
  title: ReactNode;
  /** One line on what happens here. Leave it out when the title says it all. */
  description?: ReactNode;
  /** Tools of this area only (the tools of the whole screen go on the band). */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
};

/**
 * One area of an Ops screen: a line across the sheet, a title, then its cards. This is level 2 (the band is level 1, a
 * title inside a card is level 3). Areas are siblings in a `space-y-8` column; the first one under the band has no line.
 */
export function OpsArea({ title, description, actions, children, className }: OpsAreaProps) {
  return (
    <section className={cn('ops-area min-w-0', className)}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="ops-area-title">{title}</h2>
          {description ? <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-soft">{description}</p> : null}
        </div>
        {actions ? <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
