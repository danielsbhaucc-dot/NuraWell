'use client';

import { piiFetch } from '@/lib/platform/access/pii-fetch';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Loader2,
  Repeat,
  Snowflake,
  Sparkles,
} from 'lucide-react';
import { glassCardStyle, glassPanelStyle } from '@/lib/module-api/site-content/components-media-manager-glass-styles';

type Assignment = {
  id: string;
  title: string;
  reason: string | null;
  detail: string | null;
  status: 'active' | 'frozen' | 'completed' | 'dropped';
  schedule: 'one_time' | 'daily' | 'weekly';
  given_at: string;
  due_at: string | null;
  last_done_at: string | null;
  done_count: number;
  source_excerpt: string | null;
};

type Reminder = {
  id: string;
  kind: 'reminder' | 'followup' | 'check_progress';
  title: string;
  body: string;
  status: 'pending' | 'sent' | 'cancelled' | 'skipped';
  fire_at: string;
  sent_at: string | null;
};

type Focus = {
  id: string;
  status: 'proposed' | 'active' | 'ended' | 'declined';
  reason: string | null;
  paused_scope: 'reminders' | 'reminders_and_dim';
  started_at: string | null;
  ends_at: string | null;
  user_confirmed: boolean;
  created_at: string;
};

type Blocker = {
  id: string;
  description: string;
  strategy: string | null;
  status: 'open' | 'improving' | 'resolved';
  identified_at: string;
  last_checked_at: string | null;
  next_check_at: string | null;
  history: { at: string; status: string; note?: string }[] | null;
};

type Payload = {
  tables_ready: boolean;
  cron_hint?: string;
  summary?: {
    active_assignments: number;
    pending_reminders: number;
    open_blockers: number;
    live_focus: number;
  };
  assignments: Assignment[];
  reminders: Reminder[];
  focus: Focus[];
  blockers: Blocker[];
};

const SCHEDULE_LABEL: Record<Assignment['schedule'], string> = {
  one_time: 'חד-פעמי',
  daily: 'יומי',
  weekly: 'שבועי',
};

const ASSIGNMENT_STATUS: Record<Assignment['status'], { label: string; cls: string }> = {
  active: { label: 'פעילה', cls: 'bg-primary-100/90 text-primary-900 border-primary-200/80' },
  frozen: { label: 'מוקפאת', cls: 'bg-secondary-100/90 text-secondary-900 border-secondary-200/80' },
  completed: { label: 'הושלמה', cls: 'bg-secondary-100/90 text-secondary-900 border-secondary-200/80' },
  dropped: { label: 'בוטלה', cls: 'bg-surface/90 text-ink-soft border-hairline/80' },
};

const REMINDER_KIND: Record<Reminder['kind'], string> = {
  reminder: 'תזכורת',
  followup: 'בדיקה',
  check_progress: 'מעקב חסם',
};

const REMINDER_STATUS: Record<Reminder['status'], { label: string; cls: string }> = {
  pending: { label: 'ממתינה', cls: 'bg-accent-100/90 text-accent-950 border-accent-200/80' },
  sent: { label: 'נשלחה', cls: 'bg-primary-100/90 text-primary-900 border-primary-200/80' },
  cancelled: { label: 'בוטלה', cls: 'bg-surface/90 text-ink-soft border-hairline/80' },
  skipped: { label: 'דולגה', cls: 'bg-surface/90 text-ink-soft border-hairline/80' },
};

const FOCUS_STATUS: Record<Focus['status'], { label: string; cls: string }> = {
  proposed: { label: 'הוצעה', cls: 'bg-accent-100/90 text-accent-950 border-accent-200/80' },
  active: { label: 'פעיל', cls: 'bg-primary-100/90 text-primary-900 border-primary-200/80' },
  ended: { label: 'הסתיים', cls: 'bg-surface/90 text-ink-soft border-hairline/80' },
  declined: { label: 'נדחתה', cls: 'bg-surface/90 text-ink-soft border-hairline/80' },
};

const BLOCKER_STATUS: Record<Blocker['status'], { label: string; cls: string }> = {
  open: { label: 'פתוח', cls: 'bg-coral-100/90 text-coral-900 border-coral-200/80' },
  improving: { label: 'משתפר', cls: 'bg-accent-100/90 text-accent-950 border-accent-200/80' },
  resolved: { label: 'נפתר', cls: 'bg-primary-100/90 text-primary-900 border-primary-200/80' },
};

