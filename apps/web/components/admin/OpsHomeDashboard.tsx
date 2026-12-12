'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  DollarSign,
  FlaskConical,
  Footprints,
  Globe,
  Layers,
  FileUp,
  Music,
  Sparkles,
  UserCircle,
} from 'lucide-react';
import { OpsGroup, OpsRow } from '@/components/admin/ios/OpsGroup';
import { AdminAiAssistantCard } from '@/components/admin/AdminAiAssistantCard';

type OpsHomeDashboardProps = {
  publishedCount: number;
  totalSteps: number;
};

function usd(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '$0';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

/** One figure in the hero strip: pearl number on forest, quiet label above, context below. */
function Stat({ label, value, sub, loading }: { label: string; value: string; sub?: string; loading?: boolean }) {
  return (
    <div className="min-w-0 px-4 py-3.5 sm:px-5">
      <dt className="text-[12px] font-medium text-on-dark-soft/80">{label}</dt>
      <dd className="mt-1">
        {loading ? (
          <span className="block h-8 w-16 animate-pulse rounded-lg bg-on-dark/10 motion-reduce:animate-none" aria-label="טוען" />
        ) : (
          <span className="block font-display text-[1.75rem] font-black tabular-nums leading-none text-on-dark sm:text-[2rem]">
            <bdi>{value}</bdi>
          </span>
        )}
        {sub ? <span className="mt-1.5 block truncate text-[12px] text-on-dark-soft/75">{sub}</span> : null}
      </dd>
    </div>
  );
}

export function OpsHomeDashboard({ publishedCount, totalSteps }: OpsHomeDashboardProps) {
  const pathname = usePathname() ?? '';
  const opsBase = pathname.startsWith('/ops') ? '/ops' : '';
  const to = (p: string) => `${opsBase}${p}`;

  const [avgCost, setAvgCost] = useState<{ active: number; activeUsers: number } | null>(null);
  const [costState, setCostState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/v1/admin/costs?days=30&summary=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (!d) {
          setCostState('error');
          return;
        }
        setAvgCost({
          active: d.averagePerActiveUser?.totalUsd ?? 0,
          activeUsers: d.activeUsers ?? 0,
        });
        setCostState('ready');
      })
      .catch(() => {
        if (!cancelled) setCostState('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const drafts = Math.max(0, totalSteps - publishedCount);
  const today = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem' }).format(new Date());

  return (
    <div className="space-y-6 sm:space-y-8">
      <section aria-labelledby="ops-home-title" className="public-dark ops-hero relative overflow-hidden rounded-3xl shadow-lift">
        <div className="px-5 pb-2 pt-5 sm:px-7 sm:pt-7">
          <p className="text-[12px] font-semibold text-glow-teal" suppressHydrationWarning>
            לוח בקרה · {today}
          </p>
          <h1 id="ops-home-title" className="mt-1 font-display text-[1.9rem] font-black leading-tight tracking-tight text-on-dark sm:text-[2.4rem]">
            מבט-על
          </h1>
          <p className="mt-1 max-w-xl text-[14px] leading-relaxed text-on-dark-soft/85">
            מה פורסם, כמה זה עולה ומי פעיל. כל השאר במרחק לחיצה.
          </p>
        </div>
        <dl className="mt-3 grid grid-cols-2 border-t border-on-dark/10 lg:grid-cols-4 [&>div]:border-on-dark/10 [&>div:nth-child(odd)]:border-e [&>div:nth-child(-n+2)]:border-b lg:[&>div]:border-b-0 lg:[&>div:not(:last-child)]:border-e">
          <Stat label="צעדים שפורסמו" value={String(publishedCount)} sub={`מתוך ${totalSteps}`} />
          <Stat label="טיוטות" value={String(drafts)} sub={drafts ? 'מחכות לפרסום' : 'הכול פורסם'} />
          <Stat
            label="עלות ממוצעת"
            value={avgCost ? usd(avgCost.active) : '—'}
            sub={costState === 'error' ? 'לא נטען כרגע' : 'למשתמש פעיל · 30 יום'}
            loading={costState === 'loading'}
          />
          <Stat
            label="משתמשים פעילים"
            value={avgCost ? String(avgCost.activeUsers) : '—'}
            sub={costState === 'error' ? 'לא נטען כרגע' : 'ב־30 הימים האחרונים'}
            loading={costState === 'loading'}
          />
        </dl>
      </section>

      <AdminAiAssistantCard opsHref={(p) => to(p.startsWith('/') ? p : `/${p}`)} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
        <OpsGroup title="תוכן">
          <OpsRow href={to('/journey/content')} icon={Layers} tone="emerald" title="מרכז התוכן" desc="איפה ממלאים שיעורים, מדריכים, אתגר וידע" />
          <OpsRow href={to('/journey/import')} icon={FileUp} tone="emerald" title="ייבוא שיעורים מקובץ" desc="הרבה שיעורים בבת אחת, כטיוטות" />
          <OpsRow href={to('/journey')} icon={Footprints} tone="cyan" title="מסע וצעדים" desc="תחנות, יצירה, עריכה ופרסום" />
          <OpsRow href={to('/mentors')} icon={Sparkles} tone="violet" title="מנטורים" desc="אלמוג ודולב" />
          <OpsRow href={to('/audio')} icon={Music} tone="rose" title="מוזיקת רקע" desc="פלייליסטים לשיעורים" />
          <OpsRow href={to('/system-rag-ingest')} icon={BookOpen} tone="sky" title="ניהול ידע" desc="מה שאלמוג יודע בשיחות" />
        </OpsGroup>

        <div className="space-y-6">
          <OpsGroup title="אנשים">
            <OpsRow href={to('/users')} icon={UserCircle} tone="emerald" title="משתמשים" desc="פרופילים, מסע וזיכרון אלמוג" />
            <OpsRow href={to('/demo-access')} icon={FlaskConical} tone="amber" title="קישורי דמו" desc="גישה זמנית בלי הרשמה" />
            <OpsRow href={to('/ceo')} icon={Bot} tone="violet" title="גדעון" desc="המנכ״ל הדיגיטלי, אבטחה והעדפות" />
          </OpsGroup>

          <OpsGroup title="מערכת">
            <OpsRow href={to('/costs')} icon={DollarSign} tone="amber" title="עלויות" desc="AI ווידאו פר-משתמש" />
            <OpsRow href={to('/site-settings')} icon={Globe} tone="slate" title="הגדרות אתר" desc="כתובת, רקעים ומסך בקרוב" />
          </OpsGroup>
        </div>
      </div>
    </div>
  );
}
