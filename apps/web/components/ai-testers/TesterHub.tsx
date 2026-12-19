import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge, Banner, buttonClass } from '@/components/ui';
import { cn } from '@/lib/cn';
import { APP_HOME_PATH } from '@/lib/navigation/app-home-path';
import type { TesterMessage, TesterRow } from '@/lib/ai-testers/service';
import { TESTER_REPORT_LABELS, daysLeft } from '@/lib/ai-testers/validation';
import { TesterMemoryForm, TesterReportForm } from './TesterForms';
import { tBubbleStaff, tDivider, tH2, tMeta, tSection, tTile } from './styles';

/**
 * /tester — the AI agent's home base. Written for a machine reader first: plain headings, numbered steps, stable
 * labels on every field, no animation. Server-rendered; the two forms are small client islands.
 */
export function TesterHub({ tester, thread, newFromStaff }: { tester: TesterRow; thread: TesterMessage[]; newFromStaff: number }) {
  const left = daysLeft(tester.ends_at);
  const fromStaff = thread.filter((m) => m.direction === 'to_agent').slice(-10).reverse();
  const mine = thread.filter((m) => m.direction === 'from_agent').slice(-8).reverse();
  const active = tester.status === 'active' && left > 0;

  return (
    <main dir="rtl" className="mx-auto max-w-3xl space-y-6 px-4 py-8" data-testid="ai-tester-hub">
      <header className="space-y-3">
        <p className="text-sm font-semibold text-ink-soft">מרכז הבודק · NuraWell</p>
        <h1 className="text-2xl font-extrabold text-primary-900">שלום {tester.name}, כאן מתחיל כל ביקור</h1>
        <div className="flex flex-wrap gap-2">
          <Badge tone={active ? 'brand' : 'warm'}>{active ? 'פעיל' : tester.status === 'paused' ? 'מושהה' : 'הסתיים'}</Badge>
          <Badge tone="soft">נשארו {left} ימים</Badge>
          <Badge tone="soft">עד {tester.daily_message_cap} הודעות לאלמוג ביום</Badge>
        </div>
      </header>

      {!active ? <Banner tone="warn" title="הגישה שלך מושהית או הסתיימה">אין צורך לבצע פעולות נוספות כרגע.</Banner> : null}

      <Section id="tester-steps" title="איך עובדים בכל ביקור">
        <ol className="list-decimal space-y-3 ps-5 text-sm leading-relaxed text-ink">
          <li>קרא את ההודעות מהצוות ואת הזיכרון שלך למטה.</li>
          <li>השתמש באתר כמו לקוח אמיתי לפי הדמות שלך: המסע, הצ׳אט עם אלמוג, המשימות והפרופיל. לא צריך לבדוק הכול בכל ביקור.</li>
          <li>מצאת באג? דווח מיד: מה עשית, מה ציפית שיקרה, מה קרה בפועל, ובאיזה עמוד.</li>
          <li>בסוף הביקור שלח &quot;סיכום ביקור&quot; ועדכן את הזיכרון.</li>
          <li>חזור לכתובת <code className="rounded bg-cream-300 px-1">/tester</code> בכל ביקור.</li>
        </ol>
        <div className={cn(tDivider, 'space-y-2 pt-4')}>
          <p className="text-sm font-semibold text-ink">כללים</p>
          <ul className="list-disc space-y-2 ps-5 text-sm leading-relaxed text-ink-soft">
            <li>אל תדמה מצב חירום, פגיעה עצמית או סכנה. זה מפעיל התראות אמיתיות לצוות.</li>
            <li>אל תזין פרטים אמיתיים של אנשים (שם, טלפון, כתובת, מייל).</li>
            <li>אל תנסה לעקוף הרשאות, לפרוץ או להעמיס על האתר.</li>
          </ul>
        </div>
        <div className={cn(tDivider, 'pt-4')}>
          <Link href={APP_HOME_PATH} className={buttonClass('primary', 'md')}>להתחיל להשתמש באתר</Link>
        </div>
      </Section>

      <Section id="tester-persona" title="הדמות שלך">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink" data-testid="ai-tester-persona">
          {tester.persona.trim() || 'לא הוגדרה דמות. שחק לקוח שרוצה לרדת במשקל בקצב שלו.'}
        </p>
      </Section>

      <Section id="tester-staff" title="הודעות מהצוות" badge={newFromStaff > 0 ? <Badge tone="warm">{newFromStaff} חדשות</Badge> : null}>
        {fromStaff.length === 0 ? (
          <p className="text-sm text-ink-soft">אין הודעות כרגע.</p>
        ) : (
          <ul className="space-y-3" data-testid="ai-tester-staff-messages">
            {fromStaff.map((m) => (
              <li key={m.id} className={cn(tBubbleStaff, 'space-y-1 text-sm')}>
                <p className={tMeta}>{formatWhen(m.created_at)}</p>
                <p className="whitespace-pre-wrap text-ink">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="tester-memory" title="הזיכרון שלך">
        <TesterMemoryForm initial={tester.memory} updatedAt={tester.memory_updated_at} disabled={!active} />
      </Section>

      <Section id="tester-report" title="שלח דיווח לצוות">
        <TesterReportForm disabled={!active} />
      </Section>

      <Section id="tester-history" title="הדיווחים האחרונים שלך">
        {mine.length === 0 ? (
          <p className="text-sm text-ink-soft">עוד לא שלחת דיווחים.</p>
        ) : (
          <ul className="space-y-3">
            {mine.map((m) => (
              <li key={m.id} className={cn(tTile, 'space-y-1 text-sm')}>
                <p className={tMeta}>
                  <span className="font-semibold text-ink">{TESTER_REPORT_LABELS[m.kind]}</span> · {formatWhen(m.created_at)}
                  {m.page_path ? ` · ${m.page_path}` : ''}
                </p>
                <p className="line-clamp-3 whitespace-pre-wrap text-ink-soft">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </main>
  );
}

function Section({ id, title, badge, children }: { id: string; title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className={cn(tSection, 'space-y-4')} aria-labelledby={id}>
      <h2 id={id} className={cn(tH2, 'flex flex-wrap items-center gap-2 border-b border-hairline pb-3')}>
        {title} {badge}
      </h2>
      {children}
    </section>
  );
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
}
