'use client';

import { useCallback, useEffect, useState } from 'react';
import { OpsArea } from '@/components/admin/OpsArea';
import { confirmDialog } from '@/components/shared/dialogs';
import { Banner, Button, ErrorState, LoadingState } from '@/components/ui';
import { defaultPrefLabel, flushResultText, prefFormProblem } from '@/lib/ceo/pref-form';

type Pref = { id: string; kind: string; label: string; params: Record<string, unknown>; active: boolean; source?: string; expires_at?: string | null; description: string };
type Held = { id: number; kind: string; topic: string | null; text: string; deliver_after: string; created_at: string };
type Win = { start: string; end: string; reason: string };
type Data = { prefs: Pref[]; quiet: { until: string; reasons: string[]; emergencies: string } | null; nextWindows: Win[]; held: Held[] };

const CITIES: [string, string][] = [['Jerusalem', 'ירושלים'], ['Tel Aviv', 'תל אביב'], ['Haifa', 'חיפה'], ['Beer Sheva', 'באר שבע'], ['Ashdod', 'אשדוד'], ['Petach Tikvah', 'פתח תקווה'], ['Tiberias', 'טבריה'], ['Eilat', 'אילת']];
const TOPICS: [string, string][] = [['daily', 'עדכון יומי'], ['weekly', 'סיכום שבועי'], ['monthly', 'דוח חודשי'], ['cost', 'התראות עלות'], ['owner_tasks', 'תזכורות משימות'], ['agent_report', 'דיווחי סוכן התוכן'], ['dev_forward', 'עדכונים מאורי'], ['model_updates', 'מודלי AI חדשים']];
const DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const fmt = (s: string) => new Date(s).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const card = 'rounded-2xl bg-surface/85 p-4 ring-1 ring-hairline/70 shadow-float sm:p-5 [&>:first-child]:mt-0';

const field = 'mt-1 w-full min-h-11 rounded-xl bg-surface-sunken/70 px-3 py-2 text-ink ring-1 ring-hairline focus:outline-hidden focus:ring-2 focus:ring-primary-600/45';

type Place = 'now' | 'shabbat' | 'others';
type Reply = { error?: string; sent?: number; messages?: number; failed?: number; skipped?: string };
const saved = () => ({ ok: true, text: 'נשמר' });

