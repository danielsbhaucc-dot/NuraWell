'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, BellRing, BookOpen, Bot, BrainCircuit, GraduationCap, RefreshCw, Wand2, type LucideIcon } from 'lucide-react';
import { Pressable } from '@/components/ui';
import { cn } from '@/lib/cn';

type Status = {
  openrouter_key_configured?: boolean;
  upstash_reachable?: boolean;
  /** Almog's own knowledge index; absent on older servers. */
  system_reachable?: boolean;
};
type Check = { state: 'loading' } | { state: 'error' } | { state: 'ready'; status: Status };

const TOOLS: { path: string; icon: LucideIcon; title: string; desc: string }[] = [
  { path: '/guides', icon: GraduationCap, title: 'מדריך חדש עם AI', desc: 'מדביקים טקסט ומקבלים שיעורים מוכנים לעריכה' },
  { path: '/system-rag-ingest', icon: BookOpen, title: 'הידע של אלמוג', desc: 'מה שאלמוג יודע ומשתמש בו בשיחות' },
  { path: '/ceo', icon: BrainCircuit, title: 'גדעון', desc: 'המנכ״ל הדיגיטלי: עדכונים, אישורים ואבטחה' },
  { path: '/ai-testers', icon: Bot, title: 'סוכני בדיקה', desc: 'לקוחות מדומים שמחפשים באגים' },
  { path: '/notify-quality', icon: BellRing, title: 'איכות התראות', desc: 'איך אלמוג כותב, ומה נפסל לפני שליחה' },
];

function StatusDot({ label, ok, yes = 'מחובר', no = 'לא מחובר' }: { label: string; ok: boolean; yes?: string; no?: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden className={cn('size-2 rounded-full', ok ? 'bg-primary-600' : 'bg-coral-600')} />
      <span className={ok ? 'text-ink-soft' : 'font-semibold text-coral-800'}>
        {label} {ok ? yes : no}
      </span>
    </li>
  );
}

/** Every AI tool of the console in one place, with a live check that the services behind them answer. */
export function OpsAiHub({ opsHref }: { opsHref: (path: string) => string }) {
  const [check, setCheck] = useState<Check>({ state: 'loading' });

  const load = useCallback((signal?: AbortSignal) => {
    setCheck({ state: 'loading' });
    fetch('/api/v1/ai/rag-debug/status', { cache: 'no-store', signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        setCheck({ state: 'ready', status: (await r.json()) as Status });
      })
      .catch(() => {
        if (!signal?.aborted) setCheck({ state: 'error' });
      });
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    load(ctl.signal);
    return () => ctl.abort();
  }, [load]);

  return (
    <section aria-labelledby="ops-ai-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-1">
        <h2 id="ops-ai-title" className="font-display text-xl font-extrabold text-ink">
          הכלים של ה-AI
        </h2>
        <div className="flex min-h-11 items-center gap-1 text-[13px]" role="status">
          {check.state === 'ready' ? (
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <StatusDot label="מפתח מודלים" yes="מוגדר" no="חסר" ok={check.status.openrouter_key_configured === true} />
              <StatusDot label="זיכרון משתמשים" ok={check.status.upstash_reachable === true} />
              {check.status.system_reachable === undefined ? null : <StatusDot label="ידע של אלמוג" ok={check.status.system_reachable} />}
            </ul>
          ) : (
            <span className={check.state === 'error' ? 'font-semibold text-coral-800' : 'text-ink-faint'}>
              {check.state === 'error' ? 'לא הצלחנו לבדוק את החיבורים' : 'בודקים חיבורים…'}
            </span>
          )}
          <Pressable onClick={() => load()} disabled={check.state === 'loading'} aria-label="בדיקת החיבורים מחדש" className="-me-2 grid place-items-center rounded-full text-ink-faint hover:text-ink">
            <RefreshCw className={cn('size-4', check.state === 'loading' && 'animate-spin motion-reduce:animate-none')} aria-hidden />
          </Pressable>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:grid-rows-2">
        <Link
          prefetch={false}
          href={opsHref('/steps/new')}
          className="public-dark ops-hero group/ai col-span-2 flex min-h-44 flex-col justify-between gap-6 rounded-3xl p-5 shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 sm:p-6 lg:row-span-2"
        >
          <Wand2 className="size-7 text-glow-teal" aria-hidden />
          <span>
            <span className="block font-display text-2xl font-extrabold leading-tight text-on-dark">שיעור חדש עם AI</span>
            <span className="mt-1.5 block max-w-sm text-[15px] leading-relaxed text-on-dark-soft">
              מספרים לסוכן על מה השיעור, עונים על כמה שאלות ומקבלים טיוטה מלאה: תוכן, חידון, משימות ומחקרים.
            </span>
            <span className="mt-4 inline-flex items-center gap-2 text-[15px] font-bold text-glow">
              מתחילים שיעור
              <ArrowLeft className="size-4 transition-transform duration-200 group-hover/ai:-translate-x-1 motion-reduce:transition-none" aria-hidden />
            </span>
          </span>
        </Link>

        {TOOLS.map(({ path, icon: Icon, title, desc }, i) => (
          <Link
            key={path}
            prefetch={false}
            href={opsHref(path)}
            className={cn(
              'flex min-w-0 flex-col justify-between gap-4 rounded-2xl bg-surface/85 p-4 ring-1 ring-hairline/70 transition-colors duration-200 hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600',
              // five tools in a four-cell space: the last one closes the row
              i === TOOLS.length - 1 && 'col-span-2 flex-row items-center justify-start lg:col-span-4'
            )}
          >
            <Icon className="size-5 shrink-0 text-primary-800" aria-hidden />
            <span className="min-w-0">
              <span className="block text-[15px] font-bold leading-snug text-ink">{title}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-ink-faint">{desc}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
