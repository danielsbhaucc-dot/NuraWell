import { z } from 'zod';
import { buildStationCoverCredit, type StationCoverCredit } from './stock-image-attribution';
import { embedStockRights } from './image-rights';

import crypto from 'crypto';

// מטמון פשוט בזיכרון למניעת הורדות כפולות
const imageCache = new Map<string, { buffer: Buffer; contentType: string; credit: StationCoverCredit }>();

/** מטמון מבוסס hash של תוכן התמונה למניעת העלאות כפולות ל-R2 */
const contentHashCache = new Map<string, { objectKey: string; credit: StationCoverCredit }>();

/** חישוב hash SHA-256 של Buffer */
export function computeContentHash(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** שמירת hash במטמון */
export function cacheContentHash(
  hash: string,
  objectKey: string,
  credit: StationCoverCredit
): void {
  contentHashCache.set(hash, { objectKey, credit });
}

/** בדיקה אם hash קיים במטמון */
export function getCachedContentHash(
  hash: string
): { objectKey: string; credit: StationCoverCredit } | null {
  return contentHashCache.get(hash) ?? null;
}

const pixabayResponseSchema = z.object({
  hits: z.array(
    z.object({
      id: z.number(),
      webformatURL: z.string().url(),
      largeImageURL: z.string().url(),
      user: z.string(),
      pageURL: z.string().url(),
      userImageURL: z.string().url().optional(),
    })
  ),
});

const pexelsResponseSchema = z.object({
  photos: z.array(
    z.object({
      id: z.number(),
      src: z.object({
        original: z.string().url(),
        large2x: z.string().url(),
        medium: z.string().url(),
      }),
      photographer: z.string(),
      photographer_url: z.string().url(),
      url: z.string().url(),
    })
  ),
});

export type StockImageProvider = 'pixabay' | 'pexels';

export interface StockImageResult {
  buffer: Buffer;
  contentType: string;
  credit: StationCoverCredit;
}


const MAX_STOCK_IMAGE_BYTES = 20 * 1024 * 1024;

async function readCapped(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('Stock image too large');
  if (!response.body) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('Stock image too large');
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { await reader.cancel().catch(() => {}); throw new Error('Stock image too large'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** Provider-returned URLs are untrusted input: exact CDN host, https, no redirects, timeout, byte cap. */
async function downloadStockCdnImage(imageUrl: string, allowedHosts: string[]): Promise<{ buffer: Buffer; contentType: string }> {
  const url = new URL(imageUrl);
  if (url.protocol !== 'https:' || url.username || url.password || !allowedHosts.includes(url.hostname)) {
    throw new Error('Stock image URL host not allowed');
  }
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Failed to download image: ${res.status}`);
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  if (!contentType.startsWith('image/')) throw new Error('Stock image content-type not allowed');
  return { buffer: await readCapped(res, MAX_STOCK_IMAGE_BYTES), contentType };
}

async function fetchPixabayImage(query: string): Promise<StockImageResult> {
  const apiKey = process.env.PIXABAY_API_KEY?.trim();
  if (!apiKey) throw new Error('PIXABAY_API_KEY not configured');

  const url = new URL('https://pixabay.com/api/');
  url.searchParams.set('key', apiKey);
  url.searchParams.set('q', query);
  url.searchParams.set('image_type', 'photo');
  url.searchParams.set('orientation', 'horizontal');
  url.searchParams.set('per_page', '3');
  url.searchParams.set('safesearch', 'true');

  const response = await fetch(url.toString(), { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Pixabay API error: ${response.status}`);

  const raw = await response.json();
  const parsed = pixabayResponseSchema.parse(raw);
  if (parsed.hits.length === 0) throw new Error('No images found on Pixabay');

  const hit = parsed.hits[0];
  const imageUrl = hit.largeImageURL || hit.webformatURL;

  const { buffer, contentType } = await downloadStockCdnImage(imageUrl, ['cdn.pixabay.com']);

  const credit = buildStationCoverCredit({
    source: 'pixabay',
    photographer: hit.user,
    page_url: hit.pageURL,
    photographer_url: hit.userImageURL ?? null,
  });

  return { buffer, contentType, credit };
}

async function fetchPexelsImage(query: string): Promise<StockImageResult> {
  const apiKey = process.env.PEXELS_API_KEY?.trim();
  if (!apiKey) throw new Error('PEXELS_API_KEY not configured');

  const url = new URL('https://api.pexels.com/v1/search');
  url.searchParams.set('query', query);
  url.searchParams.set('per_page', '3');
  url.searchParams.set('orientation', 'landscape');

  const response = await fetch(url.toString(), {
    headers: { Authorization: apiKey },
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Pexels API error: ${response.status}`);

  const raw = await response.json();
  const parsed = pexelsResponseSchema.parse(raw);
  if (parsed.photos.length === 0) throw new Error('No images found on Pexels');

  const photo = parsed.photos[0];
  const imageUrl = photo.src.large2x || photo.src.original;

  const { buffer, contentType } = await downloadStockCdnImage(imageUrl, ['images.pexels.com']);

  const credit = buildStationCoverCredit({
    source: 'pexels',
    photographer: photo.photographer,
    page_url: photo.url,
    photographer_url: photo.photographer_url,
  });

  return { buffer, contentType, credit };
}

export async function downloadStockImage(
  query: string,
  provider?: StockImageProvider
): Promise<StockImageResult> {
  const useProvider = provider ?? (process.env.PIXABAY_API_KEY ? 'pixabay' : 'pexels');
  const cacheKey = `${useProvider}:${query.toLowerCase().trim()}`;

  const cached = imageCache.get(cacheKey);
  if (cached) {
    return { ...cached };
  }

  let result: StockImageResult;
  if (useProvider === 'pixabay') {
    result = await fetchPixabayImage(query);
  } else {
    result = await fetchPexelsImage(query);
  }
  // refuses an image whose licence is not on the approved list
  result = { ...result, ...(await embedStockRights(result.buffer, result.credit)) };

  imageCache.set(cacheKey, { buffer: result.buffer, contentType: result.contentType, credit: result.credit });

  return result;
}

/** ניקוי מטמון התמונות (לשימוש בעת מחיקת מדריך) */
export function clearStockImageCache(): void {
  imageCache.clear();
}
