import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronLeft, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * One subject: a heading and one sheet, its rows apart by hairlines (never a box inside a box). On its own it is an area of
 * the screen; `nested` puts it inside an OpsArea, one heading level down.
 */
export function OpsGroup({ title, footer, nested, children, className }: { title?: string; footer?: ReactNode; nested?: boolean; children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0', !nested && title && 'ops-area', className)}>
      {title ? nested ? <h3 className="mb-2 px-1">{title}</h3> : <h2 className="ops-area-title mb-3">{title}</h2> : null}
      <div className="overflow-hidden rounded-3xl bg-surface ring-1 ring-hairline/70 shadow-float divide-y divide-hairline/70">
        {children}
      </div>
      {footer ? <p className="mt-2 px-1 text-xs leading-relaxed text-ink-faint">{footer}</p> : null}
    </section>
  );
}

/** One row: a quiet icon tile, title + subtitle, chevron (points left in RTL). */
export function OpsRow({ href, icon: Icon, title, desc, trailing }: { href: string; icon: LucideIcon; title: string; desc?: string; trailing?: ReactNode }) {
  return (
    <Link
      prefetch={false}
      href={href}
      className="group/row flex min-h-15 items-center gap-3 px-4 py-2.5 transition-colors duration-200 hover:bg-forest-950/3 active:bg-forest-950/5 focus-visible:bg-forest-950/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-600"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-700/10 text-primary-800">
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug text-ink">{title}</span>
        {desc ? <span className="block text-[13px] leading-snug text-ink-soft max-sm:line-clamp-2">{desc}</span> : null}
      </span>
      {trailing}
      <ChevronLeft
        className="h-4 w-4 shrink-0 text-ink-500 transition-transform duration-200 ease-(--ease-spring) group-hover/row:-translate-x-0.5 motion-reduce:transition-none"
        aria-hidden
      />
    </Link>
  );
}
