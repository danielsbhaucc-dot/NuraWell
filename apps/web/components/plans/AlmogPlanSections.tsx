'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui';
import { PlanAccordion } from './PlanAccordion';
import { SectionTabs } from '@/components/shared/SectionTabs';
import { CardsSkeleton } from '@/components/shared/MemberSkeleton';
import { RevealList } from '../shared/RevealList';
import { dispatchOpenAlmogChatWithPrefill } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';

/**
 * Everything Almog manages besides ladder tasks (ported from the old /plans/details):
 * focus mode, proposed steps, active Almog steps (+ difficulty rating), open blockers,
 * scheduled reminders and completed steps. Same APIs as before (/api/v1/almog-assignments, /almog-blockers).
 */
type Assignment = {
  id: string;
  title: string;
  reason: string | null;
  detail: string | null;
  status: 'proposed' | 'active' | 'frozen' | 'completed' | 'dropped';
  schedule: 'one_time' | 'daily' | 'weekly';
  done_count: number;
  last_done_at: string | null;
};
type Reminder = { id: string; kind: 'reminder' | 'followup' | 'check_progress'; title: string; body: string; status: string; fire_at: string };
type Focus = { id: string; status: 'proposed' | 'active' | 'ended' | 'declined'; reason: string | null; ends_at: string | null };
type Blocker = { id: string; description: string; strategy: string | null; status: 'open' | 'improving' | 'resolved' };
type Payload = {
  tables_ready: boolean;
  assignments: Assignment[];
  proposed?: Assignment[];
  completed: Assignment[];
  reminders: Reminder[];
  blockers: Blocker[];
  focus: Focus | null;
};

const SCHEDULE: Record<Assignment['schedule'], string> = { one_time: 'חד-פעמי', daily: 'כל יום', weekly: 'שבועי' };
const REMINDER_KIND: Record<Reminder['kind'], string> = { reminder: 'תזכורת', followup: 'בדיקה קטנה', check_progress: 'מעקב' };

async function post(url: string, body: Record<string, unknown>) {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; needs_rating?: boolean };
  if (!res.ok) throw new Error(json.error ?? 'הפעולה נכשלה');
  return json;
}

