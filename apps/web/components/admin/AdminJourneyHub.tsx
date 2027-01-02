'use client';

import { OpsArea } from '@/components/admin/OpsArea';
import { HABIT_ICONS } from '@/lib/module-api/journey/lib-journey-habit-icons';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ChevronLeft,
  Edit3,
  Footprints,
  ImageIcon,
  Layers,
  Loader2,
  Map,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { JourneyStep } from '@/lib/types/journey';
import type { StationCoverCredit } from '@/lib/module-api/journey/lib-journey-group-journey-by-station';
import { AdminStationCoverPanel } from '@/components/admin/AdminStationCoverPanel';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import {
  opsGlassBtnClass,
  opsGlassBtnDangerClass,
  opsGlassBtnPrimaryClass,
  opsInputClass,
} from '@/components/admin/OpsPanel';
import { cn } from '@/lib/cn';
import { Banner } from '@/components/ui';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';

type StationRow = {
  id: string;
  title: string;
  description: string | null;
  sort_order: number;
  is_foundation?: boolean;
  habit_key?: string | null;
  track?: string | null;
  cover_image_key: string | null;
  cover_image_credit: StationCoverCredit | null;
  coverImageUrl: string | null;
};

type StepWithStation = JourneyStep;
type ViewTab = 'stations' | 'orphans';
type PopupTab = 'steps' | 'cover';

type AdminJourneyHubProps = {
  initialStations: StationRow[];
  initialSteps: StepWithStation[];
  /** the lists could not be read: say so, instead of showing an empty journey */
  loadFailed?: boolean;
};

/** habit key → what the admin sees in the picker (the key itself is internal) */
const HABIT_LABEL: Record<string, string> = {
  foundation: 'בסיס', water: 'מים', sleep: 'שינה', movement: 'תנועה', walking: 'הליכה', meals: 'ארוחות', nutrition: 'תזונה', vegetables: 'ירקות',
  cravings: 'חשקים', emotional_eating: 'אכילה רגשית', stress: 'לחץ', mindfulness: 'קשיבות', environment: 'סביבה', social: 'חברה ומשפחה', weighing: 'שקילה',
  maintenance: 'שמירה על ההישג', protein: 'חלבון', drinks: 'שתייה', slow_eating: 'אכילה איטית', hunger: 'רעב ושובע', planning: 'תכנון', whole_food: 'אוכל מלא', breathing: 'נשימה',
};


