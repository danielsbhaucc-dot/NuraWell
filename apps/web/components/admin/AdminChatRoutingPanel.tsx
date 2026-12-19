'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Loader2, Route } from 'lucide-react';
import type { ChatRoutingReport, RoutingGroup } from '@/lib/admin/chat-routing-report';

/** Lane → Hebrew label + accent dot (colour only as an accent next to a text label). */
const LANE: Record<string, { label: string; dot: string }> = {
  crisis: { label: 'משבר', dot: 'bg-coral-600' },
  truth: { label: 'אמת וגבולות', dot: 'bg-iris-600' },
  reassure: { label: 'הרגעה', dot: 'bg-primary-600' },
  spar: { label: 'ויכוח וחוצפה', dot: 'bg-accent-600' },
  empathy: { label: 'אמפתיה', dot: 'bg-secondary-600' },
  routine: { label: 'שגרה', dot: 'bg-ink-500' },
  spam: { label: 'ספאם', dot: 'bg-ink-700' },
};
const WRITER_LABEL: Record<string, string> = { claude5: 'Claude', grok: 'Grok', terra: 'GPT (Terra)', llama4: 'Luna (יומיומי)' };
const TABS = [
  { id: 'lanes', label: 'מסלולים' },
  { id: 'writers', label: 'מודלים' },
  { id: 'cost', label: 'עלות' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const num = (ms: number | null) => (ms == null ? '—' : (ms / 1000).toFixed(1));
const usd = (n: number | null | undefined, digits = 4) => (n == null ? '—' : `$${n.toFixed(digits)}`);

/** Seconds with the number isolated LTR, so RTL text never reorders it around the unit. */
// skipcq: JS-0067 -- ES module scope, not a global
function Secs({ ms }: { ms: number | null }) {
  return (
    <span className="whitespace-nowrap">
      <bdi dir="ltr">{num(ms)}</bdi> ש׳
    </span>
  );
}

/** One row per lane / writer: name, share, speed; the full-reply time in muted text. */
// skipcq: JS-0067 -- ES module scope, not a global
function GroupRows({ rows, labelOf }: { rows: RoutingGroup[]; labelOf: (key: string) => { label: string; dot?: string } }) {
  return (
    <ul className="divide-y divide-ink-300">
      {rows.map((row) => {
        const label = labelOf(row.key);
        return (
          <li key={row.key} className="flex items-center gap-3 py-3">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              {label.dot ? <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${label.dot}`} /> : null}
              <span className="truncate text-[14px] font-semibold text-ink">{label.label}</span>
            </span>
            <span className="w-20 shrink-0 text-[13px] tabular-nums text-ink-soft">
              <bdi dir="ltr">{row.turns}</bdi> · <bdi dir="ltr">{row.share}%</bdi>
            </span>
            <span className="w-24 shrink-0 text-end">
              <span className="block text-[14px] font-bold tabular-nums text-ink"><Secs ms={row.ttftP50} /></span>
              <span className="block text-[12px] tabular-nums text-ink-soft">
                מלאה <Secs ms={row.totalP50} />
              </span>
            </span>
          </li>
        );
      })}
    </ul>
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
  const [tab, setTab] = useState<TabId>('lanes');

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

  const fastestTtft = data?.lanes.length ? Math.min(...data.lanes.map((l) => l.ttftP50 ?? Number.POSITIVE_INFINITY)) : null;

  return (
    <section className="overflow-hidden rounded-2xl bg-ink-200 shadow-float">
      {/* dark lit band: title, range and the four numbers that matter */}
      <div className="bg-forest-900 text-on-dark">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-h-[52px] w-full items-center justify-between gap-2 px-4 text-start sm:px-5"
        >
          <span className="inline-flex items-center gap-2 text-[15px] font-bold">
            <Route className="h-4 w-4 text-glow" aria-hidden />
            ניתוב הצ׳אט של אלמוג
          </span>
          <ChevronDown className={`h-5 w-5 text-on-dark-soft transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {open ? (
          <div className="space-y-4 px-4 pb-5 sm:px-5">
            <div className="flex gap-1" role="group" aria-label="טווח זמן">
              {[1, 7, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  aria-pressed={days === d}
                  className={`min-h-[44px] rounded-full px-4 text-[13px] font-semibold ${days === d ? 'bg-glow text-forest-950' : 'text-on-dark-soft hover:text-on-dark'}`}
                >
                  {d === 1 ? 'היום' : `${d} ימים`}
                </button>
              ))}
            </div>
            {data && !loading && !error ? (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                <div className="border-s-2 border-glow ps-3">
                  <dt className="text-[12px] text-on-dark-soft">הודעות</dt>
                  <dd className="text-xl font-black tabular-nums"><bdi dir="ltr">{data.turns}</bdi></dd>
                </div>
                <div className="border-s-2 border-glow ps-3">
                  <dt className="text-[12px] text-on-dark-soft">עלות להודעה</dt>
                  <dd className="text-xl font-black tabular-nums"><bdi dir="ltr">{usd(data.avgCostPerTurnUsd)}</bdi></dd>
                </div>
                <div className="border-s-2 border-glow ps-3">
                  <dt className="text-[12px] text-on-dark-soft">מילה ראשונה (המסלול המהיר)</dt>
                  <dd className="text-xl font-black tabular-nums"><Secs ms={fastestTtft === Number.POSITIVE_INFINITY ? null : fastestTtft} /></dd>
                </div>
                <div className="border-s-2 border-glow ps-3">
                  <dt className="text-[12px] text-on-dark-soft">מסווג (חציון)</dt>
                  <dd className="text-xl font-black tabular-nums"><Secs ms={data.classifier.routerP50} /></dd>
                </div>
              </dl>
            ) : null}
          </div>
        ) : null}
      </div>

      {open ? (
        <div className="px-4 pb-4 sm:px-5">
          {loading ? (
            <p className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-forest-700" aria-label="טוען" /></p>
          ) : null}
          {!loading && error ? <p role="alert" className="py-4 text-sm font-semibold text-coral-800">{error}</p> : null}
          {!loading && !error && data ? (
            <>
              <div role="tablist" aria-label="תצוגה" className="flex gap-5 border-b border-ink-300">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={`-mb-px min-h-[44px] border-b-2 px-1 text-[14px] font-bold ${tab === t.id ? 'border-forest-700 text-ink' : 'border-transparent text-ink-soft hover:text-ink'}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div role="tabpanel">
                {tab === 'lanes' ? <GroupRows rows={data.lanes} labelOf={(key) => LANE[key] ?? { label: key }} /> : null}
                {tab === 'writers' ? <GroupRows rows={data.writers} labelOf={(key) => ({ label: WRITER_LABEL[key] ?? key })} /> : null}
                {tab === 'cost' ? (
                  <ul className="divide-y divide-ink-300">
                    {data.costs.map((c) => (
                      <li key={c.model} className="flex items-center gap-3 py-3">
                        <bdi dir="ltr" className="min-w-0 flex-1 truncate text-start text-[14px] font-semibold text-ink">{c.model}</bdi>
                        <span className="w-20 shrink-0 text-[13px] tabular-nums text-ink-soft"><bdi dir="ltr">{c.calls}</bdi> קריאות</span>
                        <span className="w-24 shrink-0 text-end">
                          <bdi dir="ltr" className="block text-[14px] font-bold tabular-nums text-ink">{usd(c.avgCostUsd)}</bdi>
                          <span className="block text-[12px] tabular-nums text-ink-soft">מטמון {c.cachedPct == null ? '—' : <bdi dir="ltr">{c.cachedPct}%</bdi>}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <details className="border-t border-ink-300">
                <summary className="flex min-h-[44px] cursor-pointer items-center text-[13px] font-semibold text-ink-soft">פרטים נוספים</summary>
                <dl className="grid grid-cols-1 gap-x-8 gap-y-2 pb-2 text-[13px] text-ink sm:grid-cols-2">
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">בניית הקשר (חציון)</dt><dd><Secs ms={data.contextP50} /></dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">מסווג, 95% מההודעות</dt><dd><Secs ms={data.classifier.routerP95} /></dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">המסווג נפל לגיבוי</dt><dd className="tabular-nums"><bdi dir="ltr">{data.classifier.fallbackPct}%</bdi></dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">בלי מסווג (שיחת חולין)</dt><dd className="tabular-nums"><bdi dir="ltr">{data.classifier.skippedPct}%</bdi></dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">תשובות שנקטעו</dt><dd className="tabular-nums"><bdi dir="ltr">{data.abortedPct}%</bdi></dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-soft">עלות מסווג להודעה</dt><dd><bdi dir="ltr">{usd(data.classifier.avgCostUsd, 5)}</bdi></dd></div>
                </dl>
                {data.lanes.length === 1 && data.lanes[0]?.key === 'לא נרשם' ? (
                  <p className="pb-2 text-[12px] text-ink-soft">המסלול נרשם רק מהודעות שנשלחו אחרי מיגרציה 000280.</p>
                ) : null}
              </details>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
