import { randomUUID } from 'node:crypto';
import type { MediaKind } from '@/lib/validation/media-asset';

const SAFE_EXT = /^[a-z0-9]{1,8}$/i;

// Active content must never keep its extension on the public CDN (stored XSS / drive-by).
const BLOCKED_EXT = new Set([
  'html', 'htm', 'shtml', 'xhtml', 'svg', 'xml', 'xsl', 'js', 'mjs', 'cjs',
  'php', 'asp', 'aspx', 'jsp', 'exe', 'dll', 'sh', 'bat', 'cmd', 'com', 'scr', 'jar', 'war', 'hta',
]);

function extensionFromFilename(name: string, fallback: string): string {
  const raw = name.split('.').pop()?.toLowerCase() ?? '';
  if (SAFE_EXT.test(raw) && !BLOCKED_EXT.has(raw)) return raw;
  return fallback;
}

/** מפתח אובייקט ב-R2 לפי סוג מדיה. */
export function buildMediaObjectKey(params: {
  kind: Exclude<MediaKind, 'video'>;
  assetId: string;
  contentType: string;
  originalFilename?: string;
}): string {
  const id = params.assetId;
  if (params.kind === 'image') {
    return `media/images/${id}.webp`;
  }
  if (params.kind === 'audio') {
    return `media/audio/${id}.mp3`;
  }
  const ext = extensionFromFilename(params.originalFilename ?? '', 'bin');
  return `media/files/${id}.${ext}`;
}

export function newMediaAssetId(): string {
  return randomUUID();
}

export function bucketForKind(kind: Exclude<MediaKind, 'video'>): 'images' | 'audio' | 'files' {
  if (kind === 'image') return 'images';
  if (kind === 'audio') return 'audio';
  return 'files';
}
