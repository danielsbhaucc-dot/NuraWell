'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { OpsArea } from '@/components/admin/OpsArea';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsGlassCardClass } from '@/components/admin/OpsPanel';
import { cn } from '@/lib/cn';
import { ErrorState } from '@/components/ui';

type Rule = {
  id: number;
  avoid: string;
  prefer: string;
  category: string;
  hits: number;
  active: boolean;
  auto_fix: boolean;
  reviewed: boolean;
  updated_at: string;
};
type Day = { day: string; notifications: number; lint_fix: number; lint_reject: number; qc_edit: number; qc_reject: number; sweep_fix: number };
type Ev = { created_at: string; stage: string; category: string; before_text: string; after_text: string | null };
type Data = { rules: Rule[]; meta: { version: number; updated_at: string } | null; daily: Day[]; recent: Ev[] };

const STAGE_HE: Record<string, string> = {
  lint_fix: 'תיקון אוטומטי',
  lint_reject: 'נפסל ונכתב מחדש',
  qc_edit: 'נערך בבדיקת איכות',
  qc_reject: 'תיקון שנדחה',
  sweep_fix: 'תוקן בסריקת הלילה',
};

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : '—');

function Toggle({ on, onChange, label, busy }: { on: boolean; onChange: (v: boolean) => void; label: string; busy?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => onChange(!on)} className="grid h-11 w-12 shrink-0 place-items-center disabled:opacity-50">
      <span className={cn('flex h-6 w-11 items-center rounded-full p-0.5 transition-colors', on ? 'justify-end bg-primary-700' : 'justify-start bg-ink-400')}>
        <span className="size-5 rounded-full bg-surface shadow-sm" />
      </span>
    </button>
  );
}

