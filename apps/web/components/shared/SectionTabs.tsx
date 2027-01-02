'use client';

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../ui/cn';
import { REVEAL_EVENT } from './RevealList';

export type SectionTab = {
  id: string;
  label: string;
  /** מספר קטן ליד השם, למשל כמה פריטים מחכים */
  count?: number;
  panel: ReactNode;
};

/**
 * לשוניות בתוך מסך: אזור אחד גלוי בכל רגע במקום גלילה ארוכה. כל התוכן נשאר טעון.
 * הלשונית נשמרת בכתובת, וקישור לפריט בתוך לשונית סגורה פותח אותה. עם אזור אחד אין לשוניות.
 */
export function SectionTabs({
  label,
  tabs,
  openTab,
  openKey = 0,
}: {
  label: string;
  tabs: SectionTab[];
  /** לשונית לפתיחה מבחוץ. `openKey` משתנה כשצריך לפתוח שוב את אותה לשונית. */
  openTab?: string | null;
  openKey?: number;
}) {
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(openTab ?? null);
  const active = tabs.some((t) => t.id === picked) ? picked : tabs[0]?.id;
  const ids = tabs.map((t) => t.id).join('|');

  useEffect(() => {
    if (openTab) setPicked(openTab);
  }, [openTab, openKey]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const openPanelOf = (target: Element | null) => {
      const panel = target?.closest<HTMLElement>('[data-tab-panel]');
      if (!panel || !el.contains(panel)) return false;
      setPicked(panel.dataset.tabPanel!);
      return true;
    };
    const onReveal = (e: Event) => void openPanelOf(e.target as Element);
    const onHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      if (ids.split('|').includes(id)) return setPicked(id);
      const target = document.getElementById(id);
      if (openPanelOf(target)) requestAnimationFrame(() => target!.scrollIntoView({ block: 'center' }));
    };
    onHash();
    el.addEventListener(REVEAL_EVENT, onReveal);
    window.addEventListener('hashchange', onHash);
    return () => {
      el.removeEventListener(REVEAL_EVENT, onReveal);
      window.removeEventListener('hashchange', onHash);
    };
  }, [ids]);

  const select = useCallback((id: string) => {
    setPicked(id);
    window.history.replaceState(window.history.state, '', `#${id}`);
  }, []);

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    // עברית: חץ שמאלה מתקדם
    const step = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : step ? (index + step + tabs.length) % tabs.length : -1;
    if (next < 0) return;
    e.preventDefault();
    select(tabs[next]!.id);
    document.getElementById(`${uid}-tab-${tabs[next]!.id}`)?.focus();
  };

  const single = tabs.length < 2;
  return (
    <div ref={root} dir="rtl">
      {single ? null : (
        <div role="tablist" aria-label={label} className="member-well mb-6 flex gap-1 overflow-x-auto scrollbar-hide rounded-[22px] p-1">
          {tabs.map((t, i) => (
            // design-lint-allow: role=tab, there is no tabs primitive in components/ui
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${uid}-tab-${t.id}`}
              aria-selected={t.id === active}
              aria-controls={`${uid}-panel-${t.id}`}
              tabIndex={t.id === active ? 0 : -1}
              onClick={() => select(t.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'flex min-h-12 flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-[18px] px-2 text-sm font-bold leading-tight transition-colors',
                t.id === active ? 'member-hero text-on-dark shadow-md' : 'text-primary-950'
              )}
            >
              {t.label}
              {t.count ? (
                <span className={cn('rounded-full px-1.5 text-xs tabular-nums', t.id === active ? 'bg-on-dark/20' : 'bg-primary-900/10')}>
                  {t.count}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      )}
      {tabs.map((t) => (
        <div
          key={t.id}
          data-tab-panel={t.id}
          id={`${uid}-panel-${t.id}`}
          role={single ? undefined : 'tabpanel'}
          aria-labelledby={single ? undefined : `${uid}-tab-${t.id}`}
          hidden={t.id !== active}
          className="space-y-6 [&>section:first-child>.area-title]:pt-0"
        >
          {t.panel}
        </div>
      ))}
    </div>
  );
}
