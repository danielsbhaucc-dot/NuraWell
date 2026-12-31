'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, History, ImagePlus, Loader2, Undo2 } from 'lucide-react';
import { hebrewError } from '@/lib/client/hebrew-error';
import { opsGlassBtnPrimaryClass } from '@/components/admin/OpsPanel';
import { useMediaManager } from '@/lib/module-api/site-content/components-media-manager-MediaManagerProvider';
import { GlassConfirmDialog } from '@/lib/module-api/site-content/components-media-manager-GlassConfirmDialog';
import type { MediaAsset } from '@/lib/module-api/site-content/components-media-manager-types';

const BACKGROUND_OFFLINE = 'אין תקשורת עם השרת. אפשר לנסות שוב.';
const BACKGROUND_SOON = 'באתר זה יופיע תוך כמה דקות.';

function BackgroundSpinner() {
  return <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />;
}

function StageButton({ busy, active, icon, children, onClick }: { busy: boolean; active: boolean; icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    // design-lint-allow: dark glass button, only on this stage; the ui primitives are made for light surfaces
    <button type="button" aria-busy={busy} disabled={busy} onClick={onClick} className="ops-stage-btn">
      {active ? <BackgroundSpinner /> : icon} {children}
    </button>
  );
}

/** One dark stage: the picture is the subject, everything else stays quiet around it. */
function BackgroundStage({ title, description, pickTitle, busy, picking, error, success, onPick, preview, side }: {
  title: string; description: string; pickTitle: string; busy: boolean; picking: boolean; error: string | null; success: string | null;
  onPick: (asset: MediaAsset) => void; preview: ReactNode; side?: ReactNode;
}) {
  const { open } = useMediaManager();
  return (
    <section className="ops-hero ops-stage rounded-3xl p-4 sm:p-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-black">{title}</h2>
          <p className="mt-1 text-sm">{description}</p>
        </div>
        <button type="button" aria-busy={busy} disabled={busy} onClick={() => open({ kind: 'image', mode: 'pick', title: pickTitle, onSelect: onPick })} className={opsGlassBtnPrimaryClass}>
          {picking ? <BackgroundSpinner /> : <ImagePlus className="h-4 w-4" aria-hidden />} החלפת התמונה
        </button>
      </div>
      <div aria-live="polite" className="mt-4 empty:hidden">
        {error ? <p className="ops-stage-note bg-coral-800"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {error}</p> : null}
        {success ? <p className="ops-stage-note bg-primary-800"><CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> {success}</p> : null}
      </div>
      <div className={side ? 'mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-6' : 'mt-5'}>
        {preview}
        {side ? <div className="ops-stage-side">{side}</div> : null}
      </div>
    </section>
  );
}

type View = { cover_url: string | null; previous_url: string | null };
type Busy = 'apply' | 'original' | 'previous' | null;
type Option = { key: 'original' | 'previous'; url: string | null; name: string; action: string; icon: ReactNode; run: () => void };

const isError = (value: View | { error: string }): value is { error: string } => 'error' in value;

/** Reads what is shown now. Never throws: a failure comes back as the sentence to show. */
async function readView(api: string): Promise<View | { error: string }> {
  try {
    const res = await fetch(api, { credentials: 'include' });
    const data = (await res.json()) as Partial<View> & { error?: string };
    return res.ok
      ? { cover_url: data.cover_url ?? null, previous_url: data.previous_url ?? null }
      : { error: hebrewError(data.error, 'לא הצלחנו לבדוק מה הרקע עכשיו.') };
  } catch {
    return { error: BACKGROUND_OFFLINE };
  }
}

/** Null when the change was saved, otherwise the sentence to show. */
async function sendChange(request: () => Promise<Response>): Promise<string | null> {
  try {
    const res = await request();
    const data = (await res.json()) as { ok?: boolean; error?: string };
    return res.ok && data.ok ? null : hebrewError(data.error, 'השינוי לא נשמר. אפשר לנסות שוב.');
  } catch {
    return BACKGROUND_OFFLINE;
  }
}

function GoBack({ options, busy, thumb }: { options: Option[]; busy: Busy; thumb: (url: string | null) => ReactNode }) {
  return (
    <>
      <h3 className="text-base font-bold">לחזור אחורה</h3>
      <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
        {options.map((o) => (
          <li key={o.key} className="flex items-center gap-3 lg:block lg:space-y-2">
            <div aria-hidden className="ops-stage-frame h-20 w-32 shrink-0 lg:h-24 lg:w-full">{thumb(o.url)}</div>
            <div className="space-y-2">
              <p className="text-sm font-bold">{o.name}</p>
              <StageButton busy={busy !== null} active={busy === o.key} icon={o.icon} onClick={o.run}>{o.action}</StageButton>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * One site picture: what is shown now, replacing it, and going back to the original look or to the picture before.
 * `preview` draws the page in small, `thumb` a plain sample; both get null for the original look.
 */
export function BackgroundPanel({ api, apply, title, original, originalDone, preview, thumb }: {
  api: string; apply: (asset: MediaAsset) => Promise<Response>; title: string; original: string; originalDone: string;
  preview: (url: string | null) => ReactNode; thumb: (url: string | null) => ReactNode;
}) {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmOriginal, setConfirmOriginal] = useState(false);

  const load = useCallback(async () => {
    const next = await readView(api);
    if (isError(next)) setError(next.error);
    else setView(next);
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const change = async (kind: Exclude<Busy, null>, request: () => Promise<Response>, done: string) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setSuccess(null);
    const problem = await sendChange(request);
    if (problem) {
      setError(problem);
    } else {
      setSuccess(`${done} ${BACKGROUND_SOON}`);
      await load();
    }
    setBusy(null);
    setConfirmOriginal(false);
  };

  const pick = (asset: MediaAsset) => {
    if (asset.object_key) void change('apply', () => apply(asset), 'הרקע הוחלף.');
  };
  const restore = () => fetch(api, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'restore_previous' }) });

  const options: Option[] = [];
  if (view?.cover_url) options.push({ key: 'original', url: null, name: original, action: 'חזרה למקור', icon: <Undo2 className="h-4 w-4" aria-hidden />, run: () => setConfirmOriginal(true) });
  if (view?.previous_url) options.push({ key: 'previous', url: view.previous_url, name: 'התמונה הקודמת', action: 'החזרת התמונה', icon: <History className="h-4 w-4" aria-hidden />, run: () => void change('previous', restore, 'התמונה הקודמת חזרה.') });
  const waiting = error ? null : <p className="flex items-center gap-2 text-sm"><BackgroundSpinner /> טוען את הרקע הנוכחי</p>;

  return (
    <>
      <BackgroundStage
        title={title} description="מה שמוחלף נשמר, ואפשר לחזור אליו." pickTitle={title}
        busy={busy !== null || !view} picking={busy === 'apply'} error={error} success={success} onPick={pick}
        preview={view ? preview(view.cover_url) : waiting}
        side={options.length ? <GoBack options={options} busy={busy} thumb={thumb} /> : null}
      />
      <GlassConfirmDialog
        open={confirmOriginal} title={`${title}: לחזור למקור?`} message="התמונה שמופיעה עכשיו תישמר כתמונה הקודמת, ואפשר יהיה להחזיר אותה." confirmLabel="חזרה למקור"
        busy={busy === 'original'} onCancel={() => setConfirmOriginal(false)}
        onConfirm={() => void change('original', () => fetch(api, { method: 'DELETE', credentials: 'include' }), originalDone)}
      />
    </>
  );
}
