'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  DollarSign,
  FlaskConical,
  Footprints,
  Globe,
  Layers,
  FileUp,
  Music,
  Sparkles,
  TrendingUp,
  UserCircle,
} from 'lucide-react';
import { OpsGroup, OpsRow } from '@/components/admin/ios/OpsGroup';
import { OpsAiHub } from '@/components/admin/OpsAiHub';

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

/** One figure in the top band. It is a link: the number leads to the screen that explains it. */
function Stat({ href, label, value, sub, loading, share }: { href: string; label: string; value: string; sub?: string; loading?: boolean; share?: number }) {
  return (
    <Link
      prefetch={false}
      href={href}
      className="block min-w-0 px-4 py-4 transition-colors duration-200 hover:bg-on-dark/6 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-glow-teal sm:px-5"
    >
      <span className="block text-[13px] font-medium text-on-dark-soft">{label}</span>
      {loading ? (
        <span className="mt-1.5 block h-8 w-16 animate-pulse rounded-lg bg-on-dark/10 motion-reduce:animate-none" role="img" aria-label="טוען" />
      ) : (
        <span className="mt-1.5 block font-display text-[1.75rem] font-extrabold tabular-nums leading-none text-on-dark">
          <bdi>{value}</bdi>
        </span>
      )}
      {share === undefined ? null : (
        <span aria-hidden className="mt-2.5 block h-1 overflow-hidden rounded-full bg-on-dark/15">
          <span className="block h-full rounded-full bg-glow" style={{ width: `${Math.round(share * 100)}%` }} />
        </span>
      )}
      {sub ? <span className="mt-1.5 block truncate text-[13px] text-on-dark-soft/85">{sub}</span> : null}
    </Link>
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
    <div className="space-y-8">
      <section aria-labelledby="ops-home-title" className="public-dark ops-hero overflow-hidden rounded-3xl shadow-lift">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pb-1 pt-5 sm:px-5">
          <h1 id="ops-home-title" className="font-display text-2xl font-extrabold leading-tight text-on-dark">
            מה קורה עכשיו
          </h1>
          <p className="text-sm text-on-dark-soft" suppressHydrationWarning>{today}</p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4">
          <Stat
            href={to('/journey')}
            label="שיעורים באוויר"
            value={`${publishedCount}/${totalSteps}`}
            share={totalSteps ? publishedCount / totalSteps : 0}
          />
          <Stat href={to('/journey')} label="טיוטות" value={String(drafts)} sub={drafts ? 'מחכות לפרסום' : 'הכול פורסם'} />
          <Stat
            href={to('/costs')}
            label="עלות למשתמש פעיל"
            value={avgCost ? usd(avgCost.active) : '—'}
            sub={costState === 'error' ? 'לא נטען כרגע' : 'ממוצע ל־30 יום'}
            loading={costState === 'loading'}
          />
          <Stat
            href={to('/users')}
            label="משתמשים פעילים"
            value={avgCost ? String(avgCost.activeUsers) : '—'}
            sub={costState === 'error' ? 'לא נטען כרגע' : 'ב־30 הימים האחרונים'}
            loading={costState === 'loading'}
          />
        </div>
      </section>

      <OpsAiHub opsHref={to} />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
        <OpsGroup title="תוכן">
          <OpsRow href={to('/journey/content')} icon={Layers} title="מרכז התוכן" desc="איפה ממלאים כל דבר" />
          <OpsRow href={to('/journey')} icon={Footprints} title="מסע וצעדים" desc="תחנות, עריכה ופרסום" />
          <OpsRow href={to('/journey/import')} icon={FileUp} title="ייבוא מקובץ" desc="הרבה שיעורים בבת אחת, כטיוטות" />
          <OpsRow href={to('/audio')} icon={Music} title="מוזיקת רקע" desc="פלייליסטים לשיעורים" />
        </OpsGroup>
        <OpsGroup title="אנשים">
          <OpsRow href={to('/users')} icon={UserCircle} title="משתמשים" desc="פרופיל, מסע וזיכרון של אלמוג" />
          <OpsRow href={to('/mentors')} icon={Sparkles} title="מנטורים" desc="אלמוג ודולב" />
          <OpsRow href={to('/demo-access')} icon={FlaskConical} title="קישורי דמו" desc="גישה זמנית בלי הרשמה" />
        </OpsGroup>
        <OpsGroup title="מערכת">
          <OpsRow href={to('/business')} icon={TrendingUp} title="מדדים עסקיים" desc="הרשמות, שימור והכנסות" />
          <OpsRow href={to('/costs')} icon={DollarSign} title="עלויות" desc="AI ווידאו לכל משתמש" />
          <OpsRow href={to('/errors')} icon={AlertTriangle} title="יומנים ושגיאות" desc="מה נכשל ומתי" />
          <OpsRow href={to('/site-settings')} icon={Globe} title="הגדרות אתר" desc="כתובת, רקעים ומסך בקרוב" />
        </OpsGroup>
      </div>
    </div>
  );
}
