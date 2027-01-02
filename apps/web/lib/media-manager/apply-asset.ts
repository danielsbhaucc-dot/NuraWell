import type { MediaAsset } from '@/components/media-manager/types';
import { normalizeStationCoverCredit, type StationCoverCredit } from '@/lib/media/stock-image-attribution';

/** The library keeps a looser credit ({} for an upload, extra fields for a stock picture) than the server accepts. */
function backgroundBody(asset: MediaAsset): string {
  const stock = asset.source === 'pixabay' || asset.source === 'pexels' ? asset.source : null;
  const credit = stock
    ? normalizeStationCoverCredit({
        source: stock,
        photographer: asset.credit?.photographer || asset.credit?.author,
        page_url: asset.credit?.page_url || undefined,
        photographer_url: asset.credit?.photographer_url || undefined,
        provider_url: asset.credit?.provider_url || undefined,
      })
    : null;
  return JSON.stringify({ source_object_key: asset.object_key, credit: credit ?? undefined });
}

/** העתקת תמונה מספריית מדיה לאווטאר אלמוג */
export async function applyAlmogAvatarFromAsset(asset: MediaAsset): Promise<Response> {
  return fetch('/api/v1/admin/almog-avatar', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source_object_key: asset.object_key }),
  });
}

export async function applyMentorAvatarFromAsset(
  mentorId: string,
  asset: MediaAsset
): Promise<Response> {
  return fetch(`/api/v1/admin/mentors/${mentorId}/avatar`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source_object_key: asset.object_key }),
  });
}

export async function applyStationCoverFromAsset(params: {
  stationId: string;
  asset: MediaAsset;
  credit?: StationCoverCredit | null;
}): Promise<Response> {
  const credit =
    params.credit ??
    (params.asset.credit?.photographer && params.asset.credit?.page_url
      ? {
          source: (params.asset.source === 'pexels' ? 'pexels' : 'pixabay') as 'pixabay' | 'pexels',
          photographer: params.asset.credit.photographer ?? params.asset.credit.author ?? '',
          page_url: params.asset.credit.page_url ?? '',
          photographer_url: params.asset.credit.photographer_url,
          provider_url:
            params.asset.credit.provider_url ??
            (params.asset.source === 'pexels'
              ? 'https://www.pexels.com/'
              : 'https://pixabay.com/'),
        }
      : null);

  return fetch('/api/v1/admin/journey-stations/cover', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      station_id: params.stationId,
      source_object_key: params.asset.object_key,
      credit: credit ?? undefined,
    }),
  });
}

export async function applyLoginBackgroundFromAsset(asset: MediaAsset): Promise<Response> {
  return fetch('/api/v1/admin/login-background', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: backgroundBody(asset),
  });
}

export async function applyRegisterBackgroundFromAsset(asset: MediaAsset): Promise<Response> {
  return fetch('/api/v1/admin/register-background', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: backgroundBody(asset),
  });
}

export async function applyChatBackgroundFromAsset(asset: MediaAsset): Promise<Response> {
  return fetch('/api/v1/admin/chat-background', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: backgroundBody(asset),
  });
}
