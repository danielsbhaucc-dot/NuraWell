'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowDown, ArrowUp, Edit3, Eye, EyeOff, FileUp, ListOrdered, Loader2, Plus, Search } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsInputClass } from '@/components/admin/OpsPanel';
import { Button, buttonClass } from '@/components/ui';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { cn } from '@/lib/cn';

export type StepListRow = {
  id: string;
  title: string;
  step_number: number;
  is_published: boolean | null;
  station_id: string | null;
  updated_at?: string | null;
};
export type StepListStation = { id: string; title: string; sort_order: number };

type StatusFilter = 'all' | 'published' | 'draft';
const NO_STATION = '__none__';

function sortSteps(rows: StepListRow[]): StepListRow[] {
  return [...rows].sort((a, b) => a.step_number - b.step_number || a.title.localeCompare(b.title, 'he'));
}

/**
 * All journey lessons in one table: filter by station / status, select many and publish or hide them
 * together, move a lesson up or down (swaps step numbers with its neighbour), open the editor or a preview.
 */
export function StepListClient({ initialSteps, stations }: { initialSteps: StepListRow[]; stations: StepListStation[] }) {
  const pathname = usePathname() ?? '';
  const opsBase = pathname.startsWith('/ops') ? '/ops' : '';
  const [steps, setSteps] = useState(() => sortSteps(initialSteps));
  const [stationFilter, setStationFilter] = useState<string>('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<'publish' | 'unpublish' | null>(null);

  const stationTitle = useMemo(() => new Map(stations.map((s) => [s.id, s.title])), [stations]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return steps.filter((s) => {
      if (stationFilter === NO_STATION ? s.station_id : stationFilter && s.station_id !== stationFilter) return false;
      if (status === 'published' && !s.is_published) return false;
      if (status === 'draft' && s.is_published) return false;
      if (needle && !s.title.toLowerCase().includes(needle) && !String(s.step_number).includes(needle)) return false;
      return true;
    });
  }, [steps, stationFilter, status, q]);

  const publishedCount = steps.filter((s) => s.is_published).length;
  const allVisibleSelected = visible.length > 0 && visible.every((s) => selected.has(s.id));

  async function post(body: unknown): Promise<{ ok: boolean; json: Record<string, unknown> }> {
    const res = await fetch('/api/v1/admin/journey-steps/bulk', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, json };
  }

  async function setPublished(action: 'publish' | 'unpublish') {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(action);
    setMessage(null);
    try {
      const { ok, json } = await post({ action, ids });
      if (!ok) {
        setMessage({ tone: 'error', text: (json.error as string) ?? 'העדכון נכשל' });
        return;
      }
      const set = new Set(ids);
      setSteps((prev) => prev.map((s) => (set.has(s.id) ? { ...s, is_published: action === 'publish' } : s)));
      setSelected(new Set());
      setMessage({ tone: 'ok', text: `${ids.length} שיעורים ${action === 'publish' ? 'פורסמו' : 'הוסתרו (טיוטה)'}` });
    } catch {
      setMessage({ tone: 'error', text: 'שגיאת רשת. נסו שוב.' });
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function move(id: string, dir: -1 | 1) {
    const i = visible.findIndex((s) => s.id === id);
    const other = visible[i + dir];
    if (i < 0 || !other) return;
    setBusy(`move:${id}`);
    setMessage(null);
    try {
      // Server gives these two lessons the same two numbers, swapped.
      const order = dir === -1 ? [id, other.id] : [other.id, id];
      const { ok, json } = await post({ action: 'reorder', ids: order });
      if (!ok) {
        setMessage({ tone: 'error', text: (json.error as string) ?? 'שינוי הסדר נכשל' });
        return;
      }
      const nums = new Map(((json.steps as { id: string; step_number: number }[]) ?? []).map((r) => [r.id, r.step_number]));
      setSteps((prev) => sortSteps(prev.map((s) => (nums.has(s.id) ? { ...s, step_number: nums.get(s.id)! } : s))));
    } catch {
      setMessage({ tone: 'error', text: 'שגיאת רשת. נסו שוב.' });
    } finally {
      setBusy(null);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-5" dir="rtl">
      <OpsPageHeader
        icon={ListOrdered}
        eyebrow="מרכז התוכן"
        title="רשימת שיעורים"
        tone="emerald"
        description={`${publishedCount} מפורסמים מתוך ${steps.length}. משתמשים רואים רק שיעורים מפורסמים, לפי המספר.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`${opsBase}/journey/import`} className={buttonClass('primary', 'md', 'text-sm')}>
              <FileUp className="h-4 w-4" aria-hidden />
              ייבוא מקובץ
            </Link>
            <Link href={`${opsBase}/steps/new?number=${Math.max(0, ...steps.map((s) => s.step_number)) + 1}`} className={buttonClass('secondary', 'md', 'text-sm')}>
              <Plus className="h-4 w-4" aria-hidden />
              שיעור חדש
            </Link>
          </div>
        }
      />

      <section className="grid gap-2 rounded-2xl bg-surface/85 p-3 ring-1 ring-hairline/70 shadow-float backdrop-blur-md sm:grid-cols-3">
        <label className="relative block">
          <span className="sr-only">חיפוש שיעור</span>
          <Search className="pointer-events-none absolute inset-s-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-ink-soft" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="חיפוש לפי שם או מספר"
            className={cn(opsInputClass, 'min-h-11 ps-9')}
          />
        </label>
        <label className="block">
          <span className="sr-only">סינון לפי תחנה</span>
          <select value={stationFilter} onChange={(e) => setStationFilter(e.target.value)} className={cn(opsInputClass, 'min-h-11')}>
            <option value="">כל התחנות</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.sort_order}. {s.title}
              </option>
            ))}
            <option value={NO_STATION}>בלי תחנה</option>
          </select>
        </label>
        <label className="block">
          <span className="sr-only">סינון לפי מצב</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={cn(opsInputClass, 'min-h-11')}>
            <option value="all">מפורסמים וטיוטות</option>
            <option value="published">רק מפורסמים</option>
            <option value="draft">רק טיוטות</option>
          </select>
        </label>
      </section>

      <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl bg-surface-elevated/95 p-2 ring-1 ring-hairline/70 shadow-float backdrop-blur-md">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 px-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={allVisibleSelected}
            onChange={() =>
              setSelected((prev) => {
                const next = new Set(prev);
                if (allVisibleSelected) visible.forEach((s) => next.delete(s.id));
                else visible.forEach((s) => next.add(s.id));
                return next;
              })
            }
          />
          בחירת כל המוצגים ({visible.length})
        </label>
        <span className="text-sm text-ink-soft">{selected.size} נבחרו</span>
        <div className="ms-auto flex flex-wrap gap-2">
          <Button type="button" disabled={!selected.size || busy !== null} onClick={() => setConfirm('publish')} variant="primary" className="text-sm">
            {busy === 'publish' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            פרסום
          </Button>
          <Button type="button" disabled={!selected.size || busy !== null} onClick={() => setConfirm('unpublish')} variant="secondary" className="text-sm">
            {busy === 'unpublish' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <EyeOff className="h-4 w-4" aria-hidden />}
            הסתרה (טיוטה)
          </Button>
        </div>
      </div>

      {message ? (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'rounded-xl border-s-4 bg-surface/85 px-3 py-2 text-sm font-semibold text-ink ring-1 ring-hairline/70',
            message.tone === 'error' ? 'border-s-coral-600' : 'border-s-primary-600',
          )}
        >
          {message.text}
        </p>
      ) : null}

      {visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-soft">אין שיעורים שמתאימים לסינון.</p>
      ) : (
        <ul className="divide-y divide-hairline/70 overflow-hidden rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float backdrop-blur-md">
          {visible.map((s, i) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 px-2 py-2 transition-colors hover:bg-forest-950/3 sm:flex-nowrap sm:px-3">
              <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                <span className="sr-only">בחירת {s.title}</span>
                <input type="checkbox" className="h-5 w-5" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
              </label>
              <span className="flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg bg-forest-950/5 px-1.5 text-xs font-black tabular-nums text-ink">
                {s.step_number}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-ink">{s.title}</span>
                <span className="block truncate text-xs text-ink-soft">{s.station_id ? stationTitle.get(s.station_id) ?? 'תחנה' : 'בלי תחנה'}</span>
              </span>
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 text-xs font-bold',
                  s.is_published ? 'text-primary-800' : 'text-accent-800',
                )}
              >
                <span className={cn('size-2 rounded-full', s.is_published ? 'bg-primary-600' : 'bg-accent-500')} aria-hidden />
                {s.is_published ? 'מפורסם' : 'טיוטה'}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  aria-label={`הזזת ${s.title} למעלה`}
                  disabled={i === 0 || busy !== null}
                  onClick={() => void move(s.id, -1)}
                  variant="secondary" className="min-w-11 px-2 text-sm"
                >
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </Button>
                <Button
                  type="button"
                  aria-label={`הזזת ${s.title} למטה`}
                  disabled={i === visible.length - 1 || busy !== null}
                  onClick={() => void move(s.id, 1)}
                  variant="secondary" className="min-w-11 px-2 text-sm"
                >
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </Button>
                <Link href={`${opsBase}/steps/${s.id}/preview`} className={buttonClass('secondary', 'md', 'text-sm')} aria-label={`תצוגה מקדימה של ${s.title}`}>
                  <Eye className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">תצוגה</span>
                </Link>
                <Link href={`${opsBase}/steps/${s.id}`} className={buttonClass('secondary', 'md', 'text-sm')} aria-label={`עריכת ${s.title}`}>
                  <Edit3 className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">עריכה</span>
                </Link>
              </span>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'publish' ? 'לפרסם את השיעורים שנבחרו?' : 'להסתיר את השיעורים שנבחרו?'}
        message={
          confirm === 'publish'
            ? `${selected.size} שיעורים יופיעו למשתמשים מיד.`
            : `${selected.size} שיעורים יחזרו לטיוטה ולא יופיעו למשתמשים. ההתקדמות של המשתמשים נשמרת.`
        }
        confirmLabel={confirm === 'publish' ? 'פרסום' : 'הסתרה'}
        tone={confirm === 'publish' ? 'success' : 'warning'}
        busy={busy === 'publish' || busy === 'unpublish'}
        onConfirm={() => confirm && void setPublished(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
