'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FileText, Loader2, Receipt, RefreshCw, TrendingUp, Wallet, Users, UserPlus } from 'lucide-react';
import { OpsArea } from '@/components/admin/OpsArea';
import { opsGlassBtnClass } from '@/components/admin/OpsPanel';
import type { CostLedgerPayload } from '@/lib/admin/cost-ledger';

const ils = (n: number | null | undefined, d = 2) => (n == null ? '—' : `₪${n.toLocaleString('he-IL', { minimumFractionDigits: d, maximumFractionDigits: d })}`);
const MONTHS_HE = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
const monthLabel = (m: string) => `${MONTHS_HE[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const SOURCE_LABEL: Record<string, string> = { invoice: 'לפי חשבונית', estimate: 'הערכה עד חשבונית', metered: 'לפי שימוש בפועל', free: 'חינמי', subscription: 'מנוי' };
const CAT_LABEL: Record<string, string> = { ai: 'AI', infra: 'תשתית', tools: 'כלי יצירה', domain: 'דומיין', other: 'אחר' };

function Kpi({ icon: Icon, label, value, sub }: { icon: typeof Wallet; label: string; value: string; sub?: string }) {
  return (
    <div className="bg-surface p-4">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink-soft"><Icon className="h-4 w-4" aria-hidden />{label}</div>
      <div className="mt-1 text-2xl font-extrabold tabular-nums text-ink"><bdi dir="ltr">{value}</bdi></div>
      {sub ? <div className="mt-1 text-[13px] leading-snug text-ink-soft">{sub}</div> : null}
    </div>
  );
}

export function AdminCostLedger() {
  const [data, setData] = useState<CostLedgerPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch('/api/v1/admin/costs/ledger', { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      setData((await r.json()) as CostLedgerPayload);
    } catch {
      setError('לא הצלחנו לטעון את ספר העלויות. נסה שוב.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (loading && !data) {
    return <div className="flex items-center justify-center gap-2 rounded-3xl bg-surface shadow-float ring-1 ring-hairline/70 p-8 text-sm text-ink-soft"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />טוען עלויות וקבלות…</div>;
  }
  if (error && !data) {
    return (
      <div className="rounded-xl bg-coral-100 px-3 py-2 text-sm font-medium text-coral-800">
        {error} <button type="button" onClick={() => void load()} className="underline">רענון</button>
      </div>
    );
  }
  if (!data) return null;
  const cur = data.current;
  const maxMonth = Math.max(1, ...data.months.map((m) => (m.partial ? data.projectedCurrentIls : m.totalIls)));
  const flags = [...data.missing.map((f) => ({ ...f, kind: 'קבלה חסרה' })), ...data.spikes.map((f) => ({ ...f, kind: 'קפיצה' }))];

  return (
    <OpsArea
      title="העלות החודשית"
      actions={
        <button type="button" onClick={() => void load()} disabled={loading} className={opsGlassBtnClass}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden />רענון
        </button>
      }
    >

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl bg-hairline/70 shadow-float ring-1 ring-hairline/70 lg:grid-cols-4">
        <Kpi icon={Wallet} label={`סה״כ ${monthLabel(cur.month)} עד היום`} value={ils(cur.totalIls)} sub={`צפי לסוף החודש: ${ils(data.projectedCurrentIls)}, חודש הבא: ${ils(data.projectedNextIls)}`} />
        <Kpi icon={Users} label="עלות למשתמש פעיל (חציון)" value={ils(cur.perActiveMedianIls)} sub={`ממוצע ${ils(cur.perActiveMeanIls)}, ${cur.activeUsers} פעילים`} />
        <Kpi icon={TrendingUp} label="עלות למשתמש משלם" value={ils(cur.perPayingIls)} sub={`${cur.payingUsers} משלמים`} />
        <Kpi icon={UserPlus} label="עלות שולית למשתמש נוסף" value={ils(cur.marginalIls)} sub="רק מה שגדל עם כל משתמש" />
      </div>

      {flags.length ? (
        <ul className="space-y-1.5">
          {flags.map((f, i) => (
            <li key={i} className="flex items-start gap-2 rounded-xl bg-accent-100 px-3 py-2.5 text-sm text-accent-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span><b>{f.kind}, {f.label}:</b> {f.message}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="rounded-3xl bg-surface shadow-float ring-1 ring-hairline/70 p-4">
        <h3 className="mb-3 text-base font-extrabold text-ink">העלות בארבעת החודשים האחרונים</h3>
        <div className="space-y-2">
          {data.months.map((m) => {
            const v = m.partial ? data.projectedCurrentIls : m.totalIls;
            return (
              <div key={m.month} className="flex items-center gap-2 text-xs">
                <span className="w-14 shrink-0 font-bold text-ink-soft">{monthLabel(m.month)}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                  <div className={`h-full rounded-full ${m.partial ? 'bg-primary-400' : 'bg-primary-700'}`} style={{ width: `${(v / maxMonth) * 100}%` }} />
                </div>
                <span className="w-36 shrink-0 text-start font-bold text-ink" dir="ltr">{ils(m.totalIls)}{m.partial ? ` → ${ils(data.projectedCurrentIls, 0)}` : ''}</span>
                <span className="hidden w-28 shrink-0 text-ink-soft sm:block">{m.activeUsers} פעילים, {ils(m.perActiveMedianIls)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto rounded-3xl bg-surface shadow-float ring-1 ring-hairline/70">
        <table className="w-full min-w-[560px] text-sm">
          <caption className="p-3 text-start text-base font-extrabold text-ink">על מה משלמים, {monthLabel(cur.month)}</caption>
          <thead className="text-xs text-ink-soft"><tr><th className="p-2 text-start">ספק</th><th className="p-2 text-start">שירות</th><th className="p-2 text-start">סוג</th><th className="p-2 text-start">מקור המספר</th><th className="p-2 text-end">החודש</th></tr></thead>
          <tbody>
            {cur.byVendor.map((v) => (
              <tr key={v.vendor} className="border-t border-hairline">
                <td className="p-2 font-bold text-ink">{v.label}{v.plan ? <span className="ms-1 text-xs font-normal text-ink-soft">({v.plan})</span> : null}</td>
                <td className="p-2 text-xs text-ink-soft">{v.service}</td>
                <td className="p-2 text-xs">{CAT_LABEL[v.category]}, {v.kind === 'fixed' ? 'קבוע' : 'לפי שימוש'}</td>
                <td className="p-2 text-xs text-ink-soft">{SOURCE_LABEL[v.source]}{v.cashOutIls > 0 ? `, טעינת קרדיט ${ils(v.cashOutIls)}` : ''}</td>
                <td className="p-2 text-start font-bold" dir="ltr">{ils(v.ils)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-hairline font-extrabold"><td className="p-2" colSpan={4}>סה״כ (קבוע {ils(cur.fixedIls)}, משתנה {ils(cur.variableIls)})</td><td className="p-2 text-start" dir="ltr">{ils(cur.totalIls)}</td></tr></tfoot>
        </table>
      </div>

      <div className="rounded-3xl bg-surface shadow-float ring-1 ring-hairline/70 p-4">
        <h3 className="mb-2 flex items-center gap-2 text-base font-extrabold text-ink"><Receipt className="h-4 w-4" aria-hidden />קבלות שנקלטו</h3>
        {data.receipts.length === 0 ? <p className="text-sm text-ink-soft">עוד לא נקלטו קבלות בתקופה.</p> : (
          <ul className="divide-y divide-hairline/60">
            {data.receipts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="w-20 shrink-0 text-xs text-ink-soft" dir="ltr">{r.date ?? 'בלי תאריך'}</span>
                <span className="font-bold text-ink">{r.vendorLabel}</span>
                {r.plan ? <span className="text-xs text-ink-soft">{r.plan}</span> : null}
                <span className="font-bold" dir="ltr">{r.amount == null ? 'ללא סכום' : `${r.amount} ${r.currency ?? ''}`}</span>
                {r.ils != null && r.currency !== 'ILS' ? <span className="text-xs text-ink-soft" dir="ltr">≈ {ils(r.ils)}</span> : null}
                {r.vatIls ? <span className="text-xs text-ink-soft">מע״מ {ils(r.vatIls)}</span> : null}
                {r.trust !== 'verified' ? <span className="rounded-full bg-accent-100 px-2 text-xs text-accent-800">{r.trust === 'rejected' ? 'נדחתה' : 'לבדיקה'}</span> : null}
                <span className="ms-auto flex flex-wrap gap-2">
                  {r.files.map((f) => (
                    <a key={f.i} href={`/api/v1/admin/costs/receipt-file?id=${r.id}&i=${f.i}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-primary-800 hover:underline">
                      <FileText className="h-3.5 w-3.5" aria-hidden />{f.name}
                    </a>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-ink-soft">
          קבלות נקלטות אוטומטית מ: {data.coverage.filter((c) => c.autoReceipts).map((c) => c.label).join(', ')}. שער המרה: {data.fx.source}{data.fx.usdIls ? ` (1$ = ₪${data.fx.usdIls})` : ''}. חשבונית היא מקור האמת לחודש שלה; עד שהיא מגיעה מוצגת הערכה לפי שימוש. טעינות קרדיט לא נספרות פעמיים.
        </p>
      </div>
    </OpsArea>
  );
}
