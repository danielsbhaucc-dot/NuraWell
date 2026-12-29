'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Save, Trash2 } from 'lucide-react';
import type { GideonSettings } from '@/lib/module-api/gideon/lib-ceo-settings';
import { Button, ErrorState, LoadingState } from '@/components/ui';
import { opsInputClass } from '@/components/admin/OpsPanel';

type Recipient = { chat_id: string; label: string };
const TOPICS: Array<[keyof GideonSettings['alert_topics'], string]> = [
  ['daily', 'עדכון יומי'],
  ['weekly', 'סיכום שבועי'],
  ['monthly', 'דוח חודשי'],
  ['cost', 'התראת חריגת עלות'],
  ['owner_tasks', 'תזכורות משימות שלי'],
];

/** /ops/ceo/settings — Gideon: cost-alert thresholds, digest time, topics, recipients, tokens. */
export function GideonSettingsPanel() {
  const [s, setS] = useState<GideonSettings | null>(null);
  const [token, setToken] = useState('');
  const [secret, setSecret] = useState('');
  const [clear, setClear] = useState<{ token: boolean; secret: boolean }>({ token: false, secret: false });
  const [newR, setNewR] = useState<Recipient>({ chat_id: '', label: '' });
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' | 'error'; msg?: string }>({ kind: 'idle' });

  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await fetch('/api/v1/admin/gideon-settings', { cache: 'no-store' });
      const j = (await r.json().catch(() => ({}))) as { settings?: GideonSettings; error?: string };
      if (r.ok && j.settings) setS(j.settings);
      else setLoadError(j.error ?? 'נסו שוב בעוד רגע.');
    } catch {
      setLoadError('אין חיבור. נסו שוב.');
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (!s && loadError) return <ErrorState title="ההגדרות לא נטענו" description={loadError} onRetry={() => void load()} />;
  if (!s) return <LoadingState />;

  const set = (p: Partial<GideonSettings>) => {
    setS({ ...s, ...p });
    setState({ kind: 'idle' });
  };
  const numField = (label: string, k: 'cost_ratio_threshold' | 'cost_min_delta_usd' | 'cost_per_user_min_delta_usd' | 'cost_max_single_user_share', step: number, hint: string) => (
    <label className="text-sm">
      <span className="block font-semibold text-ink">{label}</span>
      <input type="number" step={step} className={`mt-1 ${opsInputClass}`} value={s[k]} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<GideonSettings>)} />
      <span className="block text-xs text-ink-faint">{hint}</span>
    </label>
  );

  const addRecipient = () => {
    if (!/^-?\d{3,20}$/.test(newR.chat_id.trim())) return setState({ kind: 'error', msg: 'Chat ID חייב להיות מספר (אפשר עם מינוס לקבוצה)' });
    if (s.recipients.some((r) => r.chat_id === newR.chat_id.trim())) return;
    set({ recipients: [...s.recipients, { chat_id: newR.chat_id.trim(), label: newR.label.trim() }] });
    setNewR({ chat_id: '', label: '' });
  };

  const save = async () => {
    setState({ kind: 'saving' });
    const { telegram_bot_token_hint: _a, telegram_webhook_secret_hint: _b, updated_at: _c, ...rest } = s;
    const body: Record<string, unknown> = { ...rest };
    if (token.trim()) body.telegram_bot_token = token.trim();
    else if (clear.token) body.telegram_bot_token = '';
    if (secret.trim()) body.telegram_webhook_secret = secret.trim();
    else if (clear.secret) body.telegram_webhook_secret = '';
    const res = await fetch('/api/v1/admin/gideon-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) return setState({ kind: 'error', msg: 'אין חיבור. ההגדרות לא נשמרו.' });
    const j = (await res.json().catch(() => ({}))) as { settings?: GideonSettings | null; error?: string };
    if (!res.ok) return setState({ kind: 'error', msg: j.error ?? 'השמירה נכשלה' });
    if (j.settings) setS(j.settings);
    setToken('');
    setSecret('');
    setClear({ token: false, secret: false });
    setState({ kind: 'saved' });
  };

  const card = 'rounded-2xl bg-surface/85 p-4 ring-1 ring-hairline/70 shadow-float sm:p-5';
  return (
    <div dir="rtl" className="flex flex-col gap-4">
      <section className={card}>
        <h2 className="mb-1 font-display text-base font-bold text-ink">מתי להתריע על עלות</h2>
        <p className="mb-3 text-xs text-ink-faint">גדעון משווה את אתמול ל-14 הימים שלפניו. אם משתמש אחד אחראי לרוב העלות, הוא לא מתריע.</p>
        <div className="grid grid-cols-2 gap-3">
          {numField('פי כמה מהרגיל', 'cost_ratio_threshold', 0.1, 'ברירת מחדל 2.5')}
          {numField('תוספת מינימלית לרכיב ($)', 'cost_min_delta_usd', 0.05, 'ברירת מחדל 0.25')}
          {numField('תוספת מינימלית למשתמש פעיל ($)', 'cost_per_user_min_delta_usd', 0.01, 'ברירת מחדל 0.02')}
          {numField('חלק מקסימלי של משתמש יחיד', 'cost_max_single_user_share', 0.05, 'מעל זה, נחשב משתמש כבד ולא באג (0.6)')}
        </div>
      </section>

      <section className={card}>
        <h2 className="mb-2 font-display text-base font-bold text-ink">עדכונים ונושאים</h2>
        <label className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary-600" checked={s.digest_enabled} onChange={(e) => set({ digest_enabled: e.target.checked })} /> לשלוח עדכונים בטלגרם</label>
        <p className="mb-1 ps-6 text-xs text-ink-faint">כיבוי עוצר גם את התראות העלות ואת תזכורות המשימות.</p>
        <label className="mt-1 block text-sm">
          <span className="font-semibold text-ink">שעת העדכון (שעון ישראל)</span>
          <select className={`mt-1 sm:w-40 ${opsInputClass}`} value={s.digest_hour} onChange={(e) => set({ digest_hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
        </label>
        <div className="mt-2 grid grid-cols-2 gap-1">
          {TOPICS.map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 py-1 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-primary-600" checked={s.alert_topics[k]} onChange={(e) => set({ alert_topics: { ...s.alert_topics, [k]: e.target.checked } })} /> {label}
            </label>
          ))}
        </div>
      </section>

      <section className={card}>
        <h2 className="mb-1 font-display text-base font-bold text-ink">נמענים</h2>
        <p className="mb-2 text-xs text-ink-faint">מקבלים עדכונים והתראות בלבד. מתן פקודות לגדעון נשאר רק לצ&apos;אטים המורשים בהגדרות השרת.</p>
        <ul className="mb-2 divide-y divide-ink-100">
          {s.recipients.length === 0 ? <li className="py-1 text-sm text-ink-faint">אין נמענים נוספים</li> : null}
          {s.recipients.map((r) => (
            <li key={r.chat_id} className="flex items-center justify-between py-1.5 text-sm">
              <span><span className="font-semibold">{r.label || 'ללא שם'}</span> <span dir="ltr" className="font-mono text-ink-faint">{r.chat_id}</span></span>
              <button type="button" aria-label={`הסר ${r.label || r.chat_id}`} onClick={() => set({ recipients: s.recipients.filter((x) => x.chat_id !== r.chat_id) })} className="grid size-11 place-items-center rounded-lg text-coral-700 hover:bg-coral-500/10"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <input dir="ltr" placeholder="Chat ID" className={`max-w-36 ${opsInputClass}`} value={newR.chat_id} onChange={(e) => setNewR({ ...newR, chat_id: e.target.value })} />
          <input placeholder="שם (לא חובה)" className={`flex-1 ${opsInputClass}`} value={newR.label} onChange={(e) => setNewR({ ...newR, label: e.target.value })} />
          <Button type="button" variant="grey" onClick={addRecipient} className="shrink-0"><Plus className="h-4 w-4" aria-hidden /> הוספה</Button>
        </div>
      </section>

      <section className={card}>
        <h2 className="mb-1 flex items-center gap-2 font-display text-base font-bold text-ink"><KeyRound className="h-4 w-4" /> טוקנים</h2>
        <p className="mb-2 text-xs text-ink-faint">נשמרים מוצפנים, ומוצגות רק 4 הספרות האחרונות. שדה ריק לא משנה כלום.</p>
        {([
          ['טוקן בוט טלגרם', s.telegram_bot_token_hint, token, setToken, 'token'],
          ['סוד webhook של טלגרם', s.telegram_webhook_secret_hint, secret, setSecret, 'secret'],
        ] as const).map(([label, hint, val, setVal, k]) => (
          <div key={k} className="mb-2">
            <span className="block text-sm font-semibold text-ink">{label} <span dir="ltr" className="font-mono text-xs text-ink-faint">{hint ?? '(מהגדרות השרת / לא מוגדר)'}</span></span>
            <div className="mt-1 flex gap-2">
              <input type="password" autoComplete="new-password" dir="ltr" placeholder="ערך חדש" className={`flex-1 ${opsInputClass}`} value={val} onChange={(e) => { setVal(e.target.value); setState({ kind: 'idle' }); }} />
              {hint ? (
                <label className="flex items-center gap-1 text-xs text-coral-800"><input type="checkbox" checked={clear[k]} onChange={(e) => setClear({ ...clear, [k]: e.target.checked })} /> למחוק</label>
              ) : null}
            </div>
          </div>
        ))}
        <p className="text-xs text-ink-faint">אחרי החלפת סוד ה-webhook צריך לעדכן אותו גם בטלגרם (setWebhook).</p>
      </section>

      <div className="flex items-center gap-3">
        <Button type="button" onClick={save} loading={state.kind === 'saving'}>
          {state.kind === 'saving' ? null : <Save className="h-4 w-4" aria-hidden />} שמירה
        </Button>
        {state.kind === 'saved' ? <span role="status" className="text-sm text-primary-800">נשמר</span> : null}
        {state.kind === 'error' ? <span role="alert" className="text-sm text-coral-800">{state.msg}</span> : null}
      </div>
    </div>
  );
}
