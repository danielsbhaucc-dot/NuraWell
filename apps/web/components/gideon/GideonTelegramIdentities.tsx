'use client';

import { useCallback, useState } from 'react';
import { useRealtimePing } from '@/lib/hooks/useLiveRefresh';
import { confirmDialog } from '@/components/shared/dialogs';
import { StepUpDialog } from '@/components/admin/StepUpDialog';
import { Banner, Button } from '@/components/ui';

type Row = { from_id: string; status: 'pending' | 'allowed' | 'blocked' | 'expired'; attempts: number; created_at: string; decided_at: string | null; decided_by: string | null; reason: string | null };
type Act = { action: 'allow' | 'block' | 'unblock'; from_id: string };
const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '—');
const tail = (id: string) => `…${id.slice(-4)}`;
const LABEL: Record<Row['status'], string> = { pending: 'ממתין לאימות', allowed: 'מאומת', blocked: 'חסום', expired: 'פג תוקף (ייחסם)' };
const WHY: Record<string, string> = { failed: '3 קודים שגויים', timeout: 'לא אומת בזמן', ops: 'נחסם ב-Ops' };

/** Extra Telegram accounts for Gideon: verify, block, unblock. Approve/unblock need Face ID or phone QR. */
export function GideonTelegramIdentities() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Act | null>(null);
  const [running, setRunning] = useState<Act | null>(null);
  const isRunning = (a: Act['action'], id: string) => running?.action === a && running.from_id === id;

  const load = useCallback(async () => {
    const r = await fetch('/api/v1/admin/ceo/telegram-identities', { credentials: 'include' }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok || !d) return setLoadError('רשימת החשבונות לא נטענה.');
    setLoadError(null);
    setRows(d.identities ?? []);
  }, []);
  // cost: no polling — a DB trigger pings the private, admin-only Realtime topic on any identity change.
  useRealtimePing('gideon-identities', () => { void load(); }, 30_000);

  const run = async (a: Act) => {
    setNote(null);
    setRunning(a);
    try {
      const r = await fetch('/api/v1/admin/ceo/telegram-identities', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 403 && d.stepUp) return setPending(a);
      setNote({ ok: r.ok, text: r.ok ? 'בוצע' : (d.error ?? 'הפעולה נכשלה. נסו שוב.') });
    } catch {
      setNote({ ok: false, text: 'אין חיבור. נסו שוב.' });
    } finally {
      setRunning(null);
    }
    await load();
  };

  return (
    <section className="rounded-2xl bg-surface/85 p-4 ring-1 ring-hairline/70 shadow-float sm:p-5" dir="rtl">
      <h2 className="font-display text-base font-bold text-ink">חשבונות טלגרם נוספים</h2>
      <p className="mt-1 text-sm text-ink-600">חשבון לא מוכר מקבל קוד חד-פעמי למייל שלך (10 דקות, 3 ניסיונות). נכשל? נחסם, וגדעון שותק מולו. שחרור רק מכאן.</p>
      {note ? <Banner className="mt-2" tone={note.ok ? 'success' : 'danger'} title={note.text} /> : null}
      {loadError ? <Banner className="mt-2" tone="danger" title={loadError} action={<Button size="sm" variant="soft" onClick={() => void load()}>לנסות שוב</Button>} /> : null}
      <ul className="mt-3 space-y-2 text-sm">
        {!rows ? (loadError ? null : <li className="text-ink-600">טוען…</li>) : rows.length ? rows.map((r) => (
          <li key={r.from_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-sunken/60 px-3 py-2">
            <span>
              {LABEL[r.status]} · חשבון {tail(r.from_id)} · {fmt(r.created_at)}
              {r.status === 'blocked' && r.reason ? ` · ${WHY[r.reason] ?? r.reason}` : ''}
            </span>
            <span className="flex gap-2">
              {r.status === 'pending' || r.status === 'expired' ? (
                <Button size="sm" disabled={!!running} loading={isRunning('allow', r.from_id)} onClick={() => void run({ action: 'allow', from_id: r.from_id })}>זה אני, לאשר</Button>
              ) : null}
              {r.status !== 'blocked' ? (
                <Button size="sm" variant="ghost" className="text-coral-800" disabled={!!running} loading={isRunning('block', r.from_id)} onClick={async () => { if (await confirmDialog({ title: 'לחסום את החשבון?', message: 'גדעון יפסיק לענות לו לגמרי.', danger: true, confirmLabel: 'חסימה' })) void run({ action: 'block', from_id: r.from_id }); }}>חסימה</Button>
              ) : (
                <Button size="sm" variant="grey" disabled={!!running} loading={isRunning('unblock', r.from_id)} onClick={() => void run({ action: 'unblock', from_id: r.from_id })}>שחרור החסימה</Button>
              )}
            </span>
          </li>
        )) : <li className="text-ink-600">אין חשבונות נוספים.</li>}
      </ul>
      <StepUpDialog
        open={!!pending}
        purpose="ops.sensitive"
        reason={pending?.action === 'unblock' ? 'שחרור חסימה של חשבון טלגרם' : 'אישור חשבון טלגרם חדש לגדעון'}
        onClose={() => setPending(null)}
        onVerified={() => { const a = pending; setPending(null); if (a) void run(a); }}
      />
    </section>
  );
}