function fmt(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('he-IL', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function Pill({ label, cls }: { label: string; cls: string }) {
  return (
    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${cls}`}>{label}</span>
  );
}

export function AlmogCommitmentsPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await piiFetch(`/api/v1/admin/users/${userId}/almog`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const json = (await res.json()) as Payload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'שגיאה');
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאת טעינה');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const total =
    (data?.assignments.length ?? 0) +
    (data?.reminders.length ?? 0) +
    (data?.focus.length ?? 0) +
    (data?.blockers.length ?? 0);

  return (
    <section className="rounded-2xl overflow-hidden" style={glassPanelStyle}>
      <header className="flex items-start justify-between gap-3 px-4 py-3 border-b border-hairline">
        <div className="flex items-center gap-2">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-primary-800"
            style={glassCardStyle}
          >
            <Sparkles className="w-5 h-5" aria-hidden />
          </div>
          <div>
            <h3 className="text-sm font-black text-ink">התחייבויות אלמוג</h3>
            <p className="text-xs text-ink-soft/90 leading-relaxed">
              משימות אישיות, תזכורות, מצב פוקוס וחסמים שאלמוג סיכם עם המשתמש
            </p>
          </div>
        </div>
        {!loading && total > 0 ? (
          <span className="shrink-0 rounded-lg bg-background-card/40 px-2 py-1 text-[10px] font-bold text-primary-900 border border-hairline">
            {total} פריטים
          </span>
        ) : null}
      </header>

      <div className="p-4">
        {loading ? (
          <p className="flex justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
          </p>
        ) : error ? (
          <p className="text-sm text-coral-800 text-center py-6">{error}</p>
        ) : !data?.tables_ready ? (
          <div className="text-sm text-ink-soft text-center py-6 space-y-2">
            <p>טבלאות ההתחייבויות עדיין לא קיימות ב-DB (הרץ את מיגרציה 000048).</p>
            {data?.cron_hint ? <p className="text-xs text-ink-faint">{data.cron_hint}</p> : null}
          </div>
        ) : total === 0 ? (
          <p className="text-sm text-ink-faint text-center py-6">
            אלמוג עדיין לא סיכם עם המשתמש משימות, תזכורות או חסמים.
          </p>
        ) : (
          <div className="space-y-5">
            {data.summary ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <SummaryPill label="משימות פעילות" value={data.summary.active_assignments} />
                <SummaryPill label="תזכורות ממתינות" value={data.summary.pending_reminders} />
                <SummaryPill label="חסמים פתוחים" value={data.summary.open_blockers} />
                <SummaryPill label="פוקוס חי" value={data.summary.live_focus} />
              </div>
            ) : null}

            {/* מצב פוקוס */}
            {data.focus.length > 0 ? (
              <Group icon={Snowflake} title="מצבי פוקוס" tint="text-secondary-800">
                {data.focus.map((f) => (
                  <li key={f.id} className="rounded-xl px-3 py-2.5" style={glassCardStyle}>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <Pill {...FOCUS_STATUS[f.status]} />
                      <span className="text-[10px] text-ink-faint">
                        {f.paused_scope === 'reminders_and_dim' ? 'עצירה + עמעום' : 'עצירת תזכורות'}
                      </span>
                      {f.user_confirmed ? (
                        <span className="text-[10px] font-bold text-primary-800">אושר ע״י המשתמש</span>
                      ) : null}
                    </div>
                    {f.reason ? <p className="text-sm text-ink">{f.reason}</p> : null}
                    <p className="text-[10px] text-ink-faint mt-1">
                      נוצר {fmt(f.created_at)} · עד {fmt(f.ends_at)}
                    </p>
                  </li>
                ))}
              </Group>
            ) : null}

            {/* משימות אישיות */}
            {data.assignments.length > 0 ? (
              <Group icon={Sparkles} title="משימות אישיות" tint="text-primary-800">
                {data.assignments.map((a) => (
                  <li key={a.id} className="rounded-xl px-3 py-2.5" style={glassCardStyle}>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <Pill {...ASSIGNMENT_STATUS[a.status]} />
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-ink-soft">
                        {a.schedule === 'one_time' ? (
                          <Sparkles className="w-3 h-3" />
                        ) : (
                          <Repeat className="w-3 h-3" />
                        )}
                        {SCHEDULE_LABEL[a.schedule]}
                      </span>
                      {a.done_count > 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-primary-800">
                          <CheckCircle2 className="w-3 h-3" />
                          בוצע {a.done_count}×
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm font-bold text-ink leading-relaxed">{a.title}</p>
                    {a.reason ? (
                      <p className="text-xs text-ink-soft mt-0.5">למה: {a.reason}</p>
                    ) : null}
                    {a.detail ? <p className="text-xs text-ink-faint mt-0.5">{a.detail}</p> : null}
                    <p className="text-[10px] text-ink-faint mt-1">
                      ניתנה {fmt(a.given_at)}
                      {a.last_done_at ? ` · בוצע לאחרונה ${fmt(a.last_done_at)}` : ''}
                    </p>
                  </li>
                ))}
              </Group>
            ) : null}

            {/* חסמים */}
            {data.blockers.length > 0 ? (
              <Group icon={AlertTriangle} title="חסמים במעקב" tint="text-coral-800">
                {data.blockers.map((b) => (
                  <li key={b.id} className="rounded-xl px-3 py-2.5" style={glassCardStyle}>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <Pill {...BLOCKER_STATUS[b.status]} />
                    </div>
                    <p className="text-sm font-bold text-ink leading-relaxed">{b.description}</p>
                    {b.strategy ? (
                      <p className="text-xs text-ink-soft mt-0.5">דרך להתגבר: {b.strategy}</p>
                    ) : null}
                    {Array.isArray(b.history) && b.history.length > 0 ? (
                      <ul className="mt-2 space-y-1 border-s-2 border-coral-200/70 ps-2">
                        {b.history
                          .filter((h) => h && (h.note || h.status))
                          .slice(-5)
                          .reverse()
                          .map((h, i) => (
                            <li key={i} className="text-[11px] text-ink-soft">
                              <span className="text-ink-faint">{fmt(h.at)}: </span>
                              {h.note ?? h.status}
                            </li>
                          ))}
                      </ul>
                    ) : null}
                    <p className="text-[10px] text-ink-faint mt-1">
                      זוהה {fmt(b.identified_at)}
                      {b.last_checked_at ? ` · נבדק ${fmt(b.last_checked_at)}` : ''}
                      {b.next_check_at ? ` · בדיקה הבאה ${fmt(b.next_check_at)}` : ''}
                    </p>
                  </li>
                ))}
              </Group>
            ) : null}

            {/* תזכורות מתוזמנות */}
            {data.reminders.length > 0 ? (
              <Group icon={Bell} title="תזכורות מתוזמנות" tint="text-accent-800">
                {data.reminders.map((r) => (
                  <li key={r.id} className="rounded-xl px-3 py-2.5" style={glassCardStyle}>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <Pill {...REMINDER_STATUS[r.status]} />
                      <span className="text-[10px] font-bold text-ink-soft">
                        {REMINDER_KIND[r.kind]}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-ink-faint">
                        <Clock className="w-3 h-3" />
                        {fmt(r.fire_at)}
                      </span>
                    </div>
                    <p className="text-sm text-ink leading-relaxed">{r.body}</p>
                    {r.sent_at ? (
                      <p className="text-[10px] text-ink-faint mt-1">נשלחה {fmt(r.sent_at)}</p>
                    ) : null}
                  </li>
                ))}
              </Group>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

function SummaryPill({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl px-2.5 py-2 text-center" style={glassCardStyle}>
      <p className="text-lg font-black text-ink">{value}</p>
      <p className="text-[10px] font-bold text-ink-faint">{label}</p>
    </div>
  );
}

function Group({
  icon: Icon,
  title,
  tint,
  children,
}: {
  icon: typeof Sparkles;
  title: string;
  tint: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-ink-faint">
        <Icon className={`w-3.5 h-3.5 ${tint}`} aria-hidden />
        {title}
      </p>
      <ul className="space-y-2">{children}</ul>
    </div>
  );
}
