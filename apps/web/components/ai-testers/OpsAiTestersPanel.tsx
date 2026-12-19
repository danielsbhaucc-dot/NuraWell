'use client';

import { useCallback, useEffect, useState, useTransition, type ReactNode } from 'react';
import { Bot, Brain, CalendarPlus, ChevronDown, Copy, Link2, MessageSquare, Pause, Play, Plus, RefreshCw, Send, Settings2, Square } from 'lucide-react';
import { Badge, Banner, Button } from '@/components/ui';
import { confirmDialog } from '@/components/shared/dialogs';
import { cn } from '@/lib/cn';
import type { TesterMessage, TesterRow, TesterSummary } from '@/lib/ai-testers/service';
import { TESTER_REPORT_LABELS, daysLeft } from '@/lib/ai-testers/validation';
import { scheduledTaskPrompt } from '@/lib/ai-testers/prompt';
import {
  tBubbleAgent,
  tBubbleStaff,
  tDivider,
  tField,
  tH2,
  tH3,
  tMeta,
  tSection,
  tCard,
  tStat,
  tTabs,
  tTile,
  tToneAvatar,
  tToneBar,
  tToneStrip,
  type TesterTone,
  tBackdrop,
  tBlobA,
  tBlobB,
} from './styles';

type Notice = { tone: 'success' | 'danger' | 'warn'; text: string } | null;
type Issued = { name: string; url: string; days: number } | null;
type Act = (id: string, body: Record<string, unknown>, done: string) => void;

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('he-IL', {
        timeZone: 'Asia/Jerusalem',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : 'עוד לא';
const ago = (iso: string | null) => {
  if (!iso) return 'עוד לא';
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
  return h < 1 ? 'עכשיו' : h < 24 ? `לפני ${h} שע׳` : `לפני ${Math.floor(h / 24)} ימים`;
};
const usd = (n: number | null) => (n == null ? '—' : `$${n.toFixed(2)}`);

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, {
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      ...init,
    });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, error: j.error ?? 'הפעולה נכשלה.' };
  } catch {
    return { ok: false, error: 'אין חיבור. נסו שוב.' };
  }
}

async function confirmThen(opts: Parameters<typeof confirmDialog>[0], then: () => void) {
  if (await confirmDialog(opts)) then();
}

