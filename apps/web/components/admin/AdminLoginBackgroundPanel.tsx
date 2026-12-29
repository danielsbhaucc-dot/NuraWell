'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { useCallback, useEffect, useState } from 'react';
import { ImageIcon, Loader2, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useMediaManager } from '@/lib/module-api/site-content/components-media-manager-MediaManagerProvider';
import { applyLoginBackgroundFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';
import type { MediaAsset } from '@/lib/module-api/site-content/components-media-manager-types';
import { GlassConfirmDialog } from '@/lib/module-api/site-content/components-media-manager-GlassConfirmDialog';

export function AdminLoginBackgroundPanel() {
  const { open } = useMediaManager();
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [applyBusy, setApplyBusy] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const loadCurrent = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/admin/login-background', { credentials: 'include' });
      const data = (await res.json()) as { cover_url?: string | null };
      setCoverUrl(data.cover_url ?? null);
    } catch {
      setCoverUrl(null);
    }
  }, []);

  useEffect(() => {
    void loadCurrent();
  }, [loadCurrent]);

  const applyAsset = async (asset: MediaAsset) => {
    if (!asset.object_key || applyBusy) return;
    setApplyBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await applyLoginBackgroundFromAsset(asset);
      const data = (await res.json()) as { ok?: boolean; cover_url?: string; error?: string };
      if (!res.ok || !data.ok) {
        setError(hebrewError(data.error, 'שמירה נכשלה'));
        return;
      }
      setCoverUrl(data.cover_url ?? asset.url ?? null);
      setSuccess('רקע ההתחברות עודכן.');
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setApplyBusy(false);
    }
  };

  const remove = async () => {
    setRemoveBusy(true);
    try {
      const res = await fetch('/api/v1/admin/login-background', { method: 'DELETE', credentials: 'include' });
      if (!res.ok) {
        setError('הסרה נכשלה');
        return;
      }
      setCoverUrl(null);
      setSuccess('רקע ההתחברות הוסר.');
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setRemoveBusy(false);
      setConfirmRemove(false);
    }
  };

  return (
    <section className="rounded-3xl bg-surface ring-1 ring-hairline/70 p-4 sm:p-5" dir="rtl">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary-700 text-on-dark shadow-md">
          <ImageIcon className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h2 className="font-display text-lg font-black text-ink">רקע דף התחברות</h2>
          <p className="text-sm text-ink-soft">בוחרים תמונה מספריית המדיה, או מעלים חדשה.</p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="h-20 w-32 overflow-hidden rounded-xl bg-surface ring-1 ring-hairline/70">
          {coverUrl ? (
            <img src={coverUrl} alt="" aria-hidden className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center">
              <ImageIcon className="h-6 w-6 text-ink-faint" />
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={applyBusy}
          onClick={() =>
            open({
              kind: 'image',
              mode: 'pick',
              title: 'רקע התחברות',
              onSelect: (a) => void applyAsset(a),
            })
          }
          className="rounded-xl bg-primary-800/85 px-4 py-2 text-sm font-bold text-on-dark disabled:opacity-50"
        >
          {applyBusy ? <Loader2 className="inline h-4 w-4 animate-spin" /> : null} העלאת תמונה
        </button>
        {coverUrl ? (
          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            className="rounded-xl border border-coral-300/60 bg-coral-500/10 px-3 py-2 text-sm font-bold text-coral-900"
          >
            הסרה
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-coral-800">
          <AlertTriangle className="h-4 w-4" /> {error}
        </p>
      ) : null}
      {success ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-primary-800">
          <CheckCircle2 className="h-4 w-4" /> {success}
        </p>
      ) : null}

      <GlassConfirmDialog
        open={confirmRemove}
        title="הסרת רקע"
        message="להסיר את רקע דף ההתחברות?"
        danger
        busy={removeBusy}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void remove()}
      />
    </section>
  );
}