export function AdminJourneyHub({ initialStations, initialSteps, loadFailed = false }: AdminJourneyHubProps) {
  const router = useRouter();
  const pathname = usePathname();
  const opsBase = pathname.startsWith('/ops') ? '/ops' : '';

  const [stations, setStations] = useState(initialStations);
  const steps = initialSteps;
  // router.refresh() brings new rows from the server: show them instead of the first copy
  const [syncedStations, setSyncedStations] = useState(initialStations);
  if (syncedStations !== initialStations) {
    setSyncedStations(initialStations);
    setStations(initialStations);
  }
  const [searchQ, setSearchQ] = useState('');
  const [viewTab, setViewTab] = useState<ViewTab>('stations');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [popupTab, setPopupTab] = useState<PopupTab>('steps');
  const [showAddPopup, setShowAddPopup] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSort, setNewSort] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  /** a save that did not go through; shown where the admin is looking (page or open dialog) */
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // מצב סוכן — יצירת מסע שלם ב-AI
  const [showAiPopup, setShowAiPopup] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiStations, setAiStations] = useState<number | ''>('');
  const [aiStepsPer, setAiStepsPer] = useState<number | ''>('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<{ stations: number; steps: number; missingSteps: number } | null>(null);

  async function generateJourneyWithAi(e: React.FormEvent) {
    e.preventDefault();
    if (aiPrompt.trim().length < 10 || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    setAiResult(null);
    try {
      const res = await fetch('/api/v1/admin/journey/ai-generate', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: aiPrompt.trim(),
          stations: aiStations === '' ? undefined : aiStations,
          stepsPerStation: aiStepsPer === '' ? undefined : aiStepsPer,
          persist: true,
        }),
      });
      // a gateway timeout answers with an HTML page, not JSON
      const json = (await res.json().catch(() => ({}))) as {
        created?: { stations: number; steps: number };
        failed?: { stations: number; steps: number };
        error?: string;
      };
      if (!res.ok || !json.created) {
        setAiError(json.error ?? (res.status === 504 ? 'היצירה לקחה יותר מדי זמן. אפשר לנסות שוב, או לבקש פחות תחנות.' : 'יצירת המסע נכשלה. אפשר לנסות שוב.'));
        return;
      }
      setAiResult({ ...json.created, missingSteps: json.failed?.steps ?? 0 });
      router.refresh();
    } catch {
      setAiError('שגיאת רשת. נסו שוב.');
    } finally {
      setAiBusy(false);
    }
  }

  const stepsByStation = useCallback(
    (sid: string | null) => steps.filter((s) => (sid ? s.station_id === sid : !s.station_id)),
    [steps],
  );

  const orphanSteps = useMemo(() => stepsByStation(null), [stepsByStation]);
  const selected = useMemo(
    () => stations.find((s) => s.id === selectedId) ?? null,
    [stations, selectedId],
  );

  const q = searchQ.trim().toLowerCase();

  const filteredStations = useMemo(() => {
    if (!q) return stations;
    return stations.filter((st) => {
      if (st.title.toLowerCase().includes(q)) return true;
      return stepsByStation(st.id).some((s) => s.title.toLowerCase().includes(q));
    });
  }, [stations, q, stepsByStation]);

  const filteredOrphans = useMemo(() => {
    if (!q) return orphanSteps;
    return orphanSteps.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        String(s.step_number).includes(q),
    );
  }, [orphanSteps, q]);

  const closeStation = useCallback(() => {
    setSelectedId(null);
    setSaveError(null);
    setPopupTab('steps');
  }, []);

  const openStation = useCallback((id: string) => {
    setSelectedId(id);
    setPopupTab('steps');
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) closeStation();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [selectedId, busy, closeStation]);

  /** Every station write goes through here, so a failure is always shown and never leaves the screen stuck. */
  async function writeStation(method: 'POST' | 'PATCH' | 'DELETE', body: Record<string, unknown>, busyKey: string, failText: string): Promise<StationRow | true | null> {
    setBusy(busyKey);
    setSaveError(null);
    try {
      const res = await fetch('/api/v1/admin/journey-stations', {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as (StationRow & { error?: unknown }) | null;
      if (!res.ok) {
        // server errors may be in English: only a Hebrew one is shown as is
        setSaveError(typeof json?.error === 'string' && /[א-ת]/.test(json.error) ? json.error : failText);
        return null;
      }
      return json?.id ? json : true;
    } catch {
      setSaveError(`${failText} כדאי לבדוק את החיבור.`);
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function addStation(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const row = await writeStation('POST', { title: newTitle.trim(), sort_order: newSort }, 'add', 'התחנה לא נוספה. אפשר לנסות שוב.');
    if (!row) return;
    if (row !== true) {
      setStations((prev) =>
        [...prev, { ...row, coverImageUrl: null }].sort(
          (a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, 'he'),
        ),
      );
      openStation(row.id);
    }
    setNewTitle('');
    setNewSort(0);
    setShowAddPopup(false);
    router.refresh();
  }

  async function executeDeleteStation() {
    if (!pendingDeleteId) return;
    const id = pendingDeleteId;
    const ok = await writeStation('DELETE', { id }, id, 'התחנה לא נמחקה. אפשר לנסות שוב.');
    setPendingDeleteId(null);
    if (!ok) return;
    setStations((prev) => prev.filter((s) => s.id !== id));
    if (selectedId === id) closeStation();
    router.refresh();
  }

  async function patchStationMeta(id: string, patch: { habit_key?: string | null; track?: string }) {
    const row = await writeStation('PATCH', { id, ...patch }, `meta-${id}`, 'השינוי לא נשמר. אפשר לנסות שוב.');
    if (!row) return;
    if (row !== true) setStations((prev) => prev.map((s) => (s.id === row.id ? { ...s, habit_key: row.habit_key, track: row.track } : s)));
    router.refresh();
  }

  async function toggleFoundation(id: string, next: boolean) {
    const row = await writeStation('PATCH', { id, is_foundation: next }, `foundation-${id}`, 'השינוי לא נשמר. אפשר לנסות שוב.');
    if (!row) return;
    if (row !== true) {
      setStations((prev) =>
        prev
          .map((s) => ({
            ...s,
            is_foundation: s.id === row.id ? row.is_foundation === true : next ? false : s.is_foundation,
          }))
          .sort(
            (a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, 'he'),
          ),
      );
    }
    router.refresh();
  }

  const failure = saveError ? <Banner tone="danger" title={saveError} /> : null;

  return (
    <div className="space-y-6">
      <ConfirmDialog
        open={Boolean(pendingDeleteId)}
        title="למחוק תחנה?"
        message="הצעדים שלה לא יימחקו, הם יעברו ל״ללא תחנה״."
        confirmLabel="מחיקה"
        cancelLabel="ביטול"
        danger
        busy={busy === pendingDeleteId}
        onConfirm={() => void executeDeleteStation()}
        onCancel={() => {
          if (busy) return;
          setPendingDeleteId(null);
        }}
      />
      <OpsPageHeader
        icon={Map}
        title="המסע"
        description="התחנות והצעדים שהמשתמשים עוברים, לפי הסדר."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAiPopup(true);
                setAiError(null);
                setAiResult(null);
              }}
              className={opsGlassBtnPrimaryClass}
            >
              <Wand2 className="h-4 w-4" />
              מסע חדש עם AI
            </button>
            <button type="button" onClick={() => setShowAddPopup(true)} className={opsGlassBtnClass}>
              <Layers className="h-4 w-4" />
              תחנה חדשה
            </button>
            <Link href={`${opsBase}/steps/new?number=${Math.max(0, ...steps.map((s) => s.step_number)) + 1}`} className={opsGlassBtnClass}>
              <Plus className="h-4 w-4" />
              צעד חדש
            </Link>
          </div>
        }
      />

      {loadFailed ? <Banner tone="danger" title="המסע לא נטען">מה שמוצג כאן לא מלא. רעננו את הדף לפני שמשנים משהו.</Banner> : null}
      {!selected && !showAddPopup ? failure : null}

      <OpsArea
        title="תחנות וצעדים"
        description="לחיצה על תחנה פותחת את הצעדים שלה."
        actions={
          <>
            <Link href={`${opsBase}/journey/lessons`} className={opsGlassBtnClass}>רשימת השיעורים והפרסום</Link>
            <Link href={`${opsBase}/journey/import`} className={opsGlassBtnClass}>ייבוא מקובץ</Link>
          </>
        }
      >
      {/* חיפוש + טאבי תצוגה */}
      <section className="overflow-hidden rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float">
        <div className="border-b border-hairline p-3">
          <div className="relative">
            <Search className="absolute inset-s-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="חיפוש תחנה או צעד..."
              className={cn(opsInputClass, 'ps-10')}
              dir="rtl"
            />
          </div>
        </div>
        <div className="flex gap-1 px-2" role="tablist" aria-label="תצוגה">
          {(
            [
              { key: 'stations' as const, label: 'תחנות', count: filteredStations.length, icon: Layers },
              { key: 'orphans' as const, label: 'ללא תחנה', count: filteredOrphans.length, icon: Footprints },
            ] as const
          ).map(({ key, label, count, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={viewTab === key}
              onClick={() => setViewTab(key)}
              className={cn(
                'relative flex min-h-11 flex-1 items-center justify-center gap-1.5 px-2 py-2 text-sm font-bold transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-600',
                viewTab === key
                  ? 'text-ink after:bg-primary-700'
                  : 'text-ink-soft after:bg-transparent hover:text-ink',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
              <span className="text-xs font-semibold text-ink-soft tabular-nums">({count})</span>
            </button>
          ))}
        </div>
      </section>

      {/* רשימה */}
      {viewTab === 'stations' ? (
        filteredStations.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            {q ? 'לא נמצאו תחנות' : loadFailed ? 'התחנות לא נטענו' : 'עוד אין תחנות. אפשר להוסיף ידנית או ליצור מסע עם AI.'}
          </p>
        ) : (
          <ul className="divide-y divide-hairline/70 overflow-hidden rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float">
            {filteredStations.map((st) => {
              const stepCount = stepsByStation(st.id).length;
              return (
                <li key={st.id}>
                  <button
                    type="button"
                    onClick={() => openStation(st.id)}
                    className="group flex min-h-16 w-full items-center gap-3 px-3 py-3 text-start transition-colors hover:bg-forest-950/3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-600 sm:px-4"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-800 text-sm font-black text-on-dark">
                      {st.sort_order}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[15px] font-black text-ink">
                        {st.title}
                        {st.is_foundation ? (
                          <span className="ms-2 rounded-full bg-primary-500/15 px-2 py-0.5 text-xs font-bold text-primary-800">חובה</span>
                        ) : null}
                      </span>
                      <span className="text-xs text-ink-soft">
                        {stepCount === 1 ? 'צעד אחד' : `${stepCount} צעדים`}
                        {st.coverImageUrl ? '' : ', בלי תמונה'}
                      </span>
                    </span>
                    <ChevronLeft className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-hover:-translate-x-0.5" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : filteredOrphans.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-faint">
          {q ? 'לא נמצאו צעדים' : loadFailed ? 'הצעדים לא נטענו' : 'כל הצעדים משויכים לתחנות'}
        </p>
      ) : (
        <ul className="divide-y divide-hairline/70 overflow-hidden rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float">
          {filteredOrphans.map((s) => (
            <li
              key={s.id}
              className="flex min-h-14 items-center justify-between gap-3 px-3 py-2.5 sm:px-4"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary-300/35 bg-primary-500/10 text-xs font-black text-primary-800">
                  {s.step_number}
                </span>
                <span className="truncate text-sm font-semibold text-ink">{s.title}</span>
              </span>
              <Link href={`${opsBase}/steps/${s.id}`} className={opsGlassBtnClass}>
                <Edit3 className="h-3.5 w-3.5" />
                עריכה
              </Link>
            </li>
          ))}
        </ul>
      )}

      </OpsArea>

      {/* פופאפ תחנה */}
      {selected ? (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label={`תחנה: ${selected.title}`}
          className="fixed inset-0 z-55 flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <button
            type="button"
            aria-label="סגירה"
            onClick={() => !busy && closeStation()}
            className="absolute inset-0 bg-ink-900/40"
          />
          <div
            className="relative flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[1.75rem] shadow-lift ring-1 ring-gc/50 sm:rounded-[1.75rem] bg-surface"
          >
            <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-linear-to-r from-transparent via-background-card/90 to-transparent" />

            <header className="relative shrink-0 border-b border-hairline  px-4 pb-3 pt-4 sm:px-6">
              <button
                type="button"
                onClick={() => !busy && closeStation()}
                disabled={!!busy}
                className="absolute inset-e-3 top-3 inline-flex size-11 items-center justify-center rounded-xl bg-surface ring-1 ring-hairline/70 text-ink-soft transition hover:bg-surface-elevated disabled:opacity-50 sm:inset-e-4 sm:top-4"
                aria-label="סגירה"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-3 pe-12">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-accent-300/40 bg-linear-to-br from-accent-800 to-energy-800 text-lg font-black text-on-dark shadow-md ring-1 ring-gc/50">
                  {selected.sort_order}
                </span>
                <div className="min-w-0">
                  <h2 className="line-clamp-2 font-display text-xl font-extrabold leading-snug text-ink">
                    {selected.title}
                  </h2>
                  <p className="text-xs text-ink-soft">
                    {selected.coverImageUrl ? 'יש תמונת רקע' : 'עוד אין תמונת רקע'}
                  </p>
                </div>
              </div>

              <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-xl border border-hairline bg-surface/85 px-3 py-2 text-sm text-primary-900">
                <input
                  type="checkbox"
                  checked={selected.is_foundation === true}
                  disabled={busy === `foundation-${selected.id}`}
                  onChange={(e) => void toggleFoundation(selected.id, e.target.checked)}
                  className="h-4 w-4 rounded border-primary-400 text-primary-800"
                />
                <span>
                  <strong>תחנת חובה.</strong> כולם עוברים אותה לפני השיעורים המותאמים.
                </span>
              </label>

              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <label className="flex flex-col gap-1 text-primary-900">
                  <span className="font-semibold">סמל במפה</span>
                  <select
                    value={selected.habit_key ?? ''}
                    disabled={busy === `meta-${selected.id}`}
                    onChange={(e) => void patchStationMeta(selected.id, { habit_key: e.target.value || null })}
                    className="min-h-11 rounded-xl bg-surface-sunken/70 px-3 py-1.5 ring-1 ring-hairline"
                  >
                    <option value="">אוטומטי, לפי השם</option>
                    {Object.keys(HABIT_ICONS).map((k) => (
                      <option key={k} value={k}>
                        {HABIT_LABEL[k] ?? k}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-primary-900">
                  <span className="font-semibold">מסלול</span>
                  <input
                    defaultValue={selected.track ?? 'main'}
                    key={`track-${selected.id}`}
                    disabled={busy === `meta-${selected.id}`}
                    onBlur={(e) => {
                      const v = e.target.value.trim() || 'main';
                      if (v !== (selected.track ?? 'main')) void patchStationMeta(selected.id, { track: v });
                    }}
                    className="min-h-11 rounded-xl bg-surface-sunken/70 px-3 py-1.5 ring-1 ring-hairline"
                    dir="ltr"
                  />
                </label>
              </div>

              <div className="mt-4 flex gap-1 rounded-2xl bg-surface-sunken/80 p-1 ring-1 ring-hairline/70">
                {(
                  [
                    { key: 'steps' as const, label: 'צעדים', icon: Footprints },
                    { key: 'cover' as const, label: 'תמונת רקע', icon: ImageIcon },
                  ] as const
                ).map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPopupTab(key)}
                    className={cn(
                      'flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold transition-all sm:text-sm',
                      popupTab === key
                        ? 'bg-surface text-ink shadow-xs ring-1 ring-hairline'
                        : 'border border-transparent text-ink-soft hover:bg-surface-elevated',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              {failure ? <div className="mb-3">{failure}</div> : null}
              {popupTab === 'steps' ? (
                <ul className="space-y-2">
                  {stepsByStation(selected.id).length === 0 ? (
                    <li className="rounded-2xl border border-dashed border-hairline bg-background-card/20 py-10 text-center text-sm text-ink-faint">
                      אין צעדים בתחנה זו
                    </li>
                  ) : (
                    stepsByStation(selected.id).map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-surface ring-1 ring-hairline/70 px-3 py-2.5"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary-300/35 bg-primary-500/10 text-xs font-black text-primary-800">
                            {s.step_number}
                          </span>
                          <span className="truncate text-sm font-semibold text-ink">{s.title}</span>
                        </span>
                        <Link href={`${opsBase}/steps/${s.id}`} className={opsGlassBtnClass}>
                          <Edit3 className="h-3.5 w-3.5" />
                          עריכה
                        </Link>
                      </li>
                    ))
                  )}
                </ul>
              ) : (
                <AdminStationCoverPanel
                  embedded
                  stationId={selected.id}
                  stationTitle={selected.title}
                  initialCover={{
                    coverImageKey: selected.cover_image_key,
                    coverImageCredit: selected.cover_image_credit,
                    coverImageUrl: selected.coverImageUrl,
                  }}
                  onUpdated={(next) => {
                    setStations((prev) =>
                      prev.map((row) =>
                        row.id === selected.id
                          ? {
                              ...row,
                              cover_image_key: next.coverImageKey,
                              cover_image_credit: next.coverImageCredit,
                              coverImageUrl: next.coverImageUrl,
                            }
                          : row,
                      ),
                    );
                  }}
                />
              )}
            </div>

            <footer className="shrink-0 border-t border-hairline bg-background-card/20 px-4 py-3 sm:px-6">
              <button
                type="button"
                onClick={() => setPendingDeleteId(selected.id)}
                disabled={busy === selected.id}
                className={cn(opsGlassBtnDangerClass, 'w-full min-h-11 sm:w-auto')}
              >
                <Trash2 className="h-4 w-4" />
                מחיקת התחנה
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {/* פופאפ הוספת תחנה */}
      {showAddPopup ? (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="תחנה חדשה"
          className="fixed inset-0 z-56 flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <button
            type="button"
            aria-label="סגירה"
            onClick={() => !busy && setShowAddPopup(false)}
            className="absolute inset-0 bg-ink-900/35"
          />
          <div
            className="relative w-full max-w-md overflow-hidden rounded-t-3xl p-5 shadow-lift ring-1 ring-gc/50 sm:rounded-3xl bg-surface"
          >
            <button
              type="button"
              onClick={() => !busy && setShowAddPopup(false)}
              className="absolute inset-e-3 top-3 inline-flex size-11 items-center justify-center rounded-lg bg-surface ring-1 ring-hairline/70 text-ink-soft hover:bg-surface-elevated"
              aria-label="סגירה"
            >
              <X className="h-4 w-4" />
            </button>
            <h3 className="mb-4 pe-12 font-display text-xl font-extrabold text-ink">תחנה חדשה</h3>
            <form onSubmit={addStation} className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-soft">שם תחנה</span>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className={opsInputClass}
                  placeholder="למשל: יסודות שינה"
                  autoFocus
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-soft">מקום במסע</span>
                <input
                  type="number"
                  value={newSort}
                  onChange={(e) => setNewSort(Number(e.target.value))}
                  className={opsInputClass}
                  min={0}
                />
              </label>
              {failure}
              <button type="submit" disabled={busy === 'add' || !newTitle.trim()} className={cn(opsGlassBtnPrimaryClass, 'w-full min-h-11')}>
                <Layers className="h-4 w-4" />
                הוספת התחנה
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* פופאפ מצב סוכן — יצירת מסע שלם ב-AI */}
      {showAiPopup ? (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="מסע חדש עם AI"
          className="fixed inset-0 z-57 flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <button
            type="button"
            aria-label="סגירה"
            onClick={() => !aiBusy && setShowAiPopup(false)}
            className="absolute inset-0 bg-ink-900/40"
          />
          <div
            className="relative w-full max-w-lg overflow-hidden rounded-t-3xl p-5 shadow-lift ring-1 ring-gc/50 sm:rounded-3xl bg-surface"
          >
            <button
              type="button"
              onClick={() => !aiBusy && setShowAiPopup(false)}
              className="absolute inset-e-3 top-3 inline-flex size-11 items-center justify-center rounded-lg bg-surface ring-1 ring-hairline/70 text-ink-soft hover:bg-surface-elevated"
              aria-label="סגירה"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mb-1 flex items-center gap-2 pe-12">
              <Sparkles className="h-5 w-5 text-primary-700" aria-hidden />
              <h3 className="font-display text-xl font-extrabold text-ink">מסע חדש עם AI</h3>
            </div>
            <p className="mb-4 text-sm leading-relaxed text-ink-soft">
              מתארים את המסע, ואלמוג בונה תחנות וצעדים כטיוטה. שום דבר לא מתפרסם לבד.
            </p>

            {aiResult ? (
              <div className="space-y-3">
                <div className="rounded-2xl bg-surface/85 ring-1 ring-hairline/70 px-4 py-3 text-sm font-semibold text-primary-900">
                  נוצרו {aiResult.stations} תחנות ו-{aiResult.steps} צעדים כטיוטה. הם כבר ברשימה, ובכל צעד אפשר להמשיך עם סוכן ה-AI.
                </div>
                {aiResult.missingSteps > 0 ? (
                  <Banner tone="warn" title={`${aiResult.missingSteps} צעדים לא נשמרו. כדאי לבדוק את הרשימה ולהוסיף אותם ידנית.`} />
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setShowAiPopup(false);
                    setAiPrompt('');
                    setAiResult(null);
                  }}
                  className={cn(opsGlassBtnPrimaryClass, 'w-full min-h-11')}
                >
                  סיום
                </button>
              </div>
            ) : (
              <form onSubmit={generateJourneyWithAi} className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-ink-soft">תיאור המסע</span>
                  <textarea
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    className={cn(opsInputClass, 'min-h-28 resize-y')}
                    placeholder="למשל: 30 יום לשינה טובה יותר, למתחילים. מתחילים בהבנת השינה ומסיימים בשגרת ערב קבועה."
                    autoFocus
                  />
                </label>
                <div className="flex gap-3">
                  <label className="flex-1">
                    <span className="mb-1 block text-xs font-bold text-ink-soft">תחנות (לא חובה)</span>
                    <input
                      type="number"
                      value={aiStations}
                      onChange={(e) => setAiStations(e.target.value === '' ? '' : Number(e.target.value))}
                      className={opsInputClass}
                      min={1}
                      max={12}
                      placeholder="אוטומטי"
                    />
                  </label>
                  <label className="flex-1">
                    <span className="mb-1 block text-xs font-bold text-ink-soft">צעדים בתחנה (לא חובה)</span>
                    <input
                      type="number"
                      value={aiStepsPer}
                      onChange={(e) => setAiStepsPer(e.target.value === '' ? '' : Number(e.target.value))}
                      className={opsInputClass}
                      min={1}
                      max={12}
                      placeholder="אוטומטי"
                    />
                  </label>
                </div>
                {aiError ? (
                  <p className="rounded-xl bg-coral-100 px-3 py-2 text-xs font-semibold text-coral-800">
                    {aiError}
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={aiBusy || aiPrompt.trim().length < 10}
                  className={cn(opsGlassBtnPrimaryClass, 'w-full min-h-11')}
                >
                  {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                  {aiBusy ? 'אלמוג בונה את המסע…' : 'יצירת המסע'}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
