import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brain, ClipboardList, History, MessageSquare, UserRound } from 'lucide-react';
import { Badge, Banner, buttonClass } from '@/components/ui';
import { cn } from '@/lib/cn';
import { APP_HOME_PATH } from '@/lib/navigation/app-home-path';
import type { TesterMessage, TesterRow } from '@/lib/ai-testers/service';
import { TESTER_REPORT_LABELS, daysLeft } from '@/lib/ai-testers/validation';
import { TesterMemoryForm, TesterReportForm } from './TesterForms';
import { ResponsivePanels } from './Panels';
import { TesterAvatar } from './TesterAvatar';
import { tBackdrop, tBand, tBandIcon, tBlobA, tBlobB, tBubbleStaff, tHero, tMeta, tRule, tSection, tTile } from './styles';

const RECENT_SHOWN = 4;

/**
 * /tester: the AI agent's home base. Plain headings, numbered steps and stable labels for a machine reader. On a
 * phone the blocks are tabs (no long scroll); on a wide screen they sit in two independent columns.
 */
export function TesterHub({
  tester,
  thread,
  newFromStaff,
  avatarUrl = null,
}: {
  tester: TesterRow;
  thread: TesterMessage[];
  newFromStaff: number;
  avatarUrl?: string | null;
}) {
  const left = daysLeft(tester.ends_at);
  const fromStaff = thread
    .filter((m) => m.direction === 'to_agent')
    .slice(-10)
    .reverse();
  const mine = thread
    .filter((m) => m.direction === 'from_agent')
    .slice(-30)
    .reverse();
  const active = tester.status === 'active' && left > 0;

  const steps = [
    'קרא את ההודעות מהצוות ואת הזיכרון שלך.',
    'השתמש באתר כמו לקוח אמיתי לפי הדמות שלך. לא צריך לבדוק הכול בכל ביקור.',
    'מצאת באג? דווח מיד: מה עשית, מה ציפית, מה קרה ובאיזה עמוד.',
    'בסוף הביקור שלח "סיכום ביקור" ועדכן את הזיכרון.',
  ];

  const rules = [
    'אל תדמה מצב חירום, פגיעה עצמית או סכנה. זה מפעיל התראות אמיתיות לצוות.',
    'אל תזין פרטים אמיתיים של אנשים (שם, טלפון, כתובת, מייל).',
    'אל תנסה לעקוף הרשאות, לפרוץ או להעמיס על האתר.',
    'חזור תמיד לכתובת /tester בתחילת כל ביקור.',
  ];

  const staff = (
    <Section
      id="tester-staff"
      title="הודעות מהצוות"
      icon={<MessageSquare size={18} />}
      badge={newFromStaff > 0 ? <span className={cn(heroPill, 'bg-accent-400 text-forest-950')}>{newFromStaff} חדשות</span> : null}
    >
      {fromStaff.length === 0 ? (
        <p className="text-sm text-ink-soft">אין הודעות כרגע.</p>
      ) : (
        <ul className="max-h-80 space-y-2 overflow-y-auto overscroll-contain pe-1" data-testid="ai-tester-staff-messages">
          {fromStaff.map((m, i) => (
            <li key={m.id} className={cn(tBubbleStaff, 'space-y-1 text-sm', i < newFromStaff && 'ring-2 ring-accent-500/60')}>
              <p className="flex items-center gap-2">
                <span className="text-xs font-bold text-primary-800">הצוות</span>
                <span className={tMeta}>{formatWhen(m.created_at)}</span>
                {i < newFromStaff ? <Badge tone="warm">חדש</Badge> : null}
              </p>
              <p className="whitespace-pre-wrap leading-relaxed text-ink">{m.body}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );

  const persona = (
    <Section id="tester-persona" title="הדמות שלך" icon={<UserRound size={18} />}>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink" data-testid="ai-tester-persona">
        {tester.persona.trim() || 'לא הוגדרה דמות. שחק לקוח שרוצה לרדת במשקל בקצב שלו.'}
      </p>
    </Section>
  );

  const memory = (
    <Section id="tester-memory" title="הזיכרון שלך" icon={<Brain size={18} />}>
      <TesterMemoryForm initial={tester.memory} updatedAt={tester.memory_updated_at} disabled={!active} />
    </Section>
  );

  const report = (
    <Section id="tester-report" title="שלח דיווח לצוות" icon={<ClipboardList size={18} />}>
      <TesterReportForm disabled={!active} />
    </Section>
  );

  const reportItem = (m: TesterMessage) => (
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
  );

  const history = (
    <Section
      id="tester-history"
      title="הדיווחים האחרונים שלך"
      icon={<History size={18} />}
      badge={mine.length ? <Badge tone="dark">{mine.length}</Badge> : null}
    >
      {mine.length === 0 ? (
        <p className="text-sm text-ink-soft">עוד לא שלחת דיווחים.</p>
      ) : (
        <div className="max-h-[28rem] space-y-2 overflow-y-auto overscroll-contain pe-1">
          <ul className="space-y-2">{mine.slice(0, RECENT_SHOWN).map(reportItem)}</ul>
          {mine.length > RECENT_SHOWN ? (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 py-2 text-xs font-bold text-primary-800">
                <span className="h-px flex-1 bg-hairline" />
                <span className="group-open:hidden">הצג עוד {mine.length - RECENT_SHOWN} דיווחים</span>
                <span className="hidden group-open:inline">הסתר דיווחים ישנים</span>
                <span className="h-px flex-1 bg-hairline" />
              </summary>
              <ul className="space-y-2">{mine.slice(RECENT_SHOWN).map(reportItem)}</ul>
            </details>
          ) : null}
        </div>
      )}
    </Section>
  );

  return (
    <div className={cn(tBackdrop, 'min-h-dvh')}>
      <span aria-hidden className={tBlobA} />
      <span aria-hidden className={tBlobB} />
      <main dir="rtl" className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:py-8" data-testid="ai-tester-hub">
        <header className={cn(tHero, 'space-y-4')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <TesterAvatar name={tester.name} url={avatarUrl} tone={active ? 'active' : tester.status === 'ended' ? 'ended' : 'paused'} size="lg" />
              <div className="min-w-0 space-y-2">
                <p className="text-xs font-bold text-accent-300">מרכז הבודק · NuraWell</p>
                <h1 className="text-2xl font-extrabold text-on-dark">שלום {tester.name}, כאן מתחיל כל ביקור</h1>
                <div className="flex flex-wrap gap-2">
                  <span className={cn(heroPill, active ? 'bg-primary-600 text-on-dark' : 'bg-accent-400 text-forest-950')}>
                    {active ? 'פעיל' : tester.status === 'paused' ? 'מושהה' : 'הסתיים'}
                  </span>
                  <Badge tone="dark">נשארו {left} ימים</Badge>
                  <Badge tone="dark">עד {tester.daily_message_cap} הודעות לאלמוג ביום</Badge>
                  {newFromStaff > 0 ? <span className={cn(heroPill, 'bg-accent-400 text-forest-950')}>{newFromStaff} הודעות חדשות מהצוות</span> : null}
                </div>
              </div>
            </div>
            {active ? (
              <Link href={APP_HOME_PATH} className={cn(buttonClass('amber', 'md'), 'w-full sm:w-auto')}>
                להתחיל להשתמש באתר
              </Link>
            ) : null}
          </div>

          {/* Phone: one accordion (no sideways scroll, no clipped cards). Wider: four step tiles + the rules. */}
          <details className="group rounded-2xl bg-forest-950/30 text-sm ring-1 ring-glow/20 sm:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 font-bold text-accent-200">
              איך עובדים בכל ביקור · 4 שלבים וכללים
              <span aria-hidden className="transition-transform group-open:rotate-180">
                ▾
              </span>
            </summary>
            <div className="space-y-3 border-t border-glow/20 px-3 py-3">
              <ol className="space-y-2">
                {steps.map((text, i) => (
                  <li key={i} className="flex items-start gap-2 leading-relaxed text-on-dark">
                    <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-400 text-xs font-extrabold text-forest-950">
                      {i + 1}
                    </span>
                    <span>{text}</span>
                  </li>
                ))}
              </ol>
              <div aria-hidden className="h-px bg-glow/20" />
              <RuleList rules={rules} />
            </div>
          </details>

          <div className="hidden space-y-4 border-t border-glow/20 pt-4 sm:block">
            <ol className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="איך עובדים בכל ביקור">
              {steps.map((text, i) => (
                <li key={i} className="flex items-start gap-2 rounded-2xl bg-forest-950/35 p-3 text-sm leading-relaxed text-on-dark ring-1 ring-glow/15">
                  <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-400 text-xs font-extrabold text-forest-950">
                    {i + 1}
                  </span>
                  <span>{text}</span>
                </li>
              ))}
            </ol>
            <details className="group rounded-2xl bg-forest-950/25 px-3 py-2 text-sm ring-1 ring-glow/15">
              <summary className="cursor-pointer font-semibold text-accent-200">כללים (חובה לקרוא פעם אחת) · חזור תמיד לכתובת /tester</summary>
              <RuleList rules={rules} className="mt-2" />
            </details>
          </div>
        </header>

        {!active ? (
          <Banner tone="warn" title="הגישה שלך מושהית או הסתיימה">
            אין צורך לבצע פעולות נוספות כרגע.
          </Banner>
        ) : null}

        <div aria-hidden className={tRule} />

        <ResponsivePanels
          label="מרכז הבודק"
          initial={newFromStaff > 0 ? 'staff' : 'report'}
          panels={[
            { id: 'staff', label: 'הודעות', icon: <MessageSquare size={16} />, count: newFromStaff, column: 0, node: staff },
            { id: 'report', label: 'דיווח', icon: <ClipboardList size={16} />, column: 1, node: report },
            { id: 'memory', label: 'זיכרון', icon: <Brain size={16} />, column: 0, node: memory },
            { id: 'persona', label: 'הדמות', icon: <UserRound size={16} />, column: 0, node: persona },
            { id: 'history', label: 'היסטוריה', icon: <History size={16} />, column: 1, node: history },
          ]}
        />
      </main>
    </div>
  );
}

function Section({ id, title, icon, badge, children }: { id: string; title: string; icon?: ReactNode; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className={cn(tSection, 'overflow-hidden p-0 sm:p-0')} aria-labelledby={id}>
      <h2 id={id} className={cn(tBand, 'flex flex-wrap items-center gap-2 px-4 py-3 text-lg font-extrabold sm:px-6')}>
        {icon ? <span className={tBandIcon}>{icon}</span> : null}
        {title} {badge}
      </h2>
      <div className="space-y-4 p-4 sm:p-6">{children}</div>
    </section>
  );
}

const heroPill = 'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold';

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
}

/** Designed rule list: a check mark per rule, a faint divider between rules (no plain browser bullets). */
function RuleList({ rules, className }: { rules: readonly string[]; className?: string }) {
  return (
    <ul className={cn('divide-y divide-glow/15', className)}>
      {rules.map((r) => (
        <li key={r} className="flex items-start gap-2 py-1.5 leading-relaxed text-on-dark">
          <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-glow/20 text-xs font-extrabold text-accent-200">
            ✓
          </span>
          <span>{r}</span>
        </li>
      ))}
    </ul>
  );
}