export function GideonPrefsPanel() {
  const [d, setD] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** the result, shown in the section where the action was made */
  const [note, setNote] = useState<{ place: Place; ok: boolean; text: string } | null>(null);
  /** which action is on its way ('' = none) */
  const [running, setRunning] = useState('');
  const busy = running !== '';
  const [sh, setSh] = useState({ active: true, city: 'Jerusalem', candle_mins: 40, yom_tov: true, emergencies: 'hold' as 'hold' | 'allow' });
  const [kind, setKind] = useState<'quiet_hours' | 'quiet_until' | 'mute_topic' | 'note'>('quiet_hours');
  const [form, setForm] = useState({ label: '', from: '22:00', to: '07:00', days: [] as number[], until: '', topics: [] as string[], note: '', emergencies: 'allow' as 'hold' | 'allow' });

  const load = useCallback(async () => {
    const r = await fetch('/api/v1/admin/ceo/prefs', { credentials: 'include' }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as (Data & { error?: string }) | null | undefined;
    if (!r?.ok || !j?.prefs) return setLoadError(j?.error ?? 'אין חיבור. נסו שוב.');
    setLoadError(null);
    setD(j);
    const s = (j.prefs as Pref[]).find((p) => p.kind === 'shabbat');
    if (s) setSh({ active: s.active, city: String(s.params.city ?? 'Jerusalem'), candle_mins: Number(s.params.candle_mins ?? 40), yom_tov: s.params.yom_tov !== false, emergencies: s.params.emergencies === 'allow' ? 'allow' : 'hold' });
  }, []);
  useEffect(() => void load(), [load]);

  const post = async (place: Place, key: string, body: Record<string, unknown>, done: (j: Reply) => { ok: boolean; text: string } = saved) => {
    setRunning(key);
    setNote(null);
    try {
      const r = await fetch('/api/v1/admin/ceo/prefs', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as Reply;
      setNote({ place, ...(r.ok ? done(j) : { ok: false, text: j.error ?? 'הפעולה נכשלה. נסו שוב.' }) });
    } catch {
      setNote({ place, ok: false, text: 'אין חיבור. נסו שוב.' });
    } finally {
      setRunning('');
    }
    await load();
  };
  const result = (place: Place) => (note?.place === place ? <Banner className="mt-3" tone={note.ok ? 'success' : 'danger'} title={note.text} /> : null);

  const add = () => {
    const problem = prefFormProblem(kind, form);
    if (problem) return setNote({ place: 'others', ok: false, text: problem });
    const pref: Record<string, unknown> = { kind, label: form.label.trim() || defaultPrefLabel(kind, form, Object.fromEntries(TOPICS)), active: true };
    if (kind === 'quiet_hours') Object.assign(pref, { from: form.from, to: form.to, ...(form.days.length ? { days: form.days } : {}) });
    if (kind === 'quiet_until') pref.until = form.until ? new Date(form.until).toISOString() : '';
    if (kind === 'mute_topic') pref.topics = form.topics;
    if (kind === 'note') pref.note = form.note;
    void post('others', 'add', { action: 'add', pref, emergencies: form.emergencies });
  };

  // Nothing below may show or save defaults before the real data is here.
  if (!d) return loadError ? <ErrorState title="ההוראות לא נטענו" description={loadError} onRetry={() => void load()} /> : <LoadingState />;

  const others = d.prefs.filter((p) => p.kind !== 'shabbat');
  return (
    <div dir="rtl" className="space-y-6">
      {loadError ? <Banner tone="danger" title={loadError} action={<Button size="sm" variant="soft" onClick={() => void load()}>לנסות שוב</Button>}>מה שמוצג כאן הוא מהטעינה הקודמת.</Banner> : null}

      <OpsArea title="מצב עכשיו">
      <div className={card}>
        <p className="mt-2 text-sm">{d.quiet ? `זמן שקט עד ${fmt(d.quiet.until)}. הודעות יזומות מוחזקות${d.quiet.emergencies === 'allow' ? ' (התראות אבטחה עוברות)' : ', כולל התראות אבטחה'}.` : 'אין שקט כרגע. הודעות נשלחות כרגיל.'}</p>
        {d.held.length ? (
          <div className="mt-3">
            <p className="text-sm font-semibold">ממתינות לשליחה ({d.held.length}):</p>
            <ul className="mt-1 space-y-1 text-xs text-ink-700">
              {d.held.map((h) => <li key={h.id}>• {fmt(h.created_at)} · {h.text}</li>)}
            </ul>
            <div className="mt-2 flex gap-2">
              <Button size="sm" disabled={busy} loading={running === 'flush'} onClick={() => void post('now', 'flush', { action: 'flush_now' }, flushResultText)}>לשלוח עכשיו</Button>
              <Button size="sm" variant="grey" disabled={busy} loading={running === 'drop'} onClick={async () => { if (await confirmDialog({ title: 'למחוק את ההודעות הממתינות בלי לשלוח?', danger: true, confirmLabel: 'מחיקה' })) void post('now', 'drop', { action: 'drop_held' }, () => ({ ok: true, text: 'ההודעות נמחקו' })); }}>למחוק בלי לשלוח</Button>
            </div>
          </div>
        ) : null}
        {result('now')}
      </div>
      </OpsArea>

      <OpsArea title="שבת וחגים">
      <div className={card}>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={sh.active} onChange={(e) => setSh({ ...sh, active: e.target.checked })} /> לא לשלוח לי כלום בשבת (מהדלקת נרות עד צאת השבת)</label>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={sh.yom_tov} onChange={(e) => setSh({ ...sh, yom_tov: e.target.checked })} /> גם בחגים (יום טוב, ראש השנה, יום כיפור)</label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="text-sm">עיר (לזמני השקיעה)
            <select value={sh.city} onChange={(e) => setSh({ ...sh, city: e.target.value })} className={field}>{CITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <label className="text-sm">דקות לפני השקיעה
            <input type="number" min={0} max={60} value={sh.candle_mins} onChange={(e) => setSh({ ...sh, candle_mins: Number(e.target.value) })} className={field} />
          </label>
        </div>
        <fieldset className="mt-3 text-sm">
          <legend className="font-semibold">התראות אבטחה דחופות (נעילה, כיבוי, צ׳אט זר) בשבת:</legend>
          <label className="mt-1 flex items-center gap-2"><input type="radio" checked={sh.emergencies === 'hold'} onChange={() => setSh({ ...sh, emergencies: 'hold' })} /> לחכות גם הן לצאת השבת (ברירת מחדל)</label>
          <label className="mt-1 flex items-center gap-2"><input type="radio" checked={sh.emergencies === 'allow'} onChange={() => setSh({ ...sh, emergencies: 'allow' })} /> לשלוח מיד</label>
        </fieldset>
        <Button className="mt-3" disabled={busy} loading={running === 'shabbat'} onClick={() => void post('shabbat', 'shabbat', { action: 'save_shabbat', shabbat: sh })}>שמירה</Button>
        {result('shabbat')}
        {d.nextWindows.length ? (
          <ul className="mt-3 space-y-0.5 text-xs text-ink-600">
            {d.nextWindows.map((w) => <li key={w.start}>{w.reason === 'yom_tov' ? 'חג' : 'שבת'}: {fmt(w.start)} ← {fmt(w.end)}</li>)}
          </ul>
        ) : null}
      </div>
      </OpsArea>

      <OpsArea title="הוראות נוספות">
      <div className={card}>
        <ul className="mt-2 space-y-2 text-sm">
          {others.length ? others.map((p) => (
            <li key={p.id} className={`rounded-xl p-3 ring-1 ring-hairline ${p.active ? '' : 'opacity-50'}`}>
              <div className="font-semibold">{p.label}</div>
              <div className="text-xs text-ink-600">{p.description} · {p.source === 'gideon' ? 'נשמר דרך גדעון' : 'נוסף כאן'}</div>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="grey" disabled={busy} loading={running === `active-${p.id}`} onClick={() => void post('others', `active-${p.id}`, { action: 'set_active', id: p.id, active: !p.active })}>{p.active ? 'השבתה' : 'הפעלה'}</Button>
                <Button size="sm" variant="ghost" className="text-coral-800" disabled={busy} loading={running === `delete-${p.id}`} onClick={async () => { if (await confirmDialog({ title: 'למחוק את ההוראה?', danger: true, confirmLabel: 'מחיקה' })) void post('others', `delete-${p.id}`, { action: 'delete', id: p.id }, () => ({ ok: true, text: 'ההוראה נמחקה' })); }}>מחיקה</Button>
              </div>
            </li>
          )) : <li className="text-ink-faint">עוד אין הוראות נוספות</li>}
        </ul>

        <div className="mt-4 space-y-2 rounded-2xl bg-surface-sunken/60 p-3 text-sm">
          <div className="font-semibold">הוספה</div>
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={field}>
            <option value="quiet_hours">שעות שקט קבועות</option>
            <option value="quiet_until">שקט זמני עד…</option>
            <option value="mute_topic">לא לשלוח סוג הודעה</option>
            <option value="note">הערה לגדעון (בלי חסימה אוטומטית)</option>
          </select>
          <input aria-label="תיאור, לא חובה" maxLength={200} placeholder="תיאור במילים שלך (לא חובה)" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} className={field} />
          {kind === 'quiet_hours' ? (
            <>
              <div className="flex gap-2">
                <label className="flex-1">מ-<input type="time" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} className={field} /></label>
                <label className="flex-1">עד<input type="time" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} className={field} /></label>
              </div>
              <div className="flex flex-wrap gap-2">{DAYS.map((l, i) => (
                <label key={l} className="flex items-center gap-1"><input type="checkbox" checked={form.days.includes(i)} onChange={(e) => setForm({ ...form, days: e.target.checked ? [...form.days, i] : form.days.filter((x) => x !== i) })} />{l}</label>
              ))}<span className="text-xs text-ink-500">(בלי סימון = כל יום)</span></div>
            </>
          ) : null}
          {kind === 'quiet_until' ? <input type="datetime-local" value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} className={field} /> : null}
          {kind === 'mute_topic' ? (
            <div className="flex flex-wrap gap-2">{TOPICS.map(([v, l]) => (
              <label key={v} className="flex items-center gap-1"><input type="checkbox" checked={form.topics.includes(v)} onChange={(e) => setForm({ ...form, topics: e.target.checked ? [...form.topics, v] : form.topics.filter((x) => x !== v) })} />{l}</label>
            ))}</div>
          ) : null}
          {kind === 'note' ? <textarea aria-label="ההערה" maxLength={400} placeholder="מה גדעון צריך לזכור תמיד" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={field} /> : null}
          {kind === 'quiet_hours' || kind === 'quiet_until' ? (
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.emergencies === 'allow'} onChange={(e) => setForm({ ...form, emergencies: e.target.checked ? 'allow' : 'hold' })} /> התראות אבטחה דחופות עוברות גם בזמן הזה</label>
          ) : null}
          <Button disabled={busy} loading={running === 'add'} onClick={add}>הוספה</Button>
        </div>
        {result('others')}
      </div>
      </OpsArea>
    </div>
  );
}