function fmt(iso: string) {
  try {
    return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/**
 * The tabs of the plan page: habits (server rendered, passed in), Almog's small steps, and everything else.
 * `children` are the page's own folded cards, `footer` closes the last tab.
 */
export function AlmogPlanSections({ habits, habitCount, children, footer }: { habits: ReactNode; habitCount: number; children?: ReactNode; footer?: ReactNode }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [rateFor, setRateFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/almog-assignments', { credentials: 'include' });
      if (res.ok) {
        const json = (await res.json()) as Payload;
        // only upcoming reminders, soonest first (past-due pending rows cluttered the plan with ~30 lines)
        const cutoff = Date.now() - 60_000;
        json.reminders = (json.reminders ?? [])
          .filter((r) => new Date(r.fire_at).getTime() >= cutoff)
          .sort((a, b) => a.fire_at.localeCompare(b.fire_at));
        setData(json);
      }
    } catch {
      /* section stays hidden */
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'הפעולה נכשלה');
    } finally {
      setBusy(null);
    }
  };
  const act = (body: Record<string, unknown>) => post('/api/v1/almog-assignments', body);
  const blockerAct = (body: Record<string, unknown>) => post('/api/v1/almog-blockers', body);

  const tabs = (steps: ReactNode, stepCount: number, extra: ReactNode) => (
    <SectionTabs
      label="אזורי התוכנית"
      tabs={[
        { id: 'habits', label: 'ההרגלים', count: habitCount, panel: habits },
        ...(steps ? [{ id: 'steps', label: 'צעדים קטנים', count: stepCount, panel: steps }] : []),
        {
          id: 'more',
          label: 'עוד',
          panel: (
            <>
              <section aria-labelledby="plan-more" className="space-y-3">
                <h2 id="plan-more" className="sr-only">
                  עוד בתוכנית
                </h2>
                {extra}
                {children}
              </section>
              {footer}
            </>
          ),
        },
      ]}
    />
  );
  if (!loaded) return tabs(<CardsSkeleton count={2} label="טוען את הצעדים" />, 0, null);
  if (!data?.tables_ready) return tabs(null, 0, null);
  const focus = data.focus && (data.focus.status === 'proposed' || data.focus.status === 'active') ? data.focus : null;
  const proposed = data.proposed ?? [];
  const active = data.assignments.filter((a) => a.status === 'active');
  const blockers = data.blockers.filter((b) => b.status === 'open');
  const reminders = data.reminders.filter((r) => r.status === 'pending').slice(0, 6);
  const hasCore = Boolean(focus || proposed.length || active.length || blockers.length);

  return tabs(
      hasCore ? (
        <section aria-labelledby="almog-plan-title" className="space-y-3">
          <h2 id="almog-plan-title" className="sr-only">צעדים קטנים מסביב להרגלים</h2>
      {error ? (
        <p role="alert" className="text-sm text-energy-700">
          {error}
        </p>
      ) : null}

      {focus ? (
        <PlanCard tone="sky">
          <h3 className="font-display text-base font-black leading-snug text-primary-900">{focus.status === 'proposed' ? 'אלמוג מציע לקחת רגע פוקוס' : 'מצב פוקוס פעיל'}</h3>
          {focus.reason ? <p className="text-sm text-ink-soft">{focus.reason}</p> : null}
          {focus.ends_at ? <p className="text-xs text-primary-800">עד {fmt(focus.ends_at)}</p> : null}
          <div className="mt-1 flex flex-wrap gap-2">
            {focus.status === 'proposed' ? (
              <>
                <Button size="sm" loading={busy === focus.id} onClick={() => run(focus.id, () => act({ action: 'confirm_focus', focus_id: focus.id }))}>
                  כן, בוא נתמקד
                </Button>
                <Button size="sm" variant="ghost" disabled={busy === focus.id} onClick={() => run(focus.id, () => act({ action: 'decline_focus', focus_id: focus.id }))}>
                  לא עכשיו
                </Button>
              </>
            ) : (
              <Button size="sm" variant="secondary" loading={busy === focus.id} onClick={() => run(focus.id, () => act({ action: 'end_focus', focus_id: focus.id }))}>
                לסיים פוקוס
              </Button>
            )}
          </div>
        </PlanCard>
      ) : null}

      {proposed.map((a) => (
        <PlanCard key={a.id} taskId={a.id} tone="amber" kicker="הצעה של אלמוג">
          <h3 className="font-display text-base font-black leading-snug text-primary-900">{a.title}</h3>
          {a.reason ? <p className="text-sm text-ink-soft">{a.reason}</p> : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <Button size="sm" loading={busy === a.id} onClick={() => run(a.id, () => act({ action: 'approve', assignment_id: a.id }))}>
              כן, מתאים לי
            </Button>
            <Button size="sm" variant="ghost" disabled={busy === a.id} onClick={() => run(a.id, () => act({ action: 'decline', assignment_id: a.id }))}>
              לא מתאים לי
            </Button>
          </div>
        </PlanCard>
      ))}

      {active.length ? (
        <div>
        <RevealList limit={3} noun="צעדים">
      {active.map((a) => (
        <PlanCard key={a.id} taskId={a.id} tone="emerald">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-black leading-snug text-primary-900">{a.title}</h3>
            {SCHEDULE[a.schedule] ? <span className="shrink-0 rounded-full bg-primary-500/15 px-2 py-0.5 text-xs text-primary-800">{SCHEDULE[a.schedule]}</span> : null}
          </div>
          {a.detail || a.reason ? <p className="text-sm text-ink-soft">{a.detail || a.reason}</p> : null}
          {a.done_count > 0 ? <p className="text-xs text-primary-800">בוצע {a.done_count} פעמים</p> : null}
          {rateFor === a.id ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="איך היה?">
              <span className="text-sm font-semibold text-primary-900">איך היה?</span>
              {(
                [
                  ['easy', 'קל'],
                  ['ok', 'בסדר'],
                  ['hard', 'קשה'],
                ] as const
              ).map(([rating, label]) => (
                <Button
                  key={rating}
                  size="sm"
                  variant="secondary"
                  disabled={busy === a.id}
                  onClick={() =>
                    run(a.id, async () => {
                      await act({ action: 'rate_difficulty', assignment_id: a.id, rating });
                      setRateFor(null);
                    })
                  }
                >
                  {label}
                </Button>
              ))}
            </div>
          ) : (
            <div className="mt-1 flex flex-wrap gap-2">
              <Button
                size="sm"
                loading={busy === a.id}
                onClick={() =>
                  run(a.id, async () => {
                    const r = await act({ action: 'done', assignment_id: a.id });
                    if (r?.needs_rating) setRateFor(a.id);
                  })
                }
              >
                עשיתי ✓
              </Button>
              <Button size="sm" variant="ghost" disabled={busy === a.id} onClick={() => run(a.id, () => act({ action: 'drop', assignment_id: a.id }))}>
                להוריד
              </Button>
            </div>
          )}
        </PlanCard>
      ))}
        </RevealList>
        </div>
      ) : null}

      {blockers.map((b) => (
        <PlanCard key={b.id} taskId={b.id} tone="rose" kicker="אלמוג כאן בשבילך">
          <p className="font-semibold text-primary-900">{b.description}</p>
          {b.strategy ? <p className="text-sm text-ink-soft">{b.strategy}</p> : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <Button
              size="sm"
              loading={busy === b.id}
              onClick={() =>
                run(b.id, async () => {
                  await blockerAct({ action: 'coach', blocker_id: b.id });
                  dispatchOpenAlmogChatWithPrefill(`בוא נדבר על: ${b.description}`);
                })
              }
            >
              לדבר עם אלמוג
            </Button>
            <Button size="sm" variant="secondary" disabled={busy === b.id} onClick={() => run(b.id, () => blockerAct({ action: 'coach_pivot', blocker_id: b.id }))}>
              צעד קטן יותר
            </Button>
            <Button size="sm" variant="ghost" disabled={busy === b.id} onClick={() => run(b.id, () => blockerAct({ action: 'helped', blocker_id: b.id }))}>
              זה עזר לי
            </Button>
          </div>
        </PlanCard>
      ))}

        </section>
      ) : (
        <p className="member-card rounded-[22px] px-4 py-8 text-center text-sm leading-relaxed text-ink-soft">אין כרגע צעדים קטנים. כשאציע לך צעד חדש, הוא יחכה כאן.</p>
      ),
      (focus ? 1 : 0) + proposed.length + active.length + blockers.length,
        <>
      {reminders.length ? (
        <PlanAccordion icon="⏰" title="תזכורות קרובות" meta={`${reminders.length} מתוזמנות · הקרובה ${fmt(reminders[0]!.fire_at)}`}>
          <ul className="flex flex-col gap-2">
            {reminders.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 member-well rounded-xl px-3 py-2 text-sm text-primary-900">
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-primary-800">{REMINDER_KIND[r.kind] ?? 'תזכורת'}</span>
                  {r.title}
                </span>
                <span className="shrink-0 text-xs font-semibold text-primary-800">{fmt(r.fire_at)}</span>
              </li>
            ))}
          </ul>
        </PlanAccordion>
      ) : null}

      {data.completed.length ? (
        <PlanAccordion icon="🏁" title="צעדים שכבר הושלמו" meta={`${data.completed.length} צעדים`}>
          <ul className="flex flex-col gap-1.5 text-sm text-primary-800">
            {data.completed.map((a) => (
              <li key={a.id}>✓ {a.title}</li>
            ))}
          </ul>
        </PlanAccordion>
      ) : null}
        </>
  );
}