/** Ops → סוכני AI: open access for AI agents that play customers, watch them, talk to them, stop them. */
export function OpsAiTestersPanel() {
  const [testers, setTesters] = useState<TesterSummary[] | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [issued, setIssued] = useState<Issued>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = useCallback(async () => {
    const r = await api<{ testers: TesterSummary[] }>('/api/v1/ops/ai-testers');
    if (r.ok) setTesters(r.data.testers);
    else setNotice({ tone: 'danger', text: r.error });
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const act: Act = (id, body, done) =>
    start(async () => {
      const r = await api<{ url?: string }>(`/api/v1/ops/ai-testers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      if (!r.ok) return setNotice({ tone: 'danger', text: r.error });
      const t = testers?.find((x) => x.id === id);
      if (r.data.url && t)
        setIssued({
          name: t.name,
          url: r.data.url,
          days: Math.max(1, daysLeft(t.ends_at)),
        });
      setNotice({ tone: 'success', text: done });
      await load();
    });

  const pauseAll = () =>
    confirmThen(
      {
        title: 'להשהות את כל הסוכנים?',
        message: 'כולם ינותקו עכשיו. אפשר להחזיר כל סוכן בנפרד.',
        danger: true,
        confirmLabel: 'השהה הכול',
      },
      () =>
        start(async () => {
          const r = await api<{ paused: number }>('/api/v1/ops/ai-testers/pause-all', { method: 'POST' });
          setNotice(r.ok ? { tone: 'warn', text: `הושהו ${r.data.paused} סוכנים.` } : { tone: 'danger', text: r.error });
          await load();
        }),
    );

  const list = testers ?? [];
  const active = list.filter((t) => t.status === 'active').length;
  const unread = list.reduce((n, t) => n + t.unread_reports, 0);

  return (
    <div className={cn(tBackdrop, 'space-y-6 rounded-[32px] p-3 sm:p-5')}>
      <span aria-hidden className={tBlobA} />
      <span aria-hidden className={tBlobB} />
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
      {issued ? <IssuedLink issued={issued} onClose={() => setIssued(null)} /> : null}

      <section className={cn(tSection, 'space-y-4')} aria-labelledby="ai-testers-list">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <h2 id="ai-testers-list" className={cn(tH2, 'text-xl')}>
              הסוכנים
            </h2>
            <div className="flex flex-wrap gap-2">
              <Badge tone="soft">{list.length} סוכנים</Badge>
              <Badge tone="brand">{active} פעילים</Badge>
              {unread > 0 ? <Badge tone="warm">{unread} דיווחים חדשים</Badge> : <Badge tone="soft">אין דיווחים חדשים</Badge>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
              <Plus size={16} /> סוכן חדש
            </Button>
            <Button size="sm" variant="soft" onClick={() => void load()} aria-label="רענון">
              <RefreshCw size={16} />
            </Button>
            <Button size="sm" variant="danger" onClick={() => void pauseAll()} disabled={pending || active === 0}>
              <Square size={16} /> השהה את כולם
            </Button>
          </div>
        </div>

        {creating ? (
          <div className={cn(tDivider, 'pt-4')}>
            <CreateTester
              onCreated={async (t, url, days) => {
                setIssued({ name: t.name, url, days });
                setCreating(false);
                setNotice({
                  tone: 'success',
                  text: `הגישה ל-${t.name} נפתחה.`,
                });
                await load();
              }}
              onError={(text) => setNotice({ tone: 'danger', text })}
            />
          </div>
        ) : null}

        <div className={cn(tDivider, 'pt-4')}>
          {testers === null ? (
            <p className="text-sm text-ink-soft">טוען…</p>
          ) : list.length === 0 ? (
            <p className="text-sm text-ink-soft">עוד אין סוכנים. לחצו על &quot;סוכן חדש&quot; כדי לפתוח גישה לסוכן הראשון.</p>
          ) : (
            <ul className="space-y-4">
              {list.map((t) => (
                <TesterCard
                  key={t.id}
                  t={t}
                  open={openId === t.id}
                  busy={pending}
                  onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                  onAct={act}
                  onChanged={load}
                />
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function CreateTester({ onCreated, onError }: { onCreated: (t: TesterRow, url: string, days: number) => Promise<void>; onError: (e: string) => void }) {
  const [name, setName] = useState('');
  const [persona, setPersona] = useState('');
  const [days, setDays] = useState(30);
  const [cap, setCap] = useState(40);
  const [budget, setBudget] = useState(3);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      const r = await api<{ tester: TesterRow; url: string }>('/api/v1/ops/ai-testers', {
        method: 'POST',
        body: JSON.stringify({
          name,
          persona,
          days,
          daily_message_cap: cap,
          monthly_budget_usd: budget,
        }),
      });
      if (!r.ok) return onError(r.error);
      await onCreated(r.data.tester, r.data.url, days);
    });
  return (
    <div className="space-y-5" aria-labelledby="ai-testers-create">
      <div className="space-y-1">
        <h3 id="ai-testers-create" className={cn(tH3, 'flex items-center gap-2 text-base')}>
          <Bot size={18} /> פתיחת גישה לסוכן
        </h3>
        <p className="text-sm text-ink-soft">לכל סוכן נוצר חשבון לקוח נפרד וקישור אישי. בלי סיסמה, בלי אימות מייל, ואף מייל לא נשלח לחשבון.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="שם הסוכן">
          <input className={tField} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Grok" />
        </Field>
        <Field label="תקופה (ימים)">
          <input className={tField} type="number" min={1} max={180} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </Field>
      </div>

      <Field label="הדמות" hint="מי הלקוח שהסוכן משחק: גיל, מצב, מטרה, קשיים.">
        <textarea
          className={cn(tField, 'min-h-24')}
          value={persona}
          onChange={(e) => setPersona(e.target.value)}
          maxLength={4000}
          placeholder="אישה בת 42, אמא לשלושה, עובדת במשמרות. רוצה לרדת 8 ק״ג. מתקשה בנשנושי לילה ומתייאשת מהר."
        />
      </Field>

      <div className={cn(tDivider, 'grid gap-4 pt-4 sm:grid-cols-2')}>
        <Field label="תקרת הודעות לאלמוג ביום">
          <input className={tField} type="number" min={1} max={500} value={cap} onChange={(e) => setCap(Number(e.target.value))} />
        </Field>
        <Field label="תקרת עלות AI לחודש ($)">
          <input className={tField} type="number" min={0.5} max={200} step={0.5} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
        </Field>
      </div>

      <Button onClick={submit} loading={pending} disabled={!name.trim()}>
        פתח גישה
      </Button>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold text-ink">{label}</span>
      {hint ? <span className={cn(tMeta, 'block')}>{hint}</span> : null}
      {children}
    </label>
  );
}

function IssuedLink({ issued, onClose }: { issued: NonNullable<Issued>; onClose: () => void }) {
  const prompt = scheduledTaskPrompt(issued);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  };
  return (
    <section className={cn(tSection, 'space-y-4 ring-2 ring-accent-500/50')} aria-labelledby="ai-testers-issued">
      <h2 id="ai-testers-issued" className={tH2}>
        הקישור של {issued.name}
      </h2>
      <Banner tone="warn" title="הקישור מוצג פעם אחת בלבד">
        העתיקו אותו עכשיו. אם הוא אבד, הנפיקו קישור חדש מכרטיס הסוכן (הישן יבוטל).
      </Banner>
      <p dir="ltr" className={cn(tTile, 'break-all font-mono text-sm text-ink')}>
        {issued.url}
      </p>
      <div className={cn(tDivider, 'space-y-2 pt-4')}>
        <h3 className={tH3}>הנחיה מוכנה למשימה המתוזמנת של הסוכן</h3>
        <pre className={cn(tTile, 'max-h-64 overflow-auto whitespace-pre-wrap text-sm text-ink')}>{prompt}</pre>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void copy(prompt, 'prompt')}>
          <Copy size={16} /> {copied === 'prompt' ? 'ההנחיה הועתקה' : 'העתק הנחיה'}
        </Button>
        <Button size="sm" variant="soft" onClick={() => void copy(issued.url, 'url')}>
          <Link2 size={16} /> {copied === 'url' ? 'הקישור הועתק' : 'העתק קישור בלבד'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          סגור
        </Button>
      </div>
    </section>
  );
}

function toneOf(t: TesterSummary): TesterTone {
  if (t.status === 'ended') return 'ended';
  if (t.status === 'paused' || daysLeft(t.ends_at) === 0) return 'paused';
  return 'active';
}

function statusBadge(t: TesterSummary) {
  if (t.status === 'ended') return <Badge tone="dark">הסתיים</Badge>;
  if (t.status === 'paused') return <Badge tone="warm">מושהה</Badge>;
  if (daysLeft(t.ends_at) === 0) return <Badge tone="warm">התקופה נגמרה</Badge>;
  return <Badge tone="brand">פעיל</Badge>;
}

/** A tile with one big number; with `of`, a meter that turns amber at 75% and red at 100%. */
function Stat({ label, value, sub, used, of }: { label: string; value: string; sub?: string; used?: number; of?: number }) {
  const pct = used != null && of ? Math.min(100, Math.round((used / of) * 100)) : null;
  const bar = pct == null ? null : pct >= 100 ? tToneBar.over : pct >= 75 ? tToneBar.warn : tToneBar.ok;
  return (
    <div className={cn(tStat, 'space-y-1')}>
      <p className="text-xs font-bold text-ink-soft">{label}</p>
      <p className="text-xl font-extrabold leading-tight text-primary-900">{value}</p>
      {pct != null && bar ? (
        <div
          className="h-1.5 overflow-hidden rounded-full bg-primary-500/12 ring-1 ring-primary-500/20"
          role="meter"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={label}
        >
          <div className={cn('h-full rounded-full', bar)} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {sub ? <p className={tMeta}>{sub}</p> : null}
    </div>
  );
}

function TesterCard({
  t,
  open,
  busy,
  onToggle,
  onAct,
  onChanged,
}: {
  t: TesterSummary;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAct: Act;
  onChanged: () => Promise<void>;
}) {
  const tone = toneOf(t);
  const left = daysLeft(t.ends_at);
  return (
    <li className={cn(tCard, 'space-y-4', tToneStrip[tone])}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className={cn('grid size-12 shrink-0 place-items-center rounded-2xl text-xl font-extrabold', tToneAvatar[tone])}>
            {t.name.trim().charAt(0).toUpperCase() || <Bot size={20} />}
          </span>
          <div className="min-w-0 space-y-0.5">
            <h3 className="truncate text-xl font-extrabold text-ink">{t.name}</h3>
            <p className={tMeta}>
              {t.total_reports} דיווחים · {t.link?.claim_count ?? 0} כניסות · נוצר {when(t.created_at)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {statusBadge(t)}
          {t.unread_reports > 0 ? <Badge tone="warm">{t.unread_reports} חדשים</Badge> : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="נשארו" value={`${left} ימים`} sub={`עד ${new Date(t.ends_at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' })}`} />
        <Stat label="כניסה אחרונה" value={ago(t.link?.last_claimed_at ?? null)} sub={when(t.link?.last_claimed_at ?? null)} />
        <Stat label="הודעות לאלמוג היום" value={`${t.messages_today} / ${t.daily_message_cap}`} used={t.messages_today} of={t.daily_message_cap} />
        <Stat
          label="עלות החודש"
          value={usd(t.spend_month_usd)}
          sub={`מתוך ${usd(t.monthly_budget_usd)}`}
          used={t.spend_month_usd ?? 0}
          of={t.monthly_budget_usd}
        />
      </div>

      <div className={cn(tDivider, 'flex flex-wrap items-center gap-2 pt-4')}>
        <Button size="sm" variant="dark" onClick={onToggle} aria-expanded={open}>
          <MessageSquare size={16} /> {open ? 'סגור פרטים' : 'שיחה, זיכרון והגדרות'}
          <ChevronDown size={16} className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
        {t.status === 'active' ? (
          <Button size="sm" variant="amber" disabled={busy} onClick={() => onAct(t.id, { action: 'pause' }, `${t.name} הושהה ונותק.`)}>
            <Pause size={16} /> השהה
          </Button>
        ) : null}
        {t.status === 'paused' ? (
          <Button size="sm" disabled={busy} onClick={() => onAct(t.id, { action: 'resume' }, `${t.name} חזר לפעול.`)}>
            <Play size={16} /> המשך
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="soft"
          disabled={busy}
          onClick={() =>
            void confirmThen(
              {
                title: 'להנפיק קישור חדש?',
                message: 'הקישור הקודם יבוטל והסוכן ינותק.',
                confirmLabel: 'הנפק',
              },
              () => onAct(t.id, { action: 'new_link' }, 'הונפק קישור חדש.'),
            )
          }
        >
          <Link2 size={16} /> קישור חדש
        </Button>
        {t.status !== 'ended' ? (
          <Button
            size="sm"
            variant="ghost"
            className="ms-auto text-energy-700"
            disabled={busy}
            onClick={() =>
              void confirmThen(
                {
                  title: `לסיים את ${t.name}?`,
                  message: 'הקישור יבוטל והסוכן ינותק. הדיווחים והחשבון נשמרים.',
                  danger: true,
                  confirmLabel: 'סיים',
                },
                () => onAct(t.id, { action: 'end' }, `${t.name} הסתיים.`),
              )
            }
          >
            <Square size={16} /> סיים סוכן
          </Button>
        ) : null}
      </div>

      {open ? <TesterDetail tester={t} onChanged={onChanged} onAct={onAct} busy={busy} /> : null}
    </li>
  );
}

type Tab = 'chat' | 'memory' | 'settings';

function TesterDetail({ tester, onChanged, onAct, busy }: { tester: TesterSummary; onChanged: () => Promise<void>; onAct: Act; busy: boolean }) {
  const [tab, setTab] = useState<Tab>('chat');
  const [thread, setThread] = useState<TesterMessage[] | null>(null);
  const [memory, setMemory] = useState('');
  const [draft, setDraft] = useState('');
  const [persona, setPersona] = useState(tester.persona);
  const [cap, setCap] = useState(tester.daily_message_cap);
  const [budget, setBudget] = useState(tester.monthly_budget_usd);
  const [extend, setExtend] = useState(14);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = useCallback(async () => {
    const r = await api<{ tester: TesterRow; thread: TesterMessage[] }>(`/api/v1/ops/ai-testers/${tester.id}`);
    if (!r.ok) return setErr(r.error);
    setThread(r.data.thread);
    setMemory(r.data.tester.memory);
  }, [tester.id]);

  useEffect(() => {
    void load();
    if (tester.unread_reports > 0) {
      void api(`/api/v1/ops/ai-testers/${tester.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'mark_read' }),
      }).then(() => onChanged());
    }
    // mark read once per open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tester.id]);

  const send = () =>
    start(async () => {
      if (!draft.trim()) return setErr('כתבו הודעה לפני השליחה.');
      const r = await api(`/api/v1/ops/ai-testers/${tester.id}`, {
        method: 'POST',
        body: JSON.stringify({ body: draft }),
      });
      if (!r.ok) return setErr(r.error);
      setErr(null);
      setDraft('');
      await load();
    });

  const tabs: Array<{ id: Tab; label: string; icon: ReactNode }> = [
    {
      id: 'chat',
      label: `שיחה${thread ? ` (${thread.length})` : ''}`,
      icon: <MessageSquare size={16} />,
    },
    { id: 'memory', label: 'זיכרון', icon: <Brain size={16} /> },
    { id: 'settings', label: 'הגדרות', icon: <Settings2 size={16} /> },
  ];

  return (
    <div className={cn(tDivider, 'space-y-4 pt-4')}>
      <div role="tablist" aria-label={`פרטי ${tester.name}`} className={tTabs}>
        {tabs.map((x) => (
          <Button key={x.id} size="sm" role="tab" aria-selected={tab === x.id} variant={tab === x.id ? 'primary' : 'ghost'} onClick={() => setTab(x.id)}>
            {x.icon} {x.label}
          </Button>
        ))}
      </div>

      {err ? <Banner tone="danger" title={err} /> : null}

      {tab === 'chat' ? (
        <section role="tabpanel" className="space-y-3" aria-label="שיחה">
          <ul className="max-h-80 space-y-2 overflow-auto">
            {thread === null ? <li className="text-sm text-ink-soft">טוען…</li> : null}
            {thread?.length === 0 ? <li className="text-sm text-ink-soft">עוד אין הודעות.</li> : null}
            {thread?.map((m) => (
              <li key={m.id} className={cn('space-y-1 text-sm', m.direction === 'to_agent' ? cn(tBubbleStaff, 'ms-10') : cn(tBubbleAgent, 'me-10'))}>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {m.direction === 'to_agent' ? (
                    <span className="text-xs font-bold text-primary-800">אתה</span>
                  ) : (
                    <Badge tone={m.kind === 'bug' ? 'warm' : 'soft'}>{TESTER_REPORT_LABELS[m.kind]}</Badge>
                  )}
                  <span className={tMeta}>
                    {when(m.created_at)}
                    {m.page_path ? ` · ${m.page_path}` : ''}
                    {m.direction === 'to_agent' ? (m.read_at ? ' · נקרא' : ' · עוד לא נקרא') : ''}
                  </span>
                </p>
                <p className="whitespace-pre-wrap text-ink">{m.body}</p>
              </li>
            ))}
          </ul>
          <div className={cn(tDivider, 'flex items-end gap-2 pt-3')}>
            <label className="min-w-0 flex-1">
              <span className="sr-only">הודעה לסוכן</span>
              <textarea
                className={cn(tField, 'min-h-11')}
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={6000}
                placeholder="הודעה לסוכן. הוא יראה אותה בביקור הבא."
              />
            </label>
            <Button size="sm" onClick={send} loading={pending}>
              <Send size={16} /> שלח
            </Button>
          </div>
        </section>
      ) : null}

      {tab === 'memory' ? (
        <section role="tabpanel" className="space-y-2" aria-label="הזיכרון של הסוכן">
          <p className={tMeta}>הסוכן כותב אותו בעצמו בסוף כל ביקור. עודכן: {when(tester.memory_updated_at)}.</p>
          <p className={cn(tTile, 'max-h-72 overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-ink')}>{memory.trim() || 'ריק.'}</p>
        </section>
      ) : null}

      {tab === 'settings' ? (
        <section role="tabpanel" className="space-y-4" aria-label="הגדרות הסוכן">
          <Field label="הדמות">
            <textarea className={tField} rows={3} value={persona} onChange={(e) => setPersona(e.target.value)} maxLength={4000} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="תקרת הודעות לאלמוג ביום">
              <input className={tField} type="number" min={1} max={500} value={cap} onChange={(e) => setCap(Number(e.target.value))} />
            </Field>
            <Field label="תקרת עלות AI לחודש ($)">
              <input className={tField} type="number" min={0.5} max={200} step={0.5} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
            </Field>
          </div>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              onAct(
                tester.id,
                {
                  action: 'update',
                  persona,
                  daily_message_cap: cap,
                  monthly_budget_usd: budget,
                },
                'ההגדרות נשמרו.',
              )
            }
          >
            שמור הגדרות
          </Button>
          <div className={cn(tDivider, 'flex flex-wrap items-end gap-2 pt-4')}>
            <Field label="הארכת התקופה (ימים)">
              <input className={cn(tField, 'w-28')} type="number" min={1} max={180} value={extend} onChange={(e) => setExtend(Number(e.target.value))} />
            </Field>
            <Button
              size="sm"
              variant="dark"
              disabled={busy || tester.status === 'ended'}
              onClick={() => onAct(tester.id, { action: 'update', extend_days: extend }, 'התקופה הוארכה.')}
            >
              <CalendarPlus size={16} /> האריך
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
