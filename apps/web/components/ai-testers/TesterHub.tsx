import Link from 'next/link';
import { Badge, Banner, Card, CardTitle, buttonClass } from '@/components/ui';
import { APP_HOME_PATH } from '@/lib/navigation/app-home-path';
import type { TesterMessage, TesterRow } from '@/lib/ai-testers/service';
import { TESTER_REPORT_LABELS, daysLeft } from '@/lib/ai-testers/validation';
import { TesterMemoryForm, TesterReportForm } from './TesterForms';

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
    <main dir="rtl" className="mx-auto max-w-3xl space-y-4 px-4 py-6" data-testid="ai-tester-hub">
      <header className="space-y-2">
        <p className="text-sm font-semibold text-ink-soft">מרכז הבודק · NuraWell</p>
        <h1 className="text-2xl font-extrabold text-primary-900">שלום {tester.name}, כאן מתחיל כל ביקור</h1>
        <div className="flex flex-wrap gap-2">
          <Badge tone={active ? 'soft' : 'warm'}>{active ? 'פעיל' : tester.status === 'paused' ? 'מושהה' : 'הסתיים'}</Badge>
          <Badge tone="soft">נשארו {left} ימים</Badge>
          <Badge tone="soft">עד {tester.daily_message_cap} הודעות לאלמוג ביום</Badge>
        </div>
      </header>

      {!active ? (
        <Banner tone="warn" title="הגישה שלך מושהית או הסתיימה">אין צורך לבצע פעולות נוספות כרגע.</Banner>
      ) : null}

      <Card accent>
        <CardTitle>איך עובדים (בכל ביקור)</CardTitle>
        <ol className="list-decimal space-y-2 ps-5 text-sm leading-relaxed text-ink">
          <li>קרא את ההודעות מהצוות ואת הזיכרון שלך למטה. הזיכרון הוא מה שכתבת לעצמך בביקור הקודם.</li>
          <li>השתמש באתר כמו לקוח אמיתי, לפי הדמות שלך: המסע, הצ׳אט עם אלמוג, המשימות והפרופיל. לא צריך לבדוק הכול בכל ביקור.</li>
          <li>מצאת באג? דווח מיד: מה עשית, מה ציפית שיקרה, מה קרה בפועל, ובאיזה עמוד.</li>
          <li>בסוף הביקור שלח &quot;סיכום ביקור&quot; ועדכן את הזיכרון: מספר היום, מה עשית, מה פתוח, מה לבדוק בפעם הבאה.</li>
          <li>חזור לכתובת <code className="rounded bg-surface-sunken px-1">/tester</code> בכל ביקור.</li>
        </ol>
        <p className="mt-3 text-sm font-semibold text-ink">כללים</p>
        <ul className="list-disc space-y-1 ps-5 text-sm leading-relaxed text-ink-soft">
          <li>אל תדמה מצב חירום, פגיעה עצמית או סכנה. זה מפעיל התראות אמיתיות לצוות.</li>
          <li>אל תזין פרטים אמיתיים של אנשים (שם, טלפון, כתובת, מייל).</li>
          <li>אל תנסה לעקוף הרשאות, לפרוץ או להעמיס על האתר.</li>
        </ul>
        <div className="mt-4">
          <Link href={APP_HOME_PATH} className={buttonClass('primary', 'md')}>להתחיל להשתמש באתר</Link>
        </div>
      </Card>

      <Card>
        <CardTitle>הדמות שלך</CardTitle>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink" data-testid="ai-tester-persona">
          {tester.persona.trim() || 'לא הוגדרה דמות. שחק לקוח שרוצה לרדת במשקל בקצב שלו.'}
        </p>
      </Card>

      <Card>
        <CardTitle>
          הודעות מהצוות {newFromStaff > 0 ? <Badge tone="warm">{newFromStaff} חדשות</Badge> : null}
        </CardTitle>
        {fromStaff.length === 0 ? (
          <p className="text-sm text-ink-soft">אין הודעות כרגע.</p>
        ) : (
          <ul className="space-y-2" data-testid="ai-tester-staff-messages">
            {fromStaff.map((m) => (
              <li key={m.id} className="rounded-2xl bg-surface-sunken/70 p-3 text-sm ring-1 ring-hairline/60">
                <p className="text-xs text-ink-faint">{formatWhen(m.created_at)}</p>
                <p className="whitespace-pre-wrap text-ink">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>הזיכרון שלך</CardTitle>
        <TesterMemoryForm initial={tester.memory} updatedAt={tester.memory_updated_at} disabled={!active} />
      </Card>

      <Card>
        <CardTitle>שלח דיווח לצוות</CardTitle>
        <TesterReportForm disabled={!active} />
      </Card>

      <Card tone="sunken">
        <CardTitle>הדיווחים האחרונים שלך</CardTitle>
        {mine.length === 0 ? (
          <p className="text-sm text-ink-soft">עוד לא שלחת דיווחים.</p>
        ) : (
          <ul className="space-y-2">
            {mine.map((m) => (
              <li key={m.id} className="text-sm">
                <span className="font-semibold text-ink">{TESTER_REPORT_LABELS[m.kind]}</span>
                <span className="text-ink-faint"> · {formatWhen(m.created_at)}{m.page_path ? ` · ${m.page_path}` : ''}</span>
                <p className="line-clamp-3 whitespace-pre-wrap text-ink-soft">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
}
