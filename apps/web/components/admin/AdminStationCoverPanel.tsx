'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { useState } from 'react';
import { ImageIcon, Loader2, Trash2, CheckCircle2, AlertTriangle, ImagePlus } from 'lucide-react';
import type { StationCoverCredit } from '@/lib/module-api/site-content/lib-media-stock-image-attribution';
import { useMediaManager } from '@/lib/module-api/site-content/components-media-manager-MediaManagerProvider';
import { applyStationCoverFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';
import type { MediaAsset } from '@/lib/module-api/site-content/components-media-manager-types';
import { buildJourneyStationUploadFolder } from '@/lib/module-api/site-content/lib-media-manager-folders';
import { GlassConfirmDialog } from '@/lib/module-api/site-content/components-media-manager-GlassConfirmDialog';
import { opsGlassBtnClass, opsGlassBtnDangerClass } from '@/components/admin/OpsPanel';

type StationCoverState = {
  coverImageKey: string | null;
  coverImageCredit: StationCoverCredit | null;
  coverImageUrl: string | null;
};

type AdminStationCoverPanelProps = {
  stationId: string;
  stationTitle: string;
  initialCover: StationCoverState;
  onUpdated: (next: StationCoverState) => void;
  /** בתוך פופאפ — ללא מסגרות חיצוניות */
  embedded?: boolean;
};

export function AdminStationCoverPanel({
  stationId,
  stationTitle,
  initialCover,
  onUpdated,
  embedded = false,
}: AdminStationCoverPanelProps) {
  const { open } = useMediaManager();
  const [cover, setCover] = useState(initialCover);
  const [applyBusy, setApplyBusy] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const hasCover = Boolean(cover.coverImageUrl);

  const pickFromManager = () => {
    open({
      kind: 'image',
      mode: 'pick',
      title: `תמונת רקע: ${stationTitle}`,
      uploadFolder: buildJourneyStationUploadFolder(stationTitle),
      onSelect: (asset: MediaAsset) => void applyAsset(asset),
    });
  };

  const applyAsset = async (asset: MediaAsset) => {
    if (!asset.object_key || applyBusy) return;
    setApplyBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await applyStationCoverFromAsset({ stationId, asset });
      const data = (await res.json()) as {
        ok?: boolean;
        cover_url?: string | null;
        station?: { cover_image_key?: string | null; cover_image_credit?: StationCoverCredit | null };
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(hebrewError(data.error, 'שמירת תמונת התחנה נכשלה'));
        return;
      }
      const next: StationCoverState = {
        coverImageKey: data.station?.cover_image_key ?? asset.object_key,
        coverImageCredit: data.station?.cover_image_credit ?? null,
        coverImageUrl: data.cover_url ?? asset.url ?? null,
      };
      setCover(next);
      onUpdated(next);
      setSuccess('תמונת הרקע נשמרה ותוצג במסע.');
    } catch {
      setError('לא הצלחנו להחיל את התמונה.');
    } finally {
      setApplyBusy(false);
    }
  };

  const removeCover = async () => {
    if (removeBusy || !cover.coverImageKey) return;
    setRemoveBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/api/v1/admin/journey-stations/cover', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ station_id: stationId }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(hebrewError(data.error, 'הסרת תמונת הרקע נכשלה'));
        return;
      }
      const next: StationCoverState = {
        coverImageKey: null,
        coverImageCredit: null,
        coverImageUrl: null,
      };
      setCover(next);
      onUpdated(next);
      setSuccess('תמונת הרקע הוסרה.');
    } catch {
      setError('שגיאת רשת בהסרת התמונה.');
    } finally {
      setRemoveBusy(false);
      setConfirmRemove(false);
    }
  };

  return (
    <>
      <CoverSummaryRow
        embedded={embedded}
        hasCover={hasCover}
        coverUrl={cover.coverImageUrl}
        applyBusy={applyBusy}
        onOpen={pickFromManager}
      />

      {hasCover ? (
        <div className={embedded ? 'mt-3' : 'border-t border-hairline bg-background-card/20 px-4 py-3 sm:px-5'}>
          <CoverPreview cover={cover} onRemove={() => setConfirmRemove(true)} removeBusy={removeBusy} />
        </div>
      ) : null}

      {error ? (
        <p className="mx-4 mb-3 inline-flex items-start gap-2 rounded-xl border border-coral-200/80 bg-coral-500/10 px-3 py-2 text-sm text-coral-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="mx-4 mb-3 inline-flex items-center gap-2 rounded-xl border border-primary-200/80 bg-primary-500/10 px-3 py-2 text-sm text-primary-900">
          <CheckCircle2 className="h-4 w-4" />
          {success}
        </p>
      ) : null}

      <GlassConfirmDialog
        open={confirmRemove}
        title="הסרת תמונת רקע"
        message="להסיר את תמונת הרקע של התחנה?"
        confirmLabel="הסרה"
        danger
        busy={removeBusy}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void removeCover()}
      />
    </>
  );
}

function CoverSummaryRow({
  embedded,
  hasCover,
  coverUrl,
  applyBusy,
  onOpen,
}: {
  embedded?: boolean;
  hasCover: boolean;
  coverUrl: string | null;
  applyBusy: boolean;
  onOpen: () => void;
}) {
  return (
    <div
      className={
        embedded
          ? 'rounded-2xl bg-surface ring-1 ring-hairline/70 p-4'
          : 'border-t border-hairline bg-background-card/20 px-4 py-3 sm:px-5'
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface ring-1 ring-hairline/70 shadow-xs">
            {hasCover && coverUrl ? (
              <img src={coverUrl} alt="" aria-hidden className="h-full w-full object-cover" />
            ) : (
              <ImageIcon className="h-5 w-5 text-ink-faint" aria-hidden />
            )}
          </div>
          <div className="min-w-0 text-start">
            <p className="text-sm font-bold text-ink">תמונת רקע לכרטיס התחנה</p>
            <p className="mt-0.5 text-xs text-ink-faint">
              {hasCover ? 'מוגדרת תמונה שתוצג במסע.' : 'לא הוגדרה תמונה, לכן יוצג עיצוב ברירת המחדל.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpen}
          disabled={applyBusy}
          className={`${opsGlassBtnClass} min-h-10 self-end sm:self-center`}
        >
          {applyBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          {hasCover ? 'החלפת תמונה' : 'העלאת תמונה'}
        </button>
      </div>
    </div>
  );
}

function CoverPreview({
  cover,
  onRemove,
  removeBusy,
}: {
  cover: StationCoverState;
  onRemove: () => void;
  removeBusy: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-hairline/70">
      <div className="relative min-h-[120px]">
        {cover.coverImageUrl ? (
          <img src={cover.coverImageUrl} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" />
        ) : null}
        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(180deg, rgba(6,78,59,0.55) 0%, rgba(15,23,42,0.72) 100%)',
          }}
        />
        <div className="relative z-10 flex items-end justify-end p-3">
          <button
            type="button"
            onClick={onRemove}
            disabled={removeBusy}
            className={`${opsGlassBtnDangerClass} text-on-dark border-hairline bg-forest-950/20 hover:bg-forest-950/30`}
          >
            {removeBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            הסרת תמונה
          </button>
        </div>
      </div>
    </div>
  );
}
