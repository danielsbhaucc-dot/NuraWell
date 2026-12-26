'use client';

import { Children, useCallback, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../ui/cn';
import { Button } from '../ui/Button';

/** שורת כרטיסים להחלקה לצד. הכרטיס הבא מציץ, ויש גם כפתורים למי שלא מחליק. כרטיס יחיד מוצג ברוחב מלא. */
export function Carousel({ label, children }: { label: string; children: ReactNode }) {
  const items = Children.toArray(children);
  const list = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const single = items.length < 2;

  const onScroll = useCallback(() => {
    const el = list.current;
    if (!el) return;
    // בסוף הגלילה הכרטיס האחרון פעיל, גם אם הוא לא מגיע עד הקצה
    if (Math.abs(el.scrollLeft) + el.clientWidth >= el.scrollWidth - 4) return setIndex(el.children.length - 1);
    const edge = el.getBoundingClientRect().right;
    const gaps = Array.from(el.children, (c) => Math.abs(edge - c.getBoundingClientRect().right));
    setIndex(gaps.indexOf(Math.min(...gaps)));
  }, []);

  const go = (to: number) => list.current?.children[to]?.scrollIntoView({ block: 'nearest', inline: 'start' });

  if (single) return <>{items}</>;
  return (
    <div role="group" aria-label={label} dir="rtl">
      <ul
        ref={list}
        onScroll={onScroll}
        className="relative -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pb-6 pt-1 scrollbar-hide motion-safe:scroll-smooth"
      >
        {items.map((child, i) => (
          <li key={i} className="w-[86%] shrink-0 snap-start">
            {child}
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="soft" aria-label="לכרטיס הקודם" disabled={index === 0} onClick={() => go(index - 1)} className="size-11 px-0!">
          <ChevronRight aria-hidden className="size-5" />
        </Button>
        <div className="flex items-center gap-1.5">
          <span className="sr-only" aria-live="polite">{`כרטיס ${index + 1} מתוך ${items.length}`}</span>
          {items.length > 8 ? (
            <span aria-hidden className="text-sm font-bold text-primary-900">{`${index + 1} מתוך ${items.length}`}</span>
          ) : (
            items.map((_, i) => (
              <span aria-hidden key={i} className={cn('h-2 rounded-full transition-[width] motion-reduce:transition-none', i === index ? 'w-6 bg-brand-700' : 'w-2 bg-primary-900/25')} />
            ))
          )}
        </div>
        <Button type="button" variant="soft" aria-label="לכרטיס הבא" disabled={index === items.length - 1} onClick={() => go(index + 1)} className="size-11 px-0!">
          <ChevronLeft aria-hidden className="size-5" />
        </Button>
      </div>
    </div>
  );
}
