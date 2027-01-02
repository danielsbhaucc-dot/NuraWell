'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save, Sparkles, Trash2, Wand2 } from 'lucide-react';
import type { MediaAsset } from './types';
import { glassInputClass } from './glass-styles';
import { Banner } from '@/components/ui';
import { aiErrorHebrew } from '@/lib/text/ai-hebrew';

type MediaAssetEditPanelProps = {
  asset: MediaAsset | null;
  onSaved: (asset: MediaAsset) => void;
  onDeleted: (id: string) => void;
  onRequestDelete: () => void;
  deleteBusy?: boolean;
};

export function MediaAssetEditPanel({
  asset,
  onSaved,
  onDeleted,
  onRequestDelete,
  deleteBusy,
}: MediaAssetEditPanelProps) {
  const [title, setTitle] = useState('');
  const [altText, setAltText] = useState('');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [altBusy, setAltBusy] = useState(false);
  const [altError, setAltError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!asset) return;
    setTitle(asset.title ?? '');
    setAltText(asset.alt_text ?? '');
    setFolder(asset.folder ?? '');
    setAltError(null);
    setSaveError(null);
  }, [asset]);

  if (!asset) {
    return (
      <p className="text-sm text-ink-600">בחר פריט מהרשימה לעריכה או מחיקה.</p>
    );
  }

  const generateAlt = async () => {
    if (asset.kind !== 'image') return;
    setAltBusy(true);
    setAltError(null);
    try {
      const res = await fetch('/api/v1/admin/accessibility/generate-alt', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: asset.id, save: false }),
      });
      const data = (await res.json()) as { alt_text?: string; error?: string };
      if (!res.ok || !data.alt_text) throw new Error(data.error);
      setAltText(data.alt_text);
    } catch (e) {
      console.error(e);
      setAltError(aiErrorHebrew(e, 'הטקסט החלופי לא נוצר. אפשר לנסות שוב או לכתוב אותו ידנית.'));
    } finally {
      setAltBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/v1/admin/media/${asset.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || asset.title,
          alt_text: altText.trim() || null,
          folder: folder.trim() || null,
        }),
      });
      const data = (await res.json()) as MediaAsset & { error?: string };
      if (!res.ok) throw new Error(data.error);
      onSaved(data);
    } catch (e) {
      console.error(e);
      setSaveError(aiErrorHebrew(e, 'השינויים לא נשמרו. אפשר לנסות שוב.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs font-bold text-ink-700">עריכה מתקדמת</p>
      <div>
        <label htmlFor={`media-edit-title-${asset.id}`} className="mb-1 block text-xs text-ink-600">
          כותרת
        </label>
        <input
          id={`media-edit-title-${asset.id}`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={glassInputClass}
        />
      </div>
      <div>
        <label className="mb-1 block text-xs text-ink-600" htmlFor={`alt-text-${asset.id}`}>
          טקסט חלופי
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id={`alt-text-${asset.id}`}
            value={altText}
            onChange={(e) => setAltText(e.target.value)}
            className={glassInputClass}
          />
          {asset.kind === 'image' ? (
            <button
              type="button"
              onClick={() => void generateAlt()}
              disabled={altBusy || busy}
              className="inline-flex items-center gap-1 rounded-xl border border-iris-300/70 bg-iris-500/10 px-3 py-2 text-xs font-bold text-iris-900 disabled:opacity-50"
            >
              {altBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Wand2 className="h-3.5 w-3.5" aria-hidden />
              )}
              צור alt
            </button>
          ) : null}
        </div>
        {altError ? <Banner tone="danger" className="mt-2" title={altError} /> : null}
        {asset.kind === 'image' ? (
          <p className="mt-1 text-[10px] text-ink-500">
            <Sparkles className="inline h-3 w-3 align-middle" aria-hidden /> ניתן ליצור alt אוטומטי בעברית — מומלץ לערוך לפני שמירה.
          </p>
        ) : null}
      </div>
      <div>
        <label htmlFor={`media-edit-folder-${asset.id}`} className="mb-1 block text-xs text-ink-600">
          תיקייה
        </label>
        <input
          id={`media-edit-folder-${asset.id}`}
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
          className={glassInputClass}
        />
      </div>
      {asset.url ? (
        <p className="break-all text-[10px] text-ink-500" dir="ltr">
          {asset.url}
        </p>
      ) : null}
      {asset.kind === 'audio' && asset.folder?.startsWith('tts/') ? (
        <p className="rounded-xl border-s-4 border-s-iris-600 bg-surface/85 ring-1 ring-hairline/70 px-3 py-2 text-[11px] leading-relaxed text-iris-900 border border-iris-200/60">
          הקראת שאלה (ElevenLabs · Liam · מנוי מסחרי). ליצירה מחדש — ערכו את הטקסט בעורך הצעד ושמרו.
          {asset.credit?.license ? (
            <span className="mt-1 block text-iris-800/90">רישיון: {asset.credit.license}</span>
          ) : null}
        </p>
      ) : null}
      <a
        href={`/ops/legal?tab=media&asset=${encodeURIComponent(`db:${asset.id}`)}`}
        className="flex items-center justify-between rounded-xl border border-hairline border-s-4 border-s-secondary-600 bg-surface/85 px-3 py-2 text-[11px] font-bold text-secondary-900"
      >
        <span>מקור, רישיון וראיות משפטיות לקובץ הזה</span>
        <span aria-hidden>←</span>
      </a>
      {saveError ? <Banner tone="danger" title={saveError} /> : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-xl bg-primary-800/85 px-3 py-2 text-xs font-bold text-on-dark disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          שמור
        </button>
        <button
          type="button"
          onClick={onRequestDelete}
          disabled={busy || deleteBusy}
          className="inline-flex items-center gap-1 rounded-xl border border-coral-300/60 bg-coral-500/15 px-3 py-2 text-xs font-bold text-coral-900 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          מחק
        </button>
      </div>
    </div>
  );
}

/** מחיקה אחרי אישור — מיוצא לשימוש חיצוני */
export async function deleteMediaAsset(id: string): Promise<boolean> {
  const res = await fetch(`/api/v1/admin/media/${id}`, { method: 'DELETE', credentials: 'include' });
  const data = (await res.json()) as { ok?: boolean };
  return res.ok && Boolean(data.ok);
}
