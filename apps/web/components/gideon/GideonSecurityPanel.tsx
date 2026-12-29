'use client';

import { useCallback, useEffect, useState } from 'react';
import { confirmDialog } from '@/components/shared/dialogs';
import { GideonTelegramIdentities } from './GideonTelegramIdentities';
import { Banner, Button } from '@/components/ui';

type State = { disabled: boolean; locked_until: string | null; stepup_trust_minutes: number; reverify_minutes: number; trusted_until: string | null; last_verified_at: string | null };
type Device = { id: string; label: string; created_at: string; last_used_at: string | null };
type Req = { id: string; replace: boolean; created_at: string };
type Place = 'requests' | 'state' | 'devices' | 'times';
const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '—');

/** Ops side of Gideon security. Face ID itself always happens in Telegram (Mini App), never here. */
export function GideonSecurityPanel() {
  const [st, setSt] = useState<State | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** the result, shown in the section where the action was made */
  const [note, setNote] = useState<{ place: Place; ok: boolean; text: string } | null>(null);
  /** which action is on its way ('' = none) */
  const [running, setRunning] = useState('');
  const busy = running !== '';
  const [trust, setTrust] = useState(240);
  const [reverify, setReverify] = useState(1440);

  const load = useCallback(async (): Promise<State | null> => {
    const r = await fetch('/api/v1/admin/ceo/security', { credentials: 'include' }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok || !d?.state) {
      setLoadError(d?.error ?? 'מצב האבטחה לא נטען.');
      return null;
    }
    setLoadError(null);
    setSt(d.state);
    setDevices(d.devices);
    setReqs(d.requests);
    setTrust(d.state.stepup_trust_minutes);
    setReverify(d.state.reverify_minutes);
    return d.state as State;
  }, []);
  useEffect(() => void load(), [load]);

  /** `check` compares the fresh state with what was asked for, so "כובה" is never shown when it isn't. */
  const post = async (place: Place, key: string, body: Record<string, unknown>, done = 'בוצע', check?: (s: State) => boolean) => {
    setNote(null);
    setRunning(key);
    try {
      const r = await fetch('/api/v1/admin/ceo/security', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      const fresh = await load();
      if (!r.ok) setNote({ place, ok: false, text: d.error ?? 'הפעולה נכשלה. נסו שוב.' });
      else if (d.sentToTelegram) setNote({ place, ok: true, text: '📲 נשלח לטלגרם. הפעולה תושלם אחרי אישור שם עם Face ID.' });
      else if (check && !fresh) setNote({ place, ok: false, text: 'הפעולה נשלחה, אבל לא הצלחנו לוודא שהושלמה. רעננו ובדקו.' });
      else if (check && fresh && !check(fresh)) setNote({ place, ok: false, text: 'הפעולה לא נכנסה לתוקף. נסו שוב.' });
      else setNote({ place, ok: true, text: done });
    } catch {
      setNote({ place, ok: false, text: 'לא התקבלה תשובה. בדקו את המצב ונסו שוב.' });
    } finally {
      setRunning('');
    }
  };
  const result = (place: Place) => (note?.place === place ? <Banner className="mt-3" tone={note.ok ? 'success' : 'danger'} title={note.text} /> : null);

  const locked = st?.locked_until && Date.parse(st.locked_until) > Date.now();
  return (
    <div dir="rtl" className="space-y-6">
      {loadError ? <Banner tone="danger" title={loadError} action={<Button size="sm" variant="soft" onClick={() => void load()}>לנסות שוב</Button>} /> : null}
      {result('requests')}

      {reqs.length ? (
        <section className="rounded-3xl border-2 border-hairline border-s-4 border-s-accent-600 bg-surface/85 p-5">
          <h2 className="text-lg font-bold">🔔 בקשות רישום Face ID מגדעון</h2>
          {reqs.map((r) => (
            <div key={r.id} className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm">{r.replace ? 'החלפת מכשיר (הקודמים יוסרו)' : 'רישום מכשיר'} · {fmt(r.created_at)}</span>
              <span className="flex gap-2">
                <Button size="sm" disabled={busy} loading={running === `approve-${r.id}`} onClick={() => void post('requests', `approve-${r.id}`, { action: 'approve_device', id: r.id })}>✅ אשר</Button>
                <Button size="sm" variant="grey" disabled={busy} loading={running === `reject-${r.id}`} onClick={() => void post('requests', `reject-${r.id}`, { action: 'reject_device', id: r.id }, 'הבקשה נדחתה')}>❌ דחה</Button>
              </span>
            </div>
          ))}
          <p className="mt-2 text-xs text-ink-600">אחרי האישור גדעון ישלח בטלגרם כפתור רישום חד-פעמי (10 דקות).</p>
        </section>
      ) : null}

      <section className="rounded-3xl border border-ink-200 bg-glass/85 backdrop-blur-md p-5">
        <h2 className="text-lg font-bold">מצב</h2>
        {st ? (
          <p className="mt-2 text-sm">
            {st.disabled ? '⛔ גדעון כבוי' : locked ? `🔒 נעול עד ${fmt(st.locked_until)}` : '✅ פעיל'} · חלון אמון עד: {fmt(st.trusted_until)} · אימות אחרון: {fmt(st.last_verified_at)}
          </p>
        ) : (
          <p className="mt-2 text-sm text-ink-600">{loadError ? 'המצב לא ידוע. אפשר לכבות גם עכשיו.' : 'טוען…'}</p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <Button variant="danger" disabled={busy} loading={running === 'kill'} onClick={async () => { if (await confirmDialog({ title: 'לכבות את גדעון עכשיו?', message: 'כל הפעולות הממתינות יבוטלו.', danger: true, confirmLabel: 'כבה' })) void post('state', 'kill', { action: 'kill', reason: 'Ops kill switch' }, 'גדעון כובה', (s) => s.disabled); }}>
            ⛔ כיבוי מיידי
          </Button>
          {st?.disabled || locked ? (
            <Button disabled={busy} loading={running === 'unlock'} onClick={() => void post('state', 'unlock', { action: 'unlock' }, 'גדעון שוחרר ופועל', (s) => !s.disabled)}>
              🔓 שחרר והפעל {devices.length ? '(Face ID בטלגרם)' : ''}
            </Button>
          ) : null}
        </div>
        {result('state')}
      </section>

      <GideonTelegramIdentities />

      {/* Before the data is here these would show defaults as if they were the real settings. */}
      {st ? (
      <>
      <section className="rounded-3xl border border-ink-200 bg-glass/85 backdrop-blur-md p-5">
        <h2 className="text-lg font-bold">מכשירים עם Face ID</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {devices.length ? devices.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-2">
              <span>📱 {k.label || 'מכשיר'} · נרשם {fmt(k.created_at)} · שימוש אחרון {fmt(k.last_used_at)}</span>
              <Button size="sm" variant="ghost" className="text-coral-800" disabled={busy} loading={running === `remove-${k.id}`} onClick={async () => { if (await confirmDialog({ title: 'להסיר את המכשיר?', message: 'האישור יישלח לטלגרם.', danger: true, confirmLabel: 'הסר' })) void post('devices', `remove-${k.id}`, { action: 'remove_key', id: k.id }); }}>הסר</Button>
            </li>
          )) : <li>עוד לא נרשם מכשיר. עד אז פעולות רגישות חסומות.</li>}
        </ul>
        <Button className="mt-3" disabled={busy} loading={running === 'new_device'} onClick={() => void post('devices', 'new_device', { action: 'new_device', replace: devices.length > 0 })}>
          {devices.length ? 'החלפת מכשיר (שליחת כפתור רישום לטלגרם)' : 'רישום Face ID (שליחת כפתור לטלגרם)'}
        </Button>
        {result('devices')}
      </section>

      <section className="rounded-3xl border border-ink-200 bg-glass/85 backdrop-blur-md p-5">
        <h2 className="text-lg font-bold">זמנים</h2>
        <label className="mt-3 block text-sm">חלון אמון אחרי Face ID (דקות)
          <input type="number" min={0} max={1440} value={trust} onChange={(e) => setTrust(Number(e.target.value))} className="mt-1 w-full rounded-xl border px-3 py-2" />
        </label>
        <label className="mt-3 block text-sm">אימות תקופתי לכל אישור (דקות, 0 = כבוי)
          <input type="number" min={0} max={20160} value={reverify} onChange={(e) => setReverify(Number(e.target.value))} className="mt-1 w-full rounded-xl border px-3 py-2" />
        </label>
        <Button className="mt-3" disabled={busy} loading={running === 'trust'} onClick={() => void post('times', 'trust', { action: 'trust', trust_minutes: trust, reverify_minutes: reverify })}>
          שמירה (אישור ב-Face ID בטלגרם)
        </Button>
        {result('times')}
      </section>
      </>
      ) : null}
    </div>
  );
}
