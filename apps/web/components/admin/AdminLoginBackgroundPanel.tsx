'use client';

import { useCallback, useEffect, useState } from 'react';
import { History, Undo2 } from 'lucide-react';
import { hebrewError } from '@/lib/client/hebrew-error';
import { BACKGROUND_OFFLINE, BACKGROUND_SOON, BackgroundSpinner, BackgroundStage, StageButton } from '@/components/admin/BackgroundStage';
import { LoginSprig } from '@/lib/module-api/auth-signup/components-onboarding-LoginScene';
import { applyLoginBackgroundFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';
import type { MediaAsset } from '@/lib/module-api/site-content/components-media-manager-types';
import { GlassConfirmDialog } from '@/lib/module-api/site-content/components-media-manager-GlassConfirmDialog';

const API = '/api/v1/admin/login-background';

type View = { cover_url: string | null; previous_url: string | null };
type Busy = 'apply' | 'original' | 'previous' | null;

/** What fills the hero of the login page: the picture, or the drawing when there is none. */
function Scene({ url }: { url: string | null }) {
  return url ? <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_30%]" /> : <LoginSprig className="login-mini-sprig" />;
}

/** The login page itself, small: the picture is judged behind the greeting and next to the form, as visitors see it. */
function LoginMini({ url }: { url: string | null }) {
  return (
    <div role="img" aria-label={url ? 'כך נראה דף הכניסה עכשיו, עם התמונה שנבחרה' : 'כך נראה דף הכניסה עכשיו, עם הציור המקורי'} className="ops-stage-frame login-mini aspect-video">
      <div className={url ? 'login-mini-hero login-mini-shade' : 'login-mini-hero'}><Scene url={url} /></div>
      <div aria-hidden className="login-mini-hello"><span /><p>טוב שחזרת</p></div>
      <div aria-hidden className="login-mini-sheet"><p>כניסה לחשבון</p><i /><i /><b>כניסה</b></div>
    </div>
  );
}

export function AdminLoginBackgroundPanel() {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmOriginal, setConfirmOriginal] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { credentials: 'include' });
      const data = (await res.json()) as Partial<View> & { error?: string };
      if (!res.ok) return setError(hebrewError(data.error, 'לא הצלחנו לבדוק מה הרקע עכשיו.'));
      setView({ cover_url: data.cover_url ?? null, previous_url: data.previous_url ?? null });
    } catch {
      setError(BACKGROUND_OFFLINE);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change = async (kind: Exclude<Busy, null>, request: () => Promise<Response>, done: string) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setSuccess(null);
    try {
      const res = await request();
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) return setError(hebrewError(data.error, 'השינוי לא נשמר. אפשר לנסות שוב.'));
      setSuccess(`${done} ${BACKGROUND_SOON}`);
      await load();
    } catch {
      setError(BACKGROUND_OFFLINE);
    } finally {
      setBusy(null);
      setConfirmOriginal(false);
    }
  };

  const applyAsset = (asset: MediaAsset) => {
    if (asset.object_key) void change('apply', () => applyLoginBackgroundFromAsset(asset), 'הרקע הוחלף.');
  };
  const toOriginal = () => change('original', () => fetch(API, { method: 'DELETE', credentials: 'include' }), 'חזרנו לציור המקורי.');
  const toPrevious = () =>
    change(
      'previous',
      () => fetch(API, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'restore_previous' }) }),
      'התמונה הקודמת חזרה.',
    );

  const options = [
    view?.cover_url ? { key: 'original' as const, url: null, name: 'הציור המקורי', action: 'חזרה למקור', icon: <Undo2 className="h-4 w-4" aria-hidden />, run: () => setConfirmOriginal(true) } : null,
    view?.previous_url ? { key: 'previous' as const, url: view.previous_url, name: 'התמונה הקודמת', action: 'החזרת התמונה', icon: <History className="h-4 w-4" aria-hidden />, run: () => void toPrevious() } : null,
  ].filter((o) => o !== null);

  return (
    <>
      <BackgroundStage
        title="רקע דף הכניסה" description="מה שמוחלף נשמר, ואפשר לחזור אליו." pickTitle="רקע דף הכניסה"
        busy={busy !== null || !view} picking={busy === 'apply'} error={error} success={success} onPick={applyAsset}
        preview={view ? <LoginMini url={view.cover_url} /> : error ? null : <p className="flex items-center gap-2 text-sm"><BackgroundSpinner /> טוען את הרקע הנוכחי</p>}
        side={options.length ? (
          <>
            <h3 className="text-base font-bold">לחזור אחורה</h3>
            <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
              {options.map((o) => (
                <li key={o.key} className="flex items-center gap-3 lg:block lg:space-y-2">
                  <div aria-hidden className="ops-stage-frame login-mini h-20 w-32 shrink-0 lg:h-24 lg:w-full"><Scene url={o.url} /></div>
                  <div className="space-y-2">
                    <p className="text-sm font-bold">{o.name}</p>
                    <StageButton busy={busy !== null} active={busy === o.key} icon={o.icon} onClick={o.run}>{o.action}</StageButton>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      />
      <GlassConfirmDialog
        open={confirmOriginal}
        title="לחזור לציור המקורי?"
        message="התמונה שמופיעה עכשיו תישמר כתמונה הקודמת, ואפשר יהיה להחזיר אותה."
        confirmLabel="חזרה למקור"
        busy={busy === 'original'}
        onCancel={() => setConfirmOriginal(false)}
        onConfirm={() => void toOriginal()}
      />
    </>
  );
}