const TONE = {
  emerald: { bar: 'before:from-primary-500 before:to-secondary-300', pill: 'bg-primary-500/15 text-primary-800 ring-primary-200' },
  amber: { bar: 'before:from-accent-400 before:to-energy-300', pill: 'bg-accent-500/20 text-accent-800 ring-accent-200' },
  rose: { bar: 'before:from-coral-400 before:to-coral-300', pill: 'bg-coral-50 text-coral-800 ring-coral-200' },
  sky: { bar: 'before:from-secondary-400 before:to-secondary-300', pill: 'bg-secondary-500/15 text-secondary-800 ring-secondary-200' },
} as const;

/** Same visual language as PlanHabitCard: white card, soft shadow, colored top accent, kicker pill. */
function PlanCard({
  tone,
  kicker,
  taskId,
  children,
}: {
  tone: keyof typeof TONE;
  kicker?: string;
  taskId?: string;
  children: React.ReactNode;
}) {
  const t = TONE[tone];
  return (
    <div
      data-task-id={taskId}
      className={`relative flex scroll-mt-24 flex-col gap-2 overflow-hidden rounded-[22px] member-card p-4 pt-5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-linear-to-l ${t.bar} data-[highlight=true]:ring-4 data-[highlight=true]:ring-primary-300/70`}
    >
      {kicker ? <span className={`w-fit rounded-full px-2 py-0.5 text-xs font-bold ring-1 ${t.pill}`}>{kicker}</span> : null}
      {children}
    </div>
  );
}
