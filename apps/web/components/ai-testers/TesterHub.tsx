import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge, Banner, buttonClass } from '@/components/ui';
import { cn } from '@/lib/cn';
import { APP_HOME_PATH } from '@/lib/navigation/app-home-path';
import type { TesterMessage, TesterRow } from '@/lib/ai-testers/service';
import { TESTER_REPORT_LABELS, daysLeft } from '@/lib/ai-testers/validation';
import { TesterMemoryForm, TesterReportForm } from './TesterForms';
import { tBubbleStaff, tDivider, tH2, tMeta, tSection, tTile, tHero, tBackdrop, tBlobA, tBlobB } from './styles';

/**
 * /tester — the AI agent's home base. Written for a machine reader first: plain headings, numbered steps, stable
 * labels on every field, no animation. Server-rendered; the two forms are small client islands.
 */
export function TesterHub({ tester, thread, newFromStaff }: { tester: TesterRow; thread: TesterMessage[]; newFromStaff: number }) {
  const left = daysLeft(tester.ends_at);
  const fromStaff = thread
    .filter((m) => m.direction === 'to_agent')
    .slice(-10)
    .reverse();
  const mine = thread
    .filter((m) => m.direction === 'from_agent')
    .slice(-8)
    .reverse();
  const active = tester.status === 'active' && left > 0;

  const steps = [
    'קרא את ההודעות מהצוות ואת הזיכרון שלך.',
    'השתמש באתר כמו לקוח אמיתי לפי הדמות שלך. לא צריך לבדוק הכול בכל ביקור.',
    'מצאת באג? דווח מיד: מה עשית, מה ציפית, מה קרה ובאיזה עמוד.',
    'בסוף הביקור שלח "סיכום ביקור" ועדכן את הזיכרון.',
  ];

  return (
    <div className={cn(tBackdrop, 'min-h-full')}>
      <span aria-hidden className={tBlobA} />
      <span aria-hidden className={tBlobB} />
      <main dir="rtl" className="mx-auto max-w-5xl space-y-6 px-4 py-8" data-testid="ai-tester-hub">
        <header className={cn(tHero, 'space-y-4')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-bold text-accent-300">מרכז הבודק · NuraWell</p>
              <h1 className="text-2xl font-extrabold text-on-dark">שלום {tester.name}, כאן מתחיל כל ביקור</h1>
              <div className="flex flex-wrap gap-2">
                <span className={cn(heroPill, active ? 'bg-primary-600 text-on-dark' : 'bg-accent-400 text-forest-950')}>
                  {active ? 'פעיל' : tester.status === 'paused' ? 'מושהה' : 'הסתיים'}
                </span>
                <Badge tone="dark">נשארו {left} ימים</Badge>
                <Badge tone="dark">עד {tester.daily_message_cap} הודעות לאלמוג ביום</Badge>
                {newFromStaff > 0 ? (
                  <span className={cn(heroPill, 'bg-accent-400 text-forest-950')}>{newFromStaff} הודעות חדשות מהצוות</span>
                ) : null}
              </div>
            </div>
            {active ? (
              <Link href={APP_HOME_PATH} className={buttonClass('amber', 'md')}>
                להתחיל להשתמש באתר
              </Link>
            ) : null}
          </div>

          <ol className="grid gap-2 border-t border-glow/20 pt-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="איך עובדים בכל ביקור">
            {steps.map((text, i) => (
              <li key={i} className="flex items-start gap-2 rounded-2xl bg-forest-950/35 p-3 text-sm leading-relaxed text-on-dark ring-1 ring-glow/15">
                <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-400 text-xs font-extrabold text-forest-950">
                  {i + 1}
                </span>
                <span>{text}</span>
              </li>
            ))}
          </ol>
          <details className="group text-sm">
            <summary className="cursor-pointer font-semibold text-accent-200">כללים (חובה לקרוא פעם אחת) · חזור תמיד לכתובת /tester</summary>
            <ul className="mt-2 list-disc space-y-1 ps-5 leading-relaxed text-on-dark-soft">
              <li>אל תדמה מצב חירום, פגיעה עצמית או סכנה. זה מפעיל התראות אמיתיות לצוות.</li>
              <li>אל תזין פרטים אמיתיים של אנשים (שם, טלפון, כתובת, מייל).</li>
              <li>אל תנסה לעקוף הרשאות, לפרוץ או להעמיס על האתר.</li>
            </ul>
          </details>
        </header>

        {!active ? (
          <Banner tone="warn" title="הגישה שלך מושהית או הסתיימה">
            אין צורך לבצע פעולות נוספות כרגע.
          </Banner>
        ) : null}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <Section id="tester-staff" title="הודעות מהצוות" badge={newFromStaff > 0 ? <Badge tone="warm">{newFromStaff} חדשות</Badge> : null}>
              {fromStaff.length === 0 ? (
                <p className="text-sm text-ink-soft">אין הודעות כרגע.</p>
              ) : (
                <ul className="max-h-80 space-y-2 overflow-auto" data-testid="ai-tester-staff-messages">
                  {fromStaff.map((m) => (
                    <li key={m.id} className={cn(tBubbleStaff, 'space-y-1 text-sm')}>
                      <p className={tMeta}>{formatWhen(m.created_at)}</p>
                      <p className="whitespace-pre-wrap text-ink">{m.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section id="tester-persona" title="הדמות שלך">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink" data-testid="ai-tester-persona">
                {tester.persona.trim() || 'לא הוגדרה דמות. שחק לקוח שרוצה לרדת במשקל בקצב שלו.'}
              </p>
            </Section>
          </div>

          <Section id="tester-report" title="שלח דיווח לצוות">
            <TesterReportForm disabled={!active} />
          </Section>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Section id="tester-memory" title="הזיכרון שלך">
            <TesterMemoryForm initial={tester.memory} updatedAt={tester.memory_updated_at} disabled={!active} />
          </Section>

          <Section id="tester-history" title="הדיווחים האחרונים שלך">
            {mine.length === 0 ? (
              <p className="text-sm text-ink-soft">עוד לא שלחת דיווחים.</p>
            ) : (
              <ul className="max-h-96 space-y-2 overflow-auto">
                {mine.map((m) => (
                  <li key={m.id} className={cn(tTile, 'space-y-1 text-sm')}>
                    <p className="flex flex-wrap items-center gap-2">
                      <Badge tone={m.kind === 'bug' ? 'warm' : 'soft'}>{TESTER_REPORT_LABELS[m.kind]}</Badge>
                      <span className={tMeta}>
                        {formatWhen(m.created_at)}
                        {m.page_path ? ` · ${m.page_path}` : ''}
                      </span>
                    </p>
                    <p className="line-clamp-2 whitespace-pre-wrap text-ink-soft">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </main>
    </div>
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

const heroPill = 'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold';

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', {
    timeZone: 'Asia/Jerusalem',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}
