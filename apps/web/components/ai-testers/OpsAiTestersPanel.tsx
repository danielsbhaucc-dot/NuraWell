'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import { Bot, Copy, Pause, Play, RefreshCw, Send, Square, Link2 } from 'lucide-react';
import { opsGlassCardClass, opsInputClass } from '@/components/admin/OpsPanel';
import { Badge, Banner, Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { TesterMessage, TesterRow, TesterSummary } from '@/lib/ai-testers/service';
import { TESTER_REPORT_LABELS, daysLeft } from '@/lib/ai-testers/validation';
import { scheduledTaskPrompt } from '@/lib/ai-testers/prompt';
import { confirmDialog } from '@/components/shared/dialogs';

type Notice = { tone: 'success' | 'danger' | 'warn'; text: string } | null;
type Issued = { testerId: string; name: string; url: string; days: number } | null;

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }) : '—';
const usd = (n: number | null) => (n == null ? '—' : `$${n.toFixed(2)}`);

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return r.ok ? { ok: true, data: j } : { ok: false, error: j.error ?? 'הפעולה נכשלה.' };
  } catch {
    return { ok: false, error: 'אין חיבור. נסו שוב.' };
  }
}

/** Ops → סוכני AI: open access for AI agents that play customers, watch them, talk to them, stop them. */
export function OpsAiTestersPanel() {
  const [testers, setTesters] = useState<TesterSummary[] | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [issued, setIssued] = useState<Issued>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = useCallback(async () => {
    const r = await api<{ testers: TesterSummary[] }>('/api/v1/ops/ai-testers');
    if (r.ok) setTesters(r.data.testers);
    else setNotice({ tone: 'danger', text: r.error });
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = (id: string, body: Record<string, unknown>, done: string) =>
    start(async () => {
      const r = await api<{ url?: string }>(`/api/v1/ops/ai-testers/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!r.ok) return setNotice({ tone: 'danger', text: r.error });
      const t = testers?.find((x) => x.id === id);
      if (r.data.url && t) setIssued({ testerId: id, name: t.name, url: r.data.url, days: Math.max(1, daysLeft(t.ends_at)) });
      setNotice({ tone: 'success', text: done });
      await load();
    });

  const pauseAll = async () => {
    if (!(await confirmDialog({ title: 'להשהות את כל הסוכנים?', message: 'כולם ינותקו עכשיו. אפשר להחזיר כל סוכן בנפרד.', danger: true, confirmLabel: 'השהה הכול' }))) return;
    start(async () => {
      const r = await api<{ paused: number }>('/api/v1/ops/ai-testers/pause-all', { method: 'POST' });
      setNotice(r.ok ? { tone: 'warn', text: `הושהו ${r.data.paused} סוכנים.` } : { tone: 'danger', text: r.error });
      await load();
    });
  };

  const activeCount = testers?.filter((t) => t.status === 'active').length ?? 0;

  return (
    <div className="space-y-4">
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
      {issued ? <IssuedLink issued={issued} onClose={() => setIssued(null)} /> : null}

      <CreateTester
        onCreated={async (t, url, days) => {
          setIssued({ testerId: t.id, name: t.name, url, days });
          setNotice({ tone: 'success', text: `הגישה ל-${t.name} נפתחה.` });
          await load();
        }}
        onError={(text) => setNotice({ tone: 'danger', text })}
      />

      <section className={cn(opsGlassCardClass, 'space-y-3')} aria-labelledby="ai-testers-list">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ai-testers-list" className="text-lg font-extrabold text-primary-900">הסוכנים ({testers?.length ?? 0})</h2>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => void load()} aria-label="רענון"><RefreshCw size={16} /></Button>
            <Button variant="danger" size="sm" onClick={() => void pauseAll()} disabled={pending || activeCount === 0}>
              <Square size={16} /> השהה את כולם
            </Button>
          </div>
        </div>
        {testers === null ? (
          <p className="text-sm text-ink-soft">טוען…</p>
        ) : testers.length === 0 ? (
          <p className="text-sm text-ink-soft">עוד אין סוכנים. פתחו גישה לסוכן הראשון למעלה.</p>
        ) : (
          <ul className="space-y-3">
            {testers.map((t) => (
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
        body: JSON.stringify({ name, persona, days, daily_message_cap: cap, monthly_budget_usd: budget }),
      });
      if (!r.ok) return onError(r.error);
      setName('');
      setPersona('');
      await onCreated(r.data.tester, r.data.url, days);
    });
  return (
    <section className={cn(opsGlassCardClass, 'space-y-3')} aria-labelledby="ai-testers-create">
      <h2 id="ai-testers-create" className="flex items-center gap-2 text-lg font-extrabold text-primary-900"><Bot size={20} /> פתיחת גישה לסוכן</h2>
      <p className="text-sm text-ink-soft">
        לכל סוכן נוצר חשבון לקוח נפרד וקישור אישי. בלי סיסמה ובלי אימות מייל. אף מייל לא נשלח לחשבון הזה.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-semibold text-ink">
          שם הסוכן
          <input className={opsInputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Grok" />
        </label>
        <label className="space-y-1 text-sm font-semibold text-ink">
          תקופה (ימים)
          <input className={opsInputClass} type="number" min={1} max={180} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </label>
        <label className="space-y-1 text-sm font-semibold text-ink">
          תקרת הודעות לאלמוג ביום
          <input className={opsInputClass} type="number" min={1} max={500} value={cap} onChange={(e) => setCap(Number(e.target.value))} />
        </label>
        <label className="space-y-1 text-sm font-semibold text-ink">
          תקרת עלות AI לחודש ($)
          <input className={opsInputClass} type="number" min={0.5} max={200} step={0.5} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
        </label>
      </div>
      <label className="block space-y-1 text-sm font-semibold text-ink">
        הדמות (מי הלקוח שהסוכן משחק)
        <textarea
          className={cn(opsInputClass, 'min-h-28')}
          value={persona}
          onChange={(e) => setPersona(e.target.value)}
          maxLength={4000}
          placeholder="אישה בת 42, אמא לשלושה, עובדת במשמרות. רוצה לרדת 8 ק״ג. מתקשה בנשנושי לילה ומתייאשת מהר."
        />
      </label>
      <Button onClick={submit} loading={pending} disabled={!name.trim()}>פתח גישה</Button>
    </section>
  );
}

function IssuedLink({ issued, onClose }: { issued: NonNullable<Issued>; onClose: () => void }) {
  const prompt = scheduledTaskPrompt({ name: issued.name, url: issued.url, days: issued.days });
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
    <section className={cn(opsGlassCardClass, 'space-y-3 ring-2 ring-accent-500/50')} aria-labelledby="ai-testers-issued">
      <h2 id="ai-testers-issued" className="text-lg font-extrabold text-primary-900">הקישור של {issued.name}</h2>
      <Banner tone="warn" title="הקישור מוצג פעם אחת בלבד">
        העתיקו אותו עכשיו. אם הוא אבד, אפשר להנפיק קישור חדש מכרטיס הסוכן (הישן יבוטל).
      </Banner>
      <p dir="ltr" className="break-all rounded-xl bg-surface-sunken/70 p-3 font-mono text-sm text-ink ring-1 ring-hairline">{issued.url}</p>
      <p className="text-sm font-semibold text-ink">הנחיה מוכנה להדבקה במשימה המתוזמנת של הסוכן:</p>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-sunken/70 p-3 text-sm text-ink ring-1 ring-hairline">{prompt}</pre>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void copy(prompt, 'prompt')}><Copy size={16} /> {copied === 'prompt' ? 'ההנחיה הועתקה' : 'העתק הנחיה'}</Button>
        <Button size="sm" variant="secondary" onClick={() => void copy(issued.url, 'url')}><Link2 size={16} /> {copied === 'url' ? 'הקישור הועתק' : 'העתק קישור בלבד'}</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>סגור</Button>
      </div>
    </section>
  );
}

async function confirmThen(opts: Parameters<typeof confirmDialog>[0], then: () => void) {
  if (await confirmDialog(opts)) then();
}

function statusBadge(t: TesterSummary) {
  if (t.status === 'ended') return <Badge tone="dark">הסתיים</Badge>;
  if (t.status === 'paused') return <Badge tone="warm">מושהה</Badge>;
  if (daysLeft(t.ends_at) === 0) return <Badge tone="warm">התקופה נגמרה</Badge>;
  return <Badge tone="brand">פעיל</Badge>;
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
  onAct: (id: string, body: Record<string, unknown>, done: string) => void;
  onChanged: () => Promise<void>;
}) {
  return (
    <li className="rounded-2xl bg-surface-sunken/50 p-3 ring-1 ring-hairline/70">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-base font-extrabold text-ink">
            {t.name} {statusBadge(t)}
            {t.unread_reports > 0 ? <Badge tone="warm">{t.unread_reports} דיווחים חדשים</Badge> : null}
          </p>
          <p className="text-xs text-ink-soft">
            נשארו {daysLeft(t.ends_at)} ימים · כניסה אחרונה {when(t.link?.last_claimed_at ?? null)} · {t.link?.claim_count ?? 0} כניסות · ביקור אחרון במרכז {when(t.last_seen_at)}
          </p>
          <p className="text-xs text-ink-soft">
            היום {t.messages_today}/{t.daily_message_cap} הודעות לאלמוג · החודש {usd(t.spend_month_usd)} מתוך {usd(t.monthly_budget_usd)} · {t.total_reports} דיווחים
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={onToggle} aria-expanded={open}>{open ? 'סגור' : 'שיחה וזיכרון'}</Button>
          {t.status === 'active' ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAct(t.id, { action: 'pause' }, `${t.name} הושהה ונותק.`)}><Pause size={16} /> השהה</Button>
          ) : null}
          {t.status === 'paused' ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAct(t.id, { action: 'resume' }, `${t.name} חזר לפעול.`)}><Play size={16} /> המשך</Button>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void confirmThen({ title: 'להנפיק קישור חדש?', message: 'הקישור הקודם יבוטל והסוכן ינותק.', confirmLabel: 'הנפק' }, () => onAct(t.id, { action: 'new_link' }, 'הונפק קישור חדש.'))}
          >
            <Link2 size={16} /> קישור חדש
          </Button>
          {t.status !== 'ended' ? (
            <Button size="sm" variant="danger" disabled={busy} onClick={() => void confirmThen({ title: `לסיים את ${t.name}?`, message: 'הקישור יבוטל והסוכן ינותק. הדיווחים והחשבון נשמרים.', danger: true, confirmLabel: 'סיים' }, () => onAct(t.id, { action: 'end' }, `${t.name} הסתיים.`))}>
              סיים
            </Button>
          ) : null}
        </div>
      </div>
      {open ? <TesterThread tester={t} onChanged={onChanged} onAct={onAct} busy={busy} /> : null}
    </li>
  );
}

function TesterThread({
  tester,
  onChanged,
  onAct,
  busy,
}: {
  tester: TesterSummary;
  onChanged: () => Promise<void>;
  onAct: (id: string, body: Record<string, unknown>, done: string) => void;
  busy: boolean;
}) {
  const [thread, setThread] = useState<TesterMessage[] | null>(null);
  const [memory, setMemory] = useState('');
  const [draft, setDraft] = useState('');
  const [persona, setPersona] = useState(tester.persona);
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
      void api(`/api/v1/ops/ai-testers/${tester.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'mark_read' }) }).then(() => onChanged());
    }
    // mark read once per open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tester.id]);

  const send = () =>
    start(async () => {
      const r = await api(`/api/v1/ops/ai-testers/${tester.id}`, { method: 'POST', body: JSON.stringify({ body: draft }) });
      if (!r.ok) return setErr(r.error);
      setDraft('');
      await load();
    });

  return (
    <div className="mt-3 space-y-3 border-t border-hairline/60 pt-3">
      {err ? <Banner tone="danger" title={err} /> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-sm font-extrabold text-ink">שיחה</h3>
          <ul className="max-h-96 space-y-2 overflow-auto">
            {thread === null ? <li className="text-sm text-ink-soft">טוען…</li> : null}
            {thread?.length === 0 ? <li className="text-sm text-ink-soft">עוד אין הודעות.</li> : null}
            {thread?.map((m) => (
              <li
                key={m.id}
                className={cn(
                  'rounded-xl p-2.5 text-sm ring-1',
                  m.direction === 'to_agent' ? 'ms-6 bg-primary-500/10 ring-primary-500/20' : 'me-6 bg-surface/80 ring-hairline/70',
                )}
              >
                <p className="text-xs text-ink-faint">
                  {m.direction === 'to_agent' ? 'אתה' : `${tester.name} · ${TESTER_REPORT_LABELS[m.kind]}`} · {when(m.created_at)}
                  {m.page_path ? ` · ${m.page_path}` : ''}
                  {m.direction === 'to_agent' ? (m.read_at ? ' · נקרא' : ' · עוד לא נקרא') : ''}
                </p>
                <p className="whitespace-pre-wrap text-ink">{m.body}</p>
              </li>
            ))}
          </ul>
          <label className="block space-y-1 text-sm font-semibold text-ink">
            הודעה לסוכן (יראה אותה בביקור הבא)
            <textarea className={cn(opsInputClass, 'min-h-20')} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={6000} />
          </label>
          <Button size="sm" onClick={send} loading={pending} disabled={!draft.trim()}><Send size={16} /> שלח</Button>
        </div>
        <div className="space-y-3">
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-ink">הזיכרון של הסוכן</h3>
            <p className="text-xs text-ink-faint">עודכן {when(tester.memory_updated_at)}. הסוכן כותב אותו בעצמו בסוף כל ביקור.</p>
            <p className="max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-surface/80 p-2.5 text-sm text-ink ring-1 ring-hairline/70">
              {memory.trim() || 'ריק.'}
            </p>
          </div>
          <label className="block space-y-1 text-sm font-semibold text-ink">
            הדמות
            <textarea className={cn(opsInputClass, 'min-h-24')} value={persona} onChange={(e) => setPersona(e.target.value)} maxLength={4000} />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAct(tester.id, { action: 'update', persona }, 'הדמות עודכנה.')}>שמור דמות</Button>
            <label className="space-y-1 text-sm font-semibold text-ink">
              הארכה (ימים)
              <input className={cn(opsInputClass, 'w-24')} type="number" min={1} max={180} value={extend} onChange={(e) => setExtend(Number(e.target.value))} />
            </label>
            <Button size="sm" variant="secondary" disabled={busy || tester.status === 'ended'} onClick={() => onAct(tester.id, { action: 'update', extend_days: extend }, 'התקופה הוארכה.')}>
              האריך
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
