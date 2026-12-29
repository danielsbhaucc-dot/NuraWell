'use client';

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import {
  Bot,
  Brain,
  CalendarPlus,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  ImagePlus,
  Link2,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Square,
  Trash2,
} from 'lucide-react';
import { Badge, Banner, Button, Chip, ErrorState } from '@/components/ui';
import { encodeProfileAvatarWebp } from '@/lib/client/encodeProfileAvatarWebp';
import { TesterAvatar } from './TesterAvatar';
import { Drawer, useWide } from './Drawer';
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
  tToneBand,
  tRule,
  tBand,
  tBandIcon,
  tToneStrip,
  type TesterTone,
  tBackdrop,
  tBlobA,
  tBlobB,
  tWell,
} from './styles';

/** `id` + `place` put the message where the action happened; without them it belongs to the whole list. */
type Notice = { tone: 'success' | 'danger' | 'warn'; text: string; id?: string; place?: 'card' | 'settings' } | null;
type Issued = { name: string; url: string; days: number; id?: string } | null;
type Act = (id: string, body: { action: string } & Record<string, unknown>, done: string) => void;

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
  const [running, setRunning] = useState<{ id: string; action: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ testers: TesterSummary[] }>('/api/v1/ops/ai-testers');
    if (r.ok) setTesters(r.data.testers);
    setLoadError(r.ok ? null : r.error);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const act: Act = (id, body, done) => {
    const place = body.action === 'update' ? 'settings' : 'card';
    // outside the transition: updates inside it show only when it ends
    setNotice(null);
    setRunning({ id, action: body.action });
    start(async () => {
      const r = await api<{ url?: string }>(`/api/v1/ops/ai-testers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setRunning(null);
      if (!r.ok) {
        setNotice({ tone: 'danger', text: r.error, id, place });
        return load();
      }
      const t = testers?.find((x) => x.id === id);
      if (r.data.url && t)
        setIssued({
          id,
          name: t.name,
          url: r.data.url,
          days: Math.max(1, daysLeft(t.ends_at)),
        });
      setNotice({ tone: 'success', text: done, id, place });
      await load();
    });
  };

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
      {notice && !notice.id ? <Banner tone={notice.tone} title={notice.text} /> : null}
      {issued && !issued.id ? <IssuedLink issued={issued} onClose={() => setIssued(null)} /> : null}

      <section className={cn(tSection, 'overflow-hidden p-0 sm:p-0')} aria-labelledby="ai-testers-list">
        <div className={cn(tBand, 'flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6')}>
          <div className="flex items-center gap-3">
            <span aria-hidden className={tBandIcon}>
              <Bot size={18} />
            </span>
            <div className="space-y-1.5">
              <h2 id="ai-testers-list" className="text-xl font-extrabold text-on-dark">
                הסוכנים
              </h2>
              <div className={cn('flex flex-wrap gap-2', testers === null && 'hidden')}>
                <Badge tone="dark">{list.length} סוכנים</Badge>
                <Badge tone="dark">{active} פעילים</Badge>
                {unread > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-accent-400 px-2 py-0.5 text-xs font-bold text-forest-950">
                    {unread} דיווחים חדשים
                  </span>
                ) : (
                  <Badge tone="dark">אין דיווחים חדשים</Badge>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="amber" onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
              <Plus size={16} /> סוכן חדש
            </Button>
            <Button size="sm" variant="dark" onClick={() => void load()} aria-label="רענון">
              <RefreshCw size={16} />
            </Button>
            <Button size="sm" variant="danger" onClick={() => void pauseAll()} disabled={pending || active === 0}>
              <Square size={16} /> השהה את כולם
            </Button>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-6">
          {creating ? (
            <div className={cn(tTile, 'p-4')}>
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
              />
            </div>
          ) : null}

          {loadError && testers !== null ? (
            <Banner
              tone="danger"
              title={loadError}
              action={
                <Button size="sm" variant="soft" onClick={() => void load()}>
                  לנסות שוב
                </Button>
              }
            >
              הרשימה כאן היא מהטעינה הקודמת.
            </Banner>
          ) : null}

          <div>
            {testers === null && loadError ? (
              <ErrorState title="הסוכנים לא נטענו" description={loadError} onRetry={() => void load()} />
            ) : testers === null ? (
              <p className="text-sm text-ink-soft">טוען…</p>
            ) : list.length === 0 ? (
              <p className="text-sm text-ink-soft">עוד אין סוכנים. לחצו על &quot;סוכן חדש&quot; כדי לפתוח גישה לסוכן הראשון.</p>
            ) : (
              <ul className="space-y-5">
                {list.map((t, i) => [
                  i > 0 ? <li key={`rule-${t.id}`} aria-hidden role="presentation" className={tRule} /> : null,
                  <TesterCard
                    key={t.id}
                    t={t}
                    open={openId === t.id}
                    busy={pending}
                    running={running?.id === t.id ? running.action : null}
                    notice={notice?.id === t.id ? notice : null}
                    issued={issued?.id === t.id ? issued : null}
                    onIssuedClose={() => setIssued(null)}
                    onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                    onClose={() => setOpenId((cur) => (cur === t.id ? null : cur))}
                    onAct={act}
                    onChanged={load}
                    onError={(text) => setNotice({ tone: 'danger', text, id: t.id, place: 'card' })}
                  />,
                ])}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function CreateTester({ onCreated }: { onCreated: (t: TesterRow, url: string, days: number) => Promise<void> }) {
  const [name, setName] = useState('');
  const [persona, setPersona] = useState('');
  const [days, setDays] = useState(30);
  const [cap, setCap] = useState(40);
  const [budget, setBudget] = useState(3);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = () => {
    setErr(null);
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
      if (!r.ok) return setErr(r.error);
      await onCreated(r.data.tester, r.data.url, days);
    });
  };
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

      {err ? <Banner tone="danger" title={err} /> : null}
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
        <Button size="sm" variant="dark" onClick={() => void copy(issued.url, 'url')}>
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
          className="h-1.5 overflow-hidden rounded-full bg-ink-200 ring-1 ring-ink-300"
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
  running,
  notice,
  issued,
  onIssuedClose,
  onToggle,
  onClose,
  onAct,
  onChanged,
  onError,
}: {
  t: TesterSummary;
  open: boolean;
  busy: boolean;
  /** the action of this card that is on its way to the server */
  running: string | null;
  notice: Notice;
  issued: Issued;
  onIssuedClose: () => void;
  onToggle: () => void;
  /** Close only. The drawer also fires it after it closed itself, so it must never open. */
  onClose: () => void;
  onAct: Act;
  onChanged: () => Promise<void>;
  onError: (e: string) => void;
}) {
  const tone = toneOf(t);
  const left = daysLeft(t.ends_at);
  const wide = useWide();
  return (
    <li className={cn(tCard, 'space-y-4 overflow-hidden', tToneStrip[tone])}>
      <div className={cn(tToneBand[tone], '-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:-mx-5 sm:-mt-5 sm:px-5')}>
        <div className="flex min-w-0 items-center gap-3">
          <AvatarQuickEdit t={t} tone={tone} onChanged={onChanged} onError={onError} />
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
          <Button size="sm" variant="amber" disabled={busy} loading={running === 'pause'} onClick={() => onAct(t.id, { action: 'pause' }, `${t.name} הושהה ונותק.`)}>
            <Pause size={16} /> השהה
          </Button>
        ) : null}
        {t.status === 'paused' ? (
          <Button size="sm" disabled={busy} loading={running === 'resume'} onClick={() => onAct(t.id, { action: 'resume' }, `${t.name} חזר לפעול.`)}>
            <Play size={16} /> המשך
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="grey"
          disabled={busy}
          loading={running === 'new_link'}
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
            loading={running === 'end'}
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

      {notice?.place === 'card' ? <Banner tone={notice.tone} title={notice.text} /> : null}
      {issued ? <IssuedLink issued={issued} onClose={onIssuedClose} /> : null}

      {open && wide ? <TesterDetail tester={t} notice={notice} running={running} onChanged={onChanged} onAct={onAct} busy={busy} /> : null}
      {!wide ? (
        <Drawer open={open} onClose={onClose} title={t.name} leading={<TesterAvatar name={t.name} url={t.avatar_url} tone={tone} size="sm" />}>
          {open ? <TesterDetail tester={t} notice={notice} running={running} onChanged={onChanged} onAct={onAct} busy={busy} inDrawer /> : null}
        </Drawer>
      ) : null}
    </li>
  );
}

type Tab = 'chat' | 'memory' | 'settings';

/** Heading with a hairline that runs to the end of the row: the divider and the title in one. */
/** Section head inside a tab: optional step number, title, then a rule to the edge. */
function SubHead({ children, n }: { children: ReactNode; n?: number }) {
  return (
    <div className="flex items-center gap-3">
      {n ? (
        <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-700 text-xs font-extrabold text-on-dark">
          {n}
        </span>
      ) : null}
      <h4 className="shrink-0 text-sm font-extrabold text-primary-900">{children}</h4>
      <span aria-hidden className="h-px flex-1 bg-ink-400/60" />
    </div>
  );
}

function TesterDetail({
  tester,
  notice,
  running,
  onChanged,
  onAct,
  busy,
  inDrawer = false,
}: {
  tester: TesterSummary;
  notice: Notice;
  running: string | null;
  onChanged: () => Promise<void>;
  onAct: Act;
  busy: boolean;
  inDrawer?: boolean;
}) {
  const [tab, setTab] = useState<Tab>('chat');
  const [thread, setThread] = useState<TesterMessage[] | null>(null);
  const [memory, setMemory] = useState('');
  const [persona, setPersona] = useState(tester.persona);
  const [cap, setCap] = useState(tester.daily_message_cap);
  const [budget, setBudget] = useState(tester.monthly_budget_usd);
  const [extend, setExtend] = useState(14);
  const [err, setErr] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ tester: TesterRow; thread: TesterMessage[] }>(`/api/v1/ops/ai-testers/${tester.id}`);
    setLoadError(r.ok ? null : r.error);
    if (!r.ok) return;
    setThread(r.data.thread);
    setMemory(r.data.tester.memory);
  }, [tester.id]);

  useEffect(() => {
    void load();
    if (tester.unread_reports > 0) {
      void api(`/api/v1/ops/ai-testers/${tester.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'mark_read' }) }).then((r) => (r.ok ? onChanged() : setErr(r.error)));
    }
    // mark read once per open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tester.id]);

  const tabs: Array<{ id: Tab; label: string; icon: ReactNode }> = [
    { id: 'chat', label: `שיחה${thread ? ` (${thread.length})` : ''}`, icon: <MessageSquare size={16} /> },
    { id: 'memory', label: 'זיכרון', icon: <Brain size={16} /> },
    { id: 'settings', label: 'הגדרות', icon: <Settings2 size={16} /> },
  ];

  return (
    <div className={cn(inDrawer ? '' : tDivider, 'space-y-4 pt-4')}>
      <div role="tablist" aria-label={`פרטי ${tester.name}`} className={cn(tTabs, inDrawer && 'sticky top-0 z-10')}>
        {tabs.map((x) => (
          <Button key={x.id} size="sm" role="tab" aria-selected={tab === x.id} variant={tab === x.id ? 'primary' : 'ghost'} onClick={() => setTab(x.id)}>
            {x.icon} {x.label}
          </Button>
        ))}
      </div>

      {err ? <Banner tone="danger" title={err} /> : null}
      {loadError ? (
        <Banner
          tone="danger"
          title={loadError}
          action={
            <Button size="sm" variant="soft" onClick={() => void load()}>
              לנסות שוב
            </Button>
          }
        />
      ) : null}

      {tab === 'chat' && (thread || !loadError) ? <ChatPanel tester={tester} thread={thread} onSent={load} /> : null}

      {tab === 'memory' && !thread && !loadError ? <p className="text-sm text-ink-soft">טוען…</p> : null}
      {tab === 'memory' && thread ? (
        <section role="tabpanel" className="space-y-3" aria-label="הזיכרון של הסוכן">
          <SubHead>הסוכן כותב אותו בעצמו בסוף כל ביקור · עודכן {when(tester.memory_updated_at)}</SubHead>
          <p className={cn(tWell, 'p-3 max-h-72 overflow-y-auto overscroll-contain whitespace-pre-wrap text-sm leading-relaxed text-ink')}>
            {memory.trim() || 'ריק.'}
          </p>
        </section>
      ) : null}

      {tab === 'settings' ? (
        <section role="tabpanel" className="space-y-5" aria-label="הגדרות הסוכן">
          <div className="space-y-3">
            <SubHead n={1}>תמונה</SubHead>
            <AvatarEditor
              tester={tester}
              onChanged={async () => {
                setErr(null);
                await onChanged();
              }}
              onError={setErr}
            />
          </div>
          <div className="space-y-3">
            <SubHead n={2}>דמות ותקרות</SubHead>
            <Field label="הדמות">
              <textarea className={tField} rows={3} value={persona} onChange={(e) => setPersona(e.target.value)} maxLength={4000} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="הודעות לאלמוג ביום">
                <input className={tField} type="number" min={1} max={500} value={cap} onChange={(e) => setCap(Number(e.target.value))} />
              </Field>
              <Field label="עלות AI לחודש ($)">
                <input className={tField} type="number" min={0.5} max={200} step={0.5} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
              </Field>
            </div>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onAct(tester.id, { action: 'update', persona, daily_message_cap: cap, monthly_budget_usd: budget }, 'ההגדרות נשמרו.')}
            >
              שמור הגדרות
            </Button>
          </div>
          <div className="space-y-3">
            <SubHead n={3}>תקופה</SubHead>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="הארכה (ימים)">
                <input className={cn(tField, 'w-28')} type="number" min={1} max={180} value={extend} onChange={(e) => setExtend(Number(e.target.value))} />
              </Field>
              <Button
                size="sm"
                variant="dark"
                disabled={busy}
                onClick={() => onAct(tester.id, { action: 'update', extend_days: extend }, 'התקופה הוארכה.')}
              >
                <CalendarPlus size={16} /> האריך
              </Button>
            </div>
            {tester.status === 'ended' ? <p className={tMeta}>הסוכן הסתיים. אחרי ההארכה, קישור חדש מחזיר אותו לפעילות.</p> : null}
          </div>
          {running === 'update' ? (
            <p role="status" className="text-sm text-ink-soft">
              שומר…
            </p>
          ) : null}
          {notice?.place === 'settings' ? <Banner tone={notice.tone} title={notice.text} /> : null}
        </section>
      ) : null}
    </div>
  );
}

