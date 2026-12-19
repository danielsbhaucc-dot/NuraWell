'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Loader2, Route } from 'lucide-react';
import type { ChatRoutingReport, RoutingGroup } from '@/lib/admin/chat-routing-report';

/** Lane → Hebrew label + accent dot (colour only as an accent next to a text label). */
const LANE: Record<string, { label: string; dot: string }> = {
  crisis: { label: 'משבר', dot: 'bg-coral-600' },
  truth: { label: 'אמת וגבולות', dot: 'bg-iris-600' },
  reassure: { label: 'הרגעה (שאלה חוזרת)', dot: 'bg-primary-600' },
  spar: { label: 'ויכוח וחוצפה', dot: 'bg-accent-600' },
  empathy: { label: 'אמפתיה', dot: 'bg-secondary-600' },
  routine: { label: 'שגרה', dot: 'bg-ink-faint' },
  spam: { label: 'ספאם', dot: 'bg-ink-soft' },
};
const WRITER_LABEL: Record<string, string> = { claude5: 'Claude', grok: 'Grok', terra: 'GPT (Terra)', llama4: 'Luna (יומיומי)' };

const sec = (ms: number | null) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} ש׳`);
const usd = (n: number | null | undefined, digits = 4) => (n == null ? '—' : `$${n.toFixed(digits)}`);

// skipcq: JS-0067 -- ES module scope, not a global
function GroupTable({ title, rows, labelOf }: { title: string; rows: RoutingGroup[]; labelOf: (key: string) => { label: string; dot?: string } }) {
  return (
    <div>
      <h3 className="mb-2 text-[14px] font-bold text-ink">{title}</h3>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-hairline text-ink-soft">
            <th scope="col" className="py-2 text-start font-semibold">מסלול</th>
            <th scope="col" className="py-2 text-end font-semibold">הודעות</th>
            <th scope="col" className="py-2 text-end font-semibold">מילה ראשונה (חציון / 95%)</th>
            <th scope="col" className="hidden py-2 text-end font-semibold sm:table-cell">תשובה מלאה (חציון)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const label = labelOf(row.key);
            return (
              <tr key={row.key} className="border-b border-hairline/60 last:border-0">
                <td className="py-2">
                  <span className="inline-flex items-center gap-2 text-ink">
                    {label.dot ? <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${label.dot}`} /> : null}
                    {label.label}
                  </span>
                </td>
                <td className="py-2 text-end tabular-nums text-ink">
                  {row.turns} <span className="text-ink-soft">({row.share}%)</span>
                </td>
                <td className="py-2 text-end tabular-nums text-ink" dir="ltr">{sec(row.ttftP50)} / {sec(row.ttftP95)}</td>
                <td className="hidden py-2 text-end tabular-nums text-ink sm:table-cell" dir="ltr">{sec(row.totalP50)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Ops: which lane/model Almog's turns took, how fast and at what cost. Collapsed by default (secondary detail). */
// skipcq: JS-0067 -- ES module export, not a global
export function AdminChatRoutingPanel() {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(7);
  const [data, setData] = useState<ChatRoutingReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (windowDays: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/chat-routing?days=${windowDays}`, { cache: 'no-store' });
      const body = (await res.json()) as ChatRoutingReport & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'שגיאה');
      setData(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאת טעינה');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) load(days).catch(() => undefined);
  }, [open, days, load]);

  return (
    <section className="rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float backdrop-blur-md">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-3 text-start sm:px-5"
      >
        <span className="inline-flex items-center gap-2 text-[15px] font-bold text-ink">
          <Route className="h-4 w-4 text-primary-600" aria-hidden />
          ניתוב הצ׳אט של אלמוג: מסלול, מהירות ועלות
        </span>
        <ChevronDown className={`h-4 w-4 text-ink-soft transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <div className="space-y-5 border-t border-hairline px-4 pb-5 pt-4 sm:px-5">
          <div className="flex gap-1" role="group" aria-label="טווח זמן">
            {[1, 7, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                aria-pressed={days === d}
                className={`min-h-[44px] rounded-xl px-3 text-[13px] font-semibold ${days === d ? 'bg-primary-700 text-white' : 'text-ink-soft hover:text-ink'}`}
              >
                {d === 1 ? 'יום' : `${d} ימים`}
              </button>
            ))}
          </div>
          {loading ? (
            <p className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-primary-600" aria-label="טוען" /></p>
          ) : null}
          {!loading && error ? <p role="alert" className="text-sm font-semibold text-coral-800">{error}</p> : null}
          {!loading && !error && data ? (
            <>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-4">
                <div><dt className="text-ink-soft">הודעות</dt><dd className="text-lg font-black tabular-nums text-ink">{data.turns}</dd></div>
                <div><dt className="text-ink-soft">עלות ממוצעת להודעה</dt><dd className="text-lg font-black tabular-nums text-ink" dir="ltr">{usd(data.avgCostPerTurnUsd)}</dd></div>
                <div><dt className="text-ink-soft">מסווג: זמן (חציון / 95%)</dt><dd className="text-lg font-black tabular-nums text-ink" dir="ltr">{sec(data.classifier.routerP50)} / {sec(data.classifier.routerP95)}</dd></div>
                <div><dt className="text-ink-soft">מסווג נפל לגיבוי</dt><dd className="text-lg font-black tabular-nums text-ink">{data.classifier.fallbackPct}%</dd></div>
              </dl>
              <p className="text-[12px] text-ink-soft">
                בניית הקשר (חציון): <bdi dir="ltr">{sec(data.contextP50)}</bdi> · בלי מסווג (שיחת חולין): {data.classifier.skippedPct}% · נקטעו: {data.abortedPct}% · עלות מסווג להודעה: <bdi dir="ltr">{usd(data.classifier.avgCostUsd, 5)}</bdi>
              </p>
              <GroupTable title="לפי מסלול" rows={data.lanes} labelOf={(key) => LANE[key] ?? { label: key }} />
              <GroupTable title="לפי מודל כותב" rows={data.writers} labelOf={(key) => ({ label: WRITER_LABEL[key] ?? key })} />
              <div>
                <h3 className="mb-2 text-[14px] font-bold text-ink">עלות לפי מודל</h3>
                <ul className="divide-y divide-hairline/60 text-[13px]">
                  {data.costs.map((c) => (
                    <li key={c.model} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <bdi className="text-ink" dir="ltr">{c.model}</bdi>
                      <span className="tabular-nums text-ink-soft">
                        {c.calls} קריאות · <bdi dir="ltr" className="font-bold text-ink">{usd(c.avgCostUsd)}</bdi> לקריאה · מטמון {c.cachedPct == null ? '—' : `${c.cachedPct}%`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {data.lanes.length === 1 && data.lanes[0]?.key === 'לא נרשם' ? (
                <p className="text-[12px] text-ink-soft">המסלול נרשם רק אחרי הרצת מיגרציה 000280. עד אז מוצגים זמנים ועלויות בלבד.</p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
