'use client';

import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** אירוע שמבקש מרשימה מקופלת להיפתח, למשל כשמגיעים לכרטיס מקישור. */
export const REVEAL_EVENT = 'member-reveal';

/**
 * רשימת כרטיסים עם קו עדין בין פריט לפריט. כשיש הרבה פריטים מוצגים הראשונים,
 * והשאר נפתחים בלחיצה. קישור ישיר לכרטיס מקופל פותח את הרשימה.
 */
export function RevealList({ children, limit, noun }: { children: ReactNode; limit: number; noun: string }) {
  const items = Children.toArray(children);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLUListElement>(null);
  // פריט בודד לא מצדיק כפתור
  const folds = items.length > limit + 1;
  const rest = items.length - limit;

  useEffect(() => {
    const list = ref.current;
    if (!list || !folds) return;
    const reveal = () => setOpen(true);
    const onHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      if (!target || !list.contains(target)) return;
      setOpen(true);
      requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }));
    };
    list.addEventListener(REVEAL_EVENT, reveal);
    window.addEventListener('hashchange', onHash);
    return () => {
      list.removeEventListener(REVEAL_EVENT, reveal);
      window.removeEventListener('hashchange', onHash);
    };
  }, [folds]);

  return (
    <>
      <ul ref={ref} className="member-list">
        {items.map((child, i) => (
          <li key={i} hidden={folds && !open && i >= limit}>
            {child}
          </li>
        ))}
      </ul>
      {folds ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="member-well mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-primary-900"
        >
          {open ? 'להציג פחות' : `עוד ${rest} ${noun}`}
          <ChevronDown aria-hidden className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      ) : null}
    </>
  );
}
