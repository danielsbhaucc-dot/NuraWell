'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { hebrewError } from '@/lib/client/hebrew-error';
import { opsGlassBtnPrimaryClass } from '@/components/admin/OpsPanel';
import { useMediaManager } from '@/lib/module-api/site-content/components-media-manager-MediaManagerProvider';
import { GlassConfirmDialog } from '@/lib/module-api/site-content/components-media-manager-GlassConfirmDialog';
import type { MediaAsset } from '@/lib/module-api/site-content/components-media-manager-types';

export const BACKGROUND_OFFLINE = 'אין תקשורת עם השרת. אפשר לנסות שוב.';
export const BACKGROUND_SOON = 'באתר זה יופיע תוך כמה דקות.';

export function BackgroundSpinner() {
  return <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />;
}

export function StageButton({ busy, active, icon, children, onClick }: { busy: boolean; active: boolean; icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    // design-lint-allow: dark glass button, only on this stage; the ui primitives are made for light surfaces
    <button type="button" aria-busy={busy} disabled={busy} onClick={onClick} className="ops-stage-btn">
      {active ? <BackgroundSpinner /> : icon} {children}
    </button>
  );
}

/** One dark stage: the picture is the subject, everything else stays quiet around it. */
export function BackgroundStage({ title, description, pickTitle, busy, picking, error, success, onPick, preview, side }: {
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

/** Register and chat: one picture that can be replaced or removed. */
export function SimpleBackgroundPanel({ api, apply, title, description, pickTitle, empty }: {
  api: string; apply: (asset: MediaAsset) => Promise<Response>; title: string; description: string; pickTitle: string; empty: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<'apply' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(api, { credentials: 'include' });
      setUrl(((await res.json()) as { cover_url?: string | null }).cover_url ?? null);
    } catch {
      setError(BACKGROUND_OFFLINE);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const change = async (kind: 'apply' | 'remove', request: () => Promise<Response>, done: string) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setSuccess(null);
    try {
      const res = await request();
      const data = (await res.json()) as { ok?: boolean; cover_url?: string; error?: string };
      if (!res.ok || !data.ok) return setError(hebrewError(data.error, 'השינוי לא נשמר. אפשר לנסות שוב.'));
      setUrl(kind === 'apply' ? data.cover_url ?? null : null);
      setSuccess(`${done} ${BACKGROUND_SOON}`);
    } catch {
      setError(BACKGROUND_OFFLINE);
    } finally {
      setBusy(null);
      setConfirmRemove(false);
    }
  };

  return (
    <>
      <BackgroundStage
        title={title} description={description} pickTitle={pickTitle} busy={busy !== null} picking={busy === 'apply'} error={error} success={success}
        onPick={(asset) => { if (asset.object_key) void change('apply', () => apply(asset), 'הרקע הוחלף.'); }}
        preview={
          <div className="space-y-4">
            <div className="ops-stage-frame aspect-video max-w-3xl">
              {/* the address is returned even when no picture was ever chosen, so a picture that fails to load means "none" */}
              {url ? <img src={url} alt="תמונת הרקע שמופיעה עכשיו" onError={() => setUrl(null)} className="h-full w-full object-cover" /> : <p className="grid h-full place-items-center p-6 text-center text-sm font-bold">{empty}</p>}
            </div>
            {url ? <StageButton busy={busy !== null} active={busy === 'remove'} icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setConfirmRemove(true)}>הסרת התמונה</StageButton> : null}
          </div>
        }
      />
      <GlassConfirmDialog
        open={confirmRemove} title="להסיר את התמונה?" message="התמונה תוסר מהאתר, ולא נשמר ממנה עותק כאן. כדי להחזיר אותה צריך לבחור אותה שוב." confirmLabel="הסרת התמונה" danger
        busy={busy === 'remove'} onCancel={() => setConfirmRemove(false)} onConfirm={() => void change('remove', () => fetch(api, { method: 'DELETE', credentials: 'include' }), 'התמונה הוסרה.')}
      />
    </>
  );
}
