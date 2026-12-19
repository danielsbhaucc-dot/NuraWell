'use client';

import { useCallback, useEffect, useState, useTransition, type ReactNode } from 'react';
import { Bot, ChevronDown, Copy, Link2, Pause, Play, Plus, RefreshCw, Send, Square } from 'lucide-react';
import { Badge, Banner, Button } from '@/components/ui';
import { confirmDialog } from '@/components/shared/dialogs';
import { cn } from '@/lib/cn';
import type { TesterMessage, TesterRow, TesterSummary } from '@/lib/ai-testers/service';
import { TESTER_REPORT_LABELS, daysLeft } from '@/lib/ai-testers/validation';
import { scheduledTaskPrompt } from '@/lib/ai-testers/prompt';
import { tBubbleAgent, tBubbleStaff, tDivider, tField, tH2, tH3, tMeta, tSection, tTile } from './styles';

type Notice = { tone: 'success' | 'danger' | 'warn'; text: string } | null;
type Issued = { name: string; url: string; days: number } | null;
type Act = (id: string, body: Record<string, unknown>, done: string) => void;

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }) : 'עוד לא';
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
  useEffect(() => { void load(); }, [load]);

  const act: Act = (id, body, done) =>
    start(async () => {
      const r = await api<{ url?: string }>(`/api/v1/ops/ai-testers/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!r.ok) return setNotice({ tone: 'danger', text: r.error });
      const t = testers?.find((x) => x.id === id);
      if (r.data.url && t) setIssued({ name: t.name, url: r.data.url, days: Math.max(1, daysLeft(t.ends_at)) });
      setNotice({ tone: 'success', text: done });
      await load();
    });

  const pauseAll = () =>
    confirmThen({ title: 'להשהות את כל הסוכנים?', message: 'כולם ינותקו עכשיו. אפשר להחזיר כל סוכן בנפרד.', danger: true, confirmLabel: 'השהה הכול' }, () =>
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
    <div className="space-y-6">
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
      {issued ? <IssuedLink issued={issued} onClose={() => setIssued(null)} /> : null}

      <section className={cn(tSection, 'space-y-4')} aria-labelledby="ai-testers-list">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 id="ai-testers-list" className={tH2}>הסוכנים</h2>
            <p className={tMeta}>{list.length} סוכנים · {active} פעילים · {unread} דיווחים שלא נקראו</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
              <Plus size={16} /> סוכן חדש
            </Button>
            <Button size="sm" variant="soft" onClick={() => void load()} aria-label="רענון"><RefreshCw size={16} /></Button>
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
                setNotice({ tone: 'success', text: `הגישה ל-${t.name} נפתחה.` });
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
                <TesterCard key={t.id} t={t} open={openId === t.id} busy={pending} onToggle={() => setOpenId(openId === t.id ? null : t.id)} onAct={act} onChanged={load} />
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
        body: JSON.stringify({ name, persona, days, daily_message_cap: cap, monthly_budget_usd: budget }),
      });
      if (!r.ok) return onError(r.error);
      await onCreated(r.data.tester, r.data.url, days);
    });
  return (
    <div className="space-y-5" aria-labelledby="ai-testers-create">
      <div className="space-y-1">
        <h3 id="ai-testers-create" className={cn(tH3, 'flex items-center gap-2 text-base')}><Bot size={18} /> פתיחת גישה לסוכן</h3>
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

      <Button onClick={submit} loading={pending} disabled={!name.trim()}>פתח גישה</Button>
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
      <h2 id="ai-testers-issued" className={tH2}>הקישור של {issued.name}</h2>
      <Banner tone="warn" title="הקישור מוצג פעם אחת בלבד">העתיקו אותו עכשיו. אם הוא אבד, הנפיקו קישור חדש מכרטיס הסוכן (הישן יבוטל).</Banner>
      <p dir="ltr" className={cn(tTile, 'break-all font-mono text-sm text-ink')}>{issued.url}</p>
      <div className={cn(tDivider, 'space-y-2 pt-4')}>
        <h3 className={tH3}>הנחיה מוכנה למשימה המתוזמנת של הסוכן</h3>
        <pre className={cn(tTile, 'max-h-64 overflow-auto whitespace-pre-wrap text-sm text-ink')}>{prompt}</pre>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void copy(prompt, 'prompt')}><Copy size={16} /> {copied === 'prompt' ? 'ההנחיה הועתקה' : 'העתק הנחיה'}</Button>
        <Button size="sm" variant="soft" onClick={() => void copy(issued.url, 'url')}><Link2 size={16} /> {copied === 'url' ? 'הקישור הועתק' : 'העתק קישור בלבד'}</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>סגור</Button>
      </div>
    </section>
  );
}

function statusBadge(t: TesterSummary) {
  if (t.status === 'ended') return <Badge tone="dark">הסתיים</Badge>;
  if (t.status === 'paused') return <Badge tone="warm">מושהה</Badge>;
  if (daysLeft(t.ends_at) === 0) return <Badge tone="warm">התקופה נגמרה</Badge>;
  return <Badge tone="brand">פעיל</Badge>;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={tTile}>
      <p className={tMeta}>{label}</p>
      <p className="text-base font-extrabold text-ink">{value}</p>
      {sub ? <p className={tMeta}>{sub}</p> : null}
    </div>
  );
}

function TesterCard({ t, open, busy, onToggle, onAct, onChanged }: { t: TesterSummary; open: boolean; busy: boolean; onToggle: () => void; onAct: Act; onChanged: () => Promise<void> }) {
  return (
    <li className="space-y-4 rounded-3xl bg-cream-300/60 p-4 ring-1 ring-hairline">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2 text-lg font-extrabold text-ink">
          {t.name} {statusBadge(t)}
          {t.unread_reports > 0 ? <Badge tone="warm">{t.unread_reports} דיווחים חדשים</Badge> : null}
        </p>
        <Button size="sm" variant="soft" onClick={onToggle} aria-expanded={open}>
          {open ? 'סגור' : 'שיחה וזיכרון'} <ChevronDown size={16} className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="נשארו" value={`${daysLeft(t.ends_at)} ימים`} />
        <Stat label="כניסה אחרונה" value={when(t.link?.last_claimed_at ?? null)} sub={`${t.link?.claim_count ?? 0} כניסות`} />
        <Stat label="הודעות לאלמוג היום" value={`${t.messages_today} / ${t.daily_message_cap}`} />
        <Stat label="עלות החודש" value={usd(t.spend_month_usd)} sub={`מתוך ${usd(t.monthly_budget_usd)}`} />
      </div>

      <div className={cn(tDivider, 'flex flex-wrap gap-2 pt-4')}>
        {t.status === 'active' ? (
          <Button size="sm" variant="soft" disabled={busy} onClick={() => onAct(t.id, { action: 'pause' }, `${t.name} הושהה ונותק.`)}><Pause size={16} /> השהה</Button>
        ) : null}
        {t.status === 'paused' ? (
          <Button size="sm" variant="soft" disabled={busy} onClick={() => onAct(t.id, { action: 'resume' }, `${t.name} חזר לפעול.`)}><Play size={16} /> המשך</Button>
        ) : null}
        <Button
          size="sm"
          variant="soft"
          disabled={busy}
          onClick={() => void confirmThen({ title: 'להנפיק קישור חדש?', message: 'הקישור הקודם יבוטל והסוכן ינותק.', confirmLabel: 'הנפק' }, () => onAct(t.id, { action: 'new_link' }, 'הונפק קישור חדש.'))}
        >
          <Link2 size={16} /> קישור חדש
        </Button>
        {t.status !== 'ended' ? (
          <Button
            size="sm"
            variant="ghost"
            className="ms-auto text-energy-700"
            disabled={busy}
            onClick={() => void confirmThen({ title: `לסיים את ${t.name}?`, message: 'הקישור יבוטל והסוכן ינותק. הדיווחים והחשבון נשמרים.', danger: true, confirmLabel: 'סיים' }, () => onAct(t.id, { action: 'end' }, `${t.name} הסתיים.`))}
          >
            סיים סוכן
          </Button>
        ) : null}
      </div>

      {open ? <TesterDetail tester={t} onChanged={onChanged} onAct={onAct} busy={busy} /> : null}
    </li>
  );
}

function TesterDetail({ tester, onChanged, onAct, busy }: { tester: TesterSummary; onChanged: () => Promise<void>; onAct: Act; busy: boolean }) {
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
    <div className={cn(tDivider, 'space-y-6 pt-5')}>
      {err ? <Banner tone="danger" title={err} /> : null}

      <section className="space-y-3" aria-label="שיחה">
        <h3 className={tH3}>שיחה</h3>
        <ul className="max-h-96 space-y-3 overflow-auto">
          {thread === null ? <li className="text-sm text-ink-soft">טוען…</li> : null}
          {thread?.length === 0 ? <li className="text-sm text-ink-soft">עוד אין הודעות.</li> : null}
          {thread?.map((m) => (
            <li key={m.id} className={cn('space-y-1 text-sm', m.direction === 'to_agent' ? cn(tBubbleStaff, 'ms-8') : cn(tBubbleAgent, 'me-8'))}>
              <p className={tMeta}>
                {m.direction === 'to_agent' ? 'אתה' : `${tester.name} · ${TESTER_REPORT_LABELS[m.kind]}`} · {when(m.created_at)}
                {m.page_path ? ` · ${m.page_path}` : ''}
                {m.direction === 'to_agent' ? (m.read_at ? ' · נקרא' : ' · עוד לא נקרא') : ''}
              </p>
              <p className="whitespace-pre-wrap text-ink">{m.body}</p>
            </li>
          ))}
        </ul>
        <Field label="הודעה לסוכן" hint="הסוכן יראה אותה בביקור הבא שלו.">
          <textarea className={cn(tField, 'min-h-20')} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={6000} />
        </Field>
        <Button size="sm" onClick={send} loading={pending} disabled={!draft.trim()}><Send size={16} /> שלח</Button>
      </section>

      <section className={cn(tDivider, 'space-y-2 pt-5')} aria-label="הזיכרון של הסוכן">
        <h3 className={tH3}>הזיכרון של הסוכן</h3>
        <p className={tMeta}>הסוכן כותב אותו בעצמו בסוף כל ביקור. עודכן: {when(tester.memory_updated_at)}.</p>
        <p className={cn(tTile, 'max-h-60 overflow-auto whitespace-pre-wrap text-sm text-ink')}>{memory.trim() || 'ריק.'}</p>
      </section>

      <section className={cn(tDivider, 'space-y-4 pt-5')} aria-label="הגדרות הסוכן">
        <h3 className={tH3}>הגדרות</h3>
        <Field label="הדמות">
          <textarea className={cn(tField, 'min-h-24')} value={persona} onChange={(e) => setPersona(e.target.value)} maxLength={4000} />
        </Field>
        <Button size="sm" variant="soft" disabled={busy} onClick={() => onAct(tester.id, { action: 'update', persona }, 'הדמות עודכנה.')}>שמור דמות</Button>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="הארכת התקופה (ימים)">
            <input className={cn(tField, 'w-28')} type="number" min={1} max={180} value={extend} onChange={(e) => setExtend(Number(e.target.value))} />
          </Field>
          <Button size="sm" variant="soft" disabled={busy || tester.status === 'ended'} onClick={() => onAct(tester.id, { action: 'update', extend_days: extend }, 'התקופה הוארכה.')}>
            האריך
          </Button>
        </div>
      </section>
    </div>
  );
}
