'use client';

import { Children, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../ui/Button';

/** מעבר בין עמודים של רשימה. `page` מתחיל מאפס. */
export function Pager({ page, total, onPageChange, label }: { page: number; total: number; onPageChange: (page: number) => void; label: string }) {
  if (total <= 1) return null;
  return (
    <nav aria-label={label} dir="rtl" className="member-well mt-4 flex items-center justify-between gap-2 rounded-2xl p-1">
      <Button type="button" variant="ghost" disabled={page === 0} onClick={() => onPageChange(page - 1)} className="px-3! text-sm!">
        <ChevronRight aria-hidden className="size-4" />
        הקודם
      </Button>
      <span aria-live="polite" className="text-sm font-semibold text-ink-soft">
        עמוד {page + 1} מתוך {total}
      </span>
      <Button type="button" variant="ghost" disabled={page >= total - 1} onClick={() => onPageChange(page + 1)} className="px-3! text-sm!">
        הבא
        <ChevronLeft aria-hidden className="size-4" />
      </Button>
    </nav>
  );
}

/** רשימת כרטיסים מחולקת לעמודים, עם קו עדין בין פריט לפריט. */
export function PagedList({ children, perPage, label }: { children: ReactNode; perPage: number; label: string }) {
  const items = Children.toArray(children);
  const top = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(0);
  const total = Math.ceil(items.length / perPage);
  const page = Math.min(picked, Math.max(0, total - 1));
  const go = (next: number) => {
    setPicked(next);
    // העמוד החדש מתחיל מלמעלה, גם אם הכפתור היה בתחתית
    requestAnimationFrame(() => {
      if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView({ block: 'start' });
    });
  };
  return (
    <div ref={top} className="scroll-mt-20">
      <ul className="member-list">
        {items.slice(page * perPage, (page + 1) * perPage).map((child, i) => (
          <li key={page * perPage + i}>{child}</li>
        ))}
      </ul>
      <Pager page={page} total={total} onPageChange={go} label={label} />
    </div>
  );
}