export function AdminNotifyQualityClient() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/admin/notify-quality?days=30', { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'הטעינה נכשלה');
      setData(j as Data);
      setError(null);
    } catch (e) {
      setError(hebrewError(e, 'הטעינה נכשלה'));
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const patch = async (id: number, body: Partial<Pick<Rule, 'active' | 'auto_fix'>>) => {
    setBusy(id);
    try {
      const res = await fetch('/api/v1/admin/notify-quality', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, ...body }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? 'השמירה נכשלה');
      await load();
    } catch (e) {
      setError(hebrewError(e, 'השמירה נכשלה'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: number) => {
    setBusy(id);
    try {
      const res = await fetch(`/api/v1/admin/notify-quality?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json()).error ?? 'המחיקה נכשלה');
      setConfirmDelete(null);
      await load();
    } catch (e) {
      setError(hebrewError(e, 'המחיקה נכשלה'));
    } finally {
      setBusy(null);
    }
  };

  const totals = useMemo(() => {
    const d = data?.daily ?? [];
    const last7 = d.slice(-7);
    const prev7 = d.slice(-14, -7);
    const sum = (arr: Day[], k: keyof Day) => arr.reduce((s, x) => s + Number(x[k] ?? 0), 0);
    const rate = (arr: Day[]) => {
      const n = sum(arr, 'notifications');
      return { n, rej: sum(arr, 'lint_reject'), edit: sum(arr, 'qc_edit') + sum(arr, 'lint_fix') };
    };
    return { last: rate(last7), prev: rate(prev7) };
  }, [data]);

  const maxBar = Math.max(1, ...(data?.daily ?? []).map((d) => d.lint_reject + d.qc_edit + d.lint_fix));

  return (
    <div className="space-y-8" dir="rtl">
      <OpsPageHeader
        icon={Sparkles}
        title="לימוד ניסוח"
        description="אלמוג לומד מהתראות שתוקנו או נפסלו, ובכל לילה בונה כללי ניסוח חדשים."
      />

      {error && data ? <p role="alert" className="rounded-xl bg-coral-100 px-3 py-2 text-sm font-medium text-coral-800">{error}</p> : null}

      {!data && error ? (
        <ErrorState title="הנתונים לא נטענו" description={error} onRetry={() => void load()} />
      ) : !data ? (
        <p className="flex justify-center py-10">
          <Loader2 className="h-7 w-7 animate-spin text-primary-600" />
        </p>
      ) : (
        <>
          <OpsArea title="השבוע האחרון">
          <dl className={cn(opsGlassCardClass, 'grid grid-cols-2 gap-px bg-hairline/70 p-0 sm:p-0 lg:grid-cols-4')}>
            {[
              { label: 'פסילות ב-7 ימים', v: pct(totals.last.rej, totals.last.n), sub: `לעומת ${pct(totals.prev.rej, totals.prev.n)} בשבוע שלפני` },
              { label: 'עריכות ב-7 ימים', v: pct(totals.last.edit, totals.last.n), sub: `לעומת ${pct(totals.prev.edit, totals.prev.n)} בשבוע שלפני` },
              { label: 'התראות ב-7 ימים', v: String(totals.last.n), sub: 'נוצרו על ידי אלמוג' },
              { label: 'גרסת הכללים', v: String(data.meta?.version ?? 0), sub: data.rules.filter((r) => r.active).length === 1 ? 'כלל פעיל אחד' : `${data.rules.filter((r) => r.active).length} כללים פעילים` },
            ].map((c) => (
              <div key={c.label} className="bg-surface p-4">
                <dt className="text-[13px] font-semibold text-ink-soft">{c.label}</dt>
                <dd className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{c.v}</dd>
                <dd className="mt-0.5 text-[13px] text-ink-soft">{c.sub}</dd>
              </div>
            ))}
          </dl>

          <section className={opsGlassCardClass}>
            <h2 className="text-lg font-extrabold text-ink">שיעור פסילות ועריכות לפי יום</h2>
            <div className="mt-3 flex h-32 items-end gap-1" aria-label="גרף פסילות ועריכות ב-30 הימים האחרונים">
              {data.daily.map((d) => {
                const rej = d.lint_reject;
                const ed = d.qc_edit + d.lint_fix;
                return (
                  <div
                    key={d.day}
                    className="flex h-full flex-1 flex-col-reverse"
                    title={`${d.day}: ${d.notifications} התראות, ${rej} פסילות (${pct(rej, d.notifications)}), ${ed} עריכות (${pct(ed, d.notifications)})`}
                  >
                    <div className="rounded-t-sm bg-coral-400/80" style={{ height: `${(rej / maxBar) * 100}%` }} />
                    <div className="bg-accent-400/80" style={{ height: `${(ed / maxBar) * 100}%` }} />
                  </div>
                );
              })}
            </div>
            <p className="mt-2 flex gap-4 text-xs text-ink-soft">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-coral-400" />פסילות</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent-400" />עריכות</span>
            </p>
          </section>
          </OpsArea>

          <OpsArea title="כללי ניסוח שנלמדו" description="כלל נוצר מטעות שחזרה לפחות פעמיים. תיקון אוטומטי מחליף את הביטוי בכל התראה חדשה.">
          <section className={opsGlassCardClass}>
            {data.rules.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-soft">עדיין אין כללים. הם ייבנו בסריקת הלילה כשיצטברו טעויות חוזרות.</p>
            ) : (
              <ul className="mt-3 divide-y divide-hairline/60">
                {data.rules.map((r) => (
                  <li key={r.id} className={['flex flex-wrap items-center gap-3 py-3', r.active ? '' : 'opacity-90'].join(' ')}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-ink">
                        <span className="text-coral-800 line-through decoration-coral-400/70">{r.avoid}</span>
                        {r.prefer ? <> ← <span className="font-semibold text-primary-800">{r.prefer}</span></> : null}
                      </p>
                      <p className="text-xs text-ink-soft">
                        חזר {r.hits} פעמים · {r.category}
                        {!r.reviewed && r.auto_fix ? ' · הוצע לתיקון אוטומטי' : ''}
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-ink-soft">
                      פעיל
                      <Toggle on={r.active} busy={busy === r.id} label="הפעלת הכלל" onChange={(v) => void patch(r.id, { active: v })} />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-ink-soft">
                      <Wand2 className="h-3.5 w-3.5" /> תיקון אוטומטי
                      <Toggle on={r.auto_fix} busy={busy === r.id || !r.prefer} label="תיקון אוטומטי" onChange={(v) => void patch(r.id, { auto_fix: v })} />
                    </label>
                    {confirmDelete === r.id ? (
                      <span className="flex items-center gap-1">
                        <button type="button" onClick={() => void remove(r.id)} className="min-h-11 rounded-xl bg-coral-700 px-3 text-xs font-bold text-on-dark">
                          כן, למחוק
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="min-h-11 rounded-xl px-3 text-xs text-ink-soft">
                          ביטול
                        </button>
                      </span>
                    ) : (
                      <button type="button" aria-label="מחיקת הכלל" onClick={() => setConfirmDelete(r.id)} className="grid size-11 place-items-center rounded-xl text-ink-soft hover:bg-coral-500/10 hover:text-coral-700">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          </OpsArea>

          <OpsArea title="דוגמאות אחרונות" description="למעלה הנוסח המקורי, ומתחתיו התיקון.">
          <section className={opsGlassCardClass}>
            <ul className="space-y-3">
              {data.recent.map((e, i) => (
                <li key={i} className="border-t border-hairline/60 pt-3 text-sm first:border-0 first:pt-0">
                  <p className="text-xs font-semibold text-ink-soft">
                    {STAGE_HE[e.stage] ?? e.stage} · {e.category} · {new Date(e.created_at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}
                  </p>
                  <p className="mt-1 text-ink-soft">{e.before_text}</p>
                  {e.after_text ? <p className="mt-1 font-medium text-primary-800">{e.after_text}</p> : null}
                </li>
              ))}
            </ul>
          </section>
          </OpsArea>
        </>
      )}
    </div>
  );
}
