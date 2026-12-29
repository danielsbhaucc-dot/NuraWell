import Link from 'next/link';
import type { ReactNode } from 'react';
import { ScrollText } from 'lucide-react';
import { cn } from '@/lib/cn';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';

/** Shared frame of the two logs: errors and activity. */
export function LogsShell({ tab, children }: { tab: 'activity' | 'errors'; children: ReactNode }) {
  const t = (k: typeof tab, href: string, label: string) => (
    <Link
      prefetch={false}
      href={href}
      aria-current={tab === k ? 'page' : undefined}
      className={cn('inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-bold transition-colors', tab === k ? 'bg-primary-700 text-on-dark' : 'text-ink-soft hover:text-ink')}
    >
      {label}
    </Link>
  );
  return (
    <div dir="rtl" className="space-y-5">
      <OpsPageHeader icon={ScrollText} title="יומנים" description="מה קרה במערכת, ומה מחכה לטיפול." />
      <div className="flex flex-col gap-6">
        <nav aria-label="סוג היומן" className="flex w-fit gap-1 rounded-2xl bg-surface p-1 ring-1 ring-hairline/70">
          {t('errors', '/ops/errors', 'שגיאות')}
          {t('activity', '/ops/errors?tab=activity', 'פעילות')}
        </nav>
        {children}
      </div>
    </div>
  );
}
