import type { ReactNode } from 'react';

/** כרטיס מקופל לתוכן משני: כותרת ושורת מצב גלויות, השאר נפתח בלחיצה (details רגיל, בלי JS). */
export function FoldCard({ id, icon, title, meta, children, open = false }: { id?: string; icon: ReactNode; title: string; meta?: string; children: ReactNode; open?: boolean }) {
  return (
    <details id={id} open={open} className="group rounded-[22px] member-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl member-well text-lg text-primary-800" aria-hidden>
          {icon}
        </span>
        <span className="min-w-0 flex-1 text-start">
          <span className="block font-display text-base font-black text-primary-900">{title}</span>
          {meta ? <span className="block text-xs text-ink-soft">{meta}</span> : null}
        </span>
        <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0 text-primary-800 transition-transform group-open:rotate-180">
          <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="flex flex-col gap-3 border-t border-primary-950/10 px-4 pb-4 pt-3">{children}</div>
    </details>
  );
}
