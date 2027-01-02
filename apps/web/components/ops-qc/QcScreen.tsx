'use client';

import { useCallback, useEffect, useState } from 'react';
import { OpsArea } from '@/components/admin/OpsArea';
import { opsGlassBtnClass, opsGlassBtnPrimaryClass, opsGlassCardClass } from '@/components/admin/OpsPanel';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { cn } from '@/lib/cn';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';

type Result = { id: string; label: string; description: string; status: 'ok' | 'warn' | 'fail'; value: number | null; unit?: string; detail: string; ms: number };
type Report = { productId: string; generatedAt: string; overall: Result['status']; results: Result[]; window: string };

const TONE = {
  ok: { icon: CheckCircle2, cls: 'border-secondary-400/50 bg-secondary-500/10 text-secondary-800', label: 'תקין' },
  warn: { icon: AlertTriangle, cls: 'border-accent-400/50 bg-accent-500/10 text-ink', label: 'לתשומת לב' },
  fail: { icon: XCircle, cls: 'border-coral-400/50 bg-coral-500/10 text-coral-800', label: 'דורש טיפול' },
} as const;

/** "בקרת איכות": generic, renders whatever checks the selected product registered. */
export function QcScreen() {
  const [win, setWin] = useState<'24h' | '7d'>('24h');
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (w: string) => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`/api/v1/ops/qc?window=${w}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? (r.status === 403 ? 'אין לך הרשאה לבקרת איכות במוצר הזה.' : 'לא הצלחנו לטעון.')); return; }
      setData(j as Report);
    } catch {
      setErr('אין חיבור. נסו שוב.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(win); }, [load, win]);

  const O = data ? TONE[data.overall] : null;
  return (
    <div dir="rtl" className="space-y-5">
      <OpsPageHeader
        icon={ShieldCheck}
        title="בקרת איכות"
        description="בדיקות אוטומטיות על המוצר שנבחר."
        actions={
          <>
            {(['24h', '7d'] as const).map((w) => (
              <button key={w} type="button" aria-pressed={win === w} onClick={() => setWin(w)} className={win === w ? opsGlassBtnPrimaryClass : opsGlassBtnClass}>
                {w === '24h' ? '24 שעות' : '7 ימים'}
              </button>
            ))}
            <button type="button" onClick={() => void load(win)} disabled={loading} aria-label="רענון" className={cn(opsGlassBtnClass, 'min-w-11')}>
              <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
            </button>
          </>
        }
      />

      {err && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-3xl bg-coral-100 p-4 text-coral-800">
          <span className="font-semibold">{err}</span>
          <button onClick={() => void load(win)} className={opsGlassBtnPrimaryClass}>נסו שוב</button>
        </div>
      )}

      {loading && !data && (
        <div className="grid gap-3 sm:grid-cols-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => <div key={i} className={cn(opsGlassCardClass, "h-32 animate-pulse")} />)}
        </div>
      )}

      {data && O && (
        <>
          <section className={`flex items-center gap-3 rounded-3xl border p-4 ${O.cls}`}>
            <O.icon />
            <div>
              <p className="font-extrabold">מצב כללי: {O.label}</p>
              <p className="text-xs">עודכן {new Date(data.generatedAt).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem' })}</p>
            </div>
            {loading && <Loader2 className="ms-auto animate-spin" size={18} />}
          </section>
          {data.results.length === 0 ? (
            <p className={cn(opsGlassCardClass, "p-8 text-center text-ink-soft")}>למוצר הזה עדיין לא הוגדרו בדיקות איכות.</p>
          ) : (
            <OpsArea title="הבדיקות">
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.results.map((r) => {
                const T = TONE[r.status];
                return (
                  <li key={r.id} className={cn(opsGlassCardClass, "p-4")}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3>{r.label}</h3>
                        <p className="text-xs text-ink-soft">{r.description}</p>
                      </div>
                      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${T.cls}`}><T.icon size={14} />{T.label}</span>
                    </div>
                    <p className="mt-3 text-3xl font-extrabold text-ink">{r.value ?? 'אין נתון'}<span className="ms-1 text-sm font-semibold text-ink-soft">{r.unit}</span></p>
                    <p className="text-sm text-ink-soft">{r.detail}</p>
                  </li>
                );
              })}
            </ul>
            </OpsArea>
          )}
        </>
      )}
    </div>
  );
}