async function uploadTesterAvatar(id: string, file: File): Promise<string | null> {
  try {
    const form = new FormData();
    form.append('file', new File([await encodeProfileAvatarWebp(file)], 'avatar.webp', { type: 'image/webp' }));
    const r = await fetch(`/api/v1/ops/ai-testers/${id}/avatar`, { method: 'POST', body: form });
    if (!r.ok) return ((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'ההעלאה נכשלה.';
    return null;
  } catch {
    return 'לא הצלחנו לעבד את התמונה. נסו קובץ אחר.';
  }
}

/** The card's avatar is itself the upload control: tap the camera badge to change the picture. */
function AvatarQuickEdit({
  t,
  tone,
  onChanged,
  onError,
}: {
  t: TesterSummary;
  tone: TesterTone;
  onChanged: () => Promise<void>;
  onError: (e: string) => void;
}) {
  const [pending, start] = useTransition();
  return (
    <label className="relative shrink-0 cursor-pointer" title="החלפת תמונה">
      <TesterAvatar name={t.name} url={t.avatar_url} tone={tone} className={pending ? 'opacity-60' : undefined} />
      <span aria-hidden className="absolute -end-1 -bottom-1 grid size-6 place-items-center rounded-full bg-forest-800 text-on-dark ring-2 ring-cream-300">
        <Camera size={13} />
      </span>
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label={`החלפת התמונה של ${t.name}`}
        disabled={pending}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          start(async () => {
            const err = await uploadTesterAvatar(t.id, f);
            if (err) onError(err);
            else await onChanged();
          });
        }}
      />
    </label>
  );
}

