import type { ElementType, ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { Pressable } from '@/components/ui';

type RowProps = {
  icon: ElementType;
  /** scene accent, e.g. 'var(--hs-teal)': colours the icon only, the title carries the meaning */
  accent: string;
  title: string;
  children?: ReactNode;
} & ({ href: string; onClick?: undefined } | { onClick: () => void; href?: undefined });

/** One tappable glass row on home: icon, title, a line of detail, chevron. */
export function HomeRow({ icon: Icon, accent, title, children, href, onClick }: RowProps) {
  const body = (
    <>
      <span className="grid size-11 shrink-0 place-items-center" style={{ color: accent }}><Icon className="size-7" strokeWidth={1.9} aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-base font-extrabold">{title}</span>
        {children ? <span className="mt-0.5 block text-sm leading-snug text-ink-soft">{children}</span> : null}
      </span>
      <ChevronLeft className="size-5 shrink-0 text-ink-faint" aria-hidden />
    </>
  );
  const cls = 'hs-card hs-press flex w-full items-center gap-3 p-4 text-start';
  return href !== undefined ? (
    <Link href={href} prefetch className={cls}>{body}</Link>
  ) : (
    <Pressable onClick={onClick} className={cls}>{body}</Pressable>
  );
}
