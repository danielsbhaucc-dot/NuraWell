'use client';

import { useState } from 'react';
import { confirmDialog } from '@/components/shared/dialogs';
import { Banner, Button, Input, inputClass } from '@/components/ui';
import { cn } from '@/lib/cn';

const MAX_DAYS = 60;
const MAX_TITLE = 80;
const MAX_BODY = 400;

/** Same actions Gideon has: pause notifications, send an in-app notification in Almog's voice. */
export function UserQuickActions({ userId }: { userId: string | null }) {
  const [days, setDays] = useState('7');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState<'pause' | 'notify' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  if (!userId) return null;

  const call = async (payload: { action: 'pause' | 'notify' } & Record<string, unknown>, okText: string): Promise<boolean> => {
    setResult(null);
    setBusy(payload.action);
    try {
      const r = await fetch(`/api/v1/admin/users/${userId}/quick-actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      setResult(r.ok ? { ok: true, text: okText } : { ok: false, text: d.error ?? 'הפעולה נכשלה. אפשר לנסות שוב.' });
      return r.ok;
    } catch {
      setResult({ ok: false, text: 'אין תקשורת עם השרת, ולא ידוע אם הפעולה בוצעה. כדאי לבדוק לפני ניסיון נוסף.' });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const n = /^\d+$/.test(days) ? Number(days) : NaN;
  const daysOk = n >= 0 && n <= MAX_DAYS;
  const cleanTitle = title.trim();
  const cleanBody = body.trim();

  const pause = async () => {
    const forDays = n === 1 ? 'ליום אחד' : `ל-${n} ימים`;
    if (n > 0 && !(await confirmDialog({ title: `להשהות התראות ${forDays}?`, message: 'אלמוג לא ישלח למשתמש התראות בזמן הזה.', tone: 'warning', confirmLabel: 'השהיה', cancelLabel: 'ביטול' }))) return;
    await call({ action: 'pause', days: n }, n ? `ההתראות הושהו ${forDays}` : 'ההתראות חודשו');
  };
  const notify = async () => {
    if (!(await confirmDialog({ title: 'לשלוח את ההתראה עכשיו?', message: `${cleanTitle}\n${cleanBody}`, tone: 'warning', confirmLabel: 'שליחה', cancelLabel: 'ביטול' }))) return;
    if (await call({ action: 'notify', title: cleanTitle, body: cleanBody }, 'ההתראה נשלחה')) {
      setTitle('');
      setBody('');
    }
  };

  return (
    <div dir="rtl" className="space-y-4 rounded-2xl bg-surface ring-1 ring-hairline/70 px-4 py-3 text-sm shadow-xs">
      <p className="font-semibold text-ink">פעולות מהירות</p>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="quick-pause-days">השהיית התראות, בימים</label>
          <div className="w-20"><Input id="quick-pause-days" type="number" inputMode="numeric" min={0} max={MAX_DAYS} step={1} value={days} onChange={(e) => setDays(e.target.value)} disabled={busy !== null} aria-invalid={!daysOk} aria-describedby="quick-pause-hint" /></div>
          <Button variant="secondary" loading={busy === 'pause'} disabled={busy !== null || !daysOk} onClick={() => void pause()}>
            {n === 0 ? 'חידוש התראות' : 'השהיה'}
          </Button>
        </div>
        <p id="quick-pause-hint" className={cn('text-xs', daysOk ? 'text-ink-soft' : 'font-semibold text-coral-800')}>מספר שלם בין 0 ל-{MAX_DAYS}. אפס מחדש את ההתראות.</p>
      </div>
      <div className="space-y-2">
        <label className="block">
          <span className="flex justify-between gap-2"><span>כותרת ההתראה</span><bdi className="text-xs tabular-nums text-ink-soft">{title.length}/{MAX_TITLE}</bdi></span>
          <Input value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} disabled={busy !== null} className="mt-1" />
        </label>
        <label className="block">
          <span className="flex justify-between gap-2"><span>תוכן, בקול של אלמוג</span><bdi className="text-xs tabular-nums text-ink-soft">{body.length}/{MAX_BODY}</bdi></span>
          <textarea value={body} maxLength={MAX_BODY} rows={3} onChange={(e) => setBody(e.target.value)} disabled={busy !== null} className={cn(inputClass, 'mt-1 py-2.5')} />
        </label>
        <Button loading={busy === 'notify'} disabled={busy !== null || cleanTitle.length < 2 || cleanBody.length < 2} onClick={() => void notify()}>
          שליחת התראה
        </Button>
      </div>
      {result ? <Banner tone={result.ok ? 'success' : 'danger'} title={result.text} /> : null}
    </div>
  );
}