function AvatarEditor({ tester, onChanged, onError }: { tester: TesterSummary; onChanged: () => Promise<void>; onError: (e: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const upload = (file: File) =>
    start(async () => {
      const err = await uploadTesterAvatar(tester.id, file);
      if (err) return onError(err);
      await onChanged();
    });
  const remove = () =>
    start(async () => {
      const r = await api(`/api/v1/ops/ai-testers/${tester.id}/avatar`, { method: 'DELETE' });
      if (!r.ok) return onError(r.error);
      await onChanged();
    });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <TesterAvatar name={tester.name} url={tester.avatar_url} tone={toneOf(tester)} size="lg" />
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label={`תמונה ל-${tester.name}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) upload(f);
        }}
      />
      <Button size="sm" loading={pending} onClick={() => input.current?.click()}>
        <ImagePlus size={16} /> {tester.avatar_url ? 'החלף תמונה' : 'העלאת תמונה'}
      </Button>
      {tester.avatar_url ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={remove}>
          <Trash2 size={16} /> הסר
        </Button>
      ) : null}
      <p className={cn(tMeta, 'basis-full')}>התמונה מופיעה כאן, במרכז הבודק ובכל מקום באתר שמציג את תמונת הלקוח.</p>
    </div>
  );
}

type Filter = 'all' | 'mine' | TesterMessage['kind'];
const PAGE = 20;

function dayLabel(iso: string): string {
  const fmt = (d: Date) => d.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const d = fmt(new Date(iso));
  if (d === fmt(new Date())) return 'היום';
  if (d === fmt(new Date(Date.now() - 86400000))) return 'אתמול';
  return d;
}

/** Chat wall with a fixed height: filters, day separators, latest 20 first, auto-scroll to the newest, composer below. */
function ChatPanel({
  tester,
  thread,
  onSent,
}: {
  tester: TesterSummary;
  thread: TesterMessage[] | null;
  onSent: () => Promise<void>;
}) {
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [draft, setDraft] = useState('');
  const [pending, start] = useTransition();
  const wall = useRef<HTMLDivElement>(null);

  const all = thread ?? [];
  const match = (m: TesterMessage) =>
    filter === 'all' ? true : filter === 'mine' ? m.direction === 'to_agent' : m.direction === 'from_agent' && m.kind === filter;
  const visible = all.filter(match);
  const shown = visible.slice(-limit);
  const count = (f: Filter) =>
    f === 'all' ? all.length : all.filter((m) => (f === 'mine' ? m.direction === 'to_agent' : m.direction === 'from_agent' && m.kind === f)).length;
  const filters: Array<{ id: Filter; label: string }> = [
    { id: 'all' as Filter, label: 'הכול' },
    ...(['bug', 'ux', 'idea', 'praise', 'daily', 'message'] as const).map((k) => ({ id: k as Filter, label: TESTER_REPORT_LABELS[k] })),
    { id: 'mine' as Filter, label: 'ההודעות שלי' },
  ].filter((f) => f.id === 'all' || count(f.id) > 0);

  useEffect(() => {
    const el = wall.current;
    if (el && limit === PAGE) el.scrollTop = el.scrollHeight;
  }, [thread, filter, limit]);

  const send = () =>
    start(async () => {
      if (!draft.trim()) return setErr('כתבו הודעה לפני השליחה.');
      const r = await api(`/api/v1/ops/ai-testers/${tester.id}`, { method: 'POST', body: JSON.stringify({ body: draft }) });
      if (!r.ok) return setErr(r.error);
      setErr(null);
      setDraft('');
      setFilter('all');
      setLimit(PAGE);
      await onSent();
    });

  const days = shown.map((m) => dayLabel(m.created_at));
  return (
    <section role="tabpanel" className="space-y-3" aria-label="שיחה">
      <div className="flex flex-wrap gap-2" role="group" aria-label="סינון">
        {filters.map((f) => (
          <Chip
            key={f.id}
            tone={filter === f.id ? 'forest' : 'grey'}
            aria-pressed={filter === f.id}
            onClick={() => {
              setFilter(f.id);
              setLimit(PAGE);
            }}
          >
            {f.label} <span className="opacity-70">{count(f.id)}</span>
          </Chip>
        ))}
      </div>

      <div ref={wall} className={cn(tWell, 'h-80 space-y-3 overflow-y-auto overscroll-contain p-3 sm:h-96')}>
        {thread === null ? <p className="text-sm text-ink-soft">טוען…</p> : null}
        {thread && shown.length === 0 ? <p className="py-10 text-center text-sm text-ink-soft">אין הודעות בסינון הזה.</p> : null}
        {visible.length > shown.length ? (
          <div className="flex justify-center">
            <Chip tone="grey" onClick={() => setLimit((n) => n + PAGE)}>
              הצג {Math.min(PAGE, visible.length - shown.length)} הודעות קודמות
            </Chip>
          </div>
        ) : null}
        <ul className="space-y-3">
          {shown.map((m, i) => {
            const day = days[i];
            const sep = i === 0 || day !== days[i - 1];
            const staff = m.direction === 'to_agent';
            return (
              <li key={m.id} className="space-y-3">
                {sep ? (
                  <div className="flex items-center gap-3" role="separator" aria-label={day}>
                    <span className="h-px flex-1 bg-ink-400/60" />
                    <span className="rounded-full bg-forest-800 px-2.5 py-0.5 text-xs font-bold text-on-dark">{day}</span>
                    <span className="h-px flex-1 bg-ink-400/60" />
                  </div>
                ) : null}
                <div className={cn('flex items-end gap-2', staff ? 'flex-row-reverse' : '')}>
                  {staff ? null : <TesterAvatar name={tester.name} url={tester.avatar_url} tone={toneOf(tester)} size="sm" />}
                  <div
                    className={cn(
                      'max-w-[85%] space-y-1 px-3 py-2 text-sm shadow-sm',
                      staff ? 'rounded-2xl rounded-ee-md bg-primary-700 text-on-dark' : 'rounded-2xl rounded-es-md bg-cream-300 text-ink ring-1 ring-ink-300',
                    )}
                  >
                    {staff ? null : (
                      <p className="flex flex-wrap items-center gap-2">
                        <Badge tone={m.kind === 'bug' ? 'warm' : 'soft'}>{TESTER_REPORT_LABELS[m.kind]}</Badge>
                        {m.page_path ? (
                          <code dir="ltr" className="rounded-md bg-ink-200 px-1.5 text-xs text-primary-900">
                            {m.page_path}
                          </code>
                        ) : null}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                    <p className={cn('flex items-center gap-1 text-xs', staff ? 'justify-end text-on-dark-soft' : 'text-ink-faint')}>
                      {new Date(m.created_at).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', timeStyle: 'short' })}
                      {staff ? m.read_at ? <CheckCheck size={14} aria-label="נקרא" /> : <Check size={14} aria-label="עוד לא נקרא" /> : null}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex items-end gap-2 rounded-2xl bg-cream-300 p-2 ring-1 ring-ink-400/60 backdrop-blur-md">
        <label className="min-w-0 flex-1">
          <span className="sr-only">הודעה לסוכן</span>
          <textarea
            className={cn(tField, 'min-h-11 resize-none bg-transparent ring-0 focus:ring-0')}
            rows={Math.min(4, Math.max(1, draft.split('\n').length))}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
            }}
            maxLength={6000}
            placeholder="הודעה לסוכן. הוא יראה אותה בביקור הבא."
          />
        </label>
        <Button size="sm" onClick={send} loading={pending} aria-label="שלח">
          <Send size={16} /> שלח
        </Button>
      </div>
      {err ? <Banner tone="danger" title={err} /> : null}
    </section>
  );
}
