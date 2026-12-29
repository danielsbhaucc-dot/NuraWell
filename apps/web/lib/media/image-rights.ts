/**
 * Rights record inside the image file. Every image we fetch or generate automatically goes through here:
 * no approved commercial licence, no file.
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { assertCommercial, buildXmp, readXmp, type CommercialPolicy, type RightsRecord } from '@platform/media-rights';
import type { StationCoverCredit } from './stock-image-attribution';

/** Add an entry only after reading the terms at licenseUrl. */
export const COMMERCIAL_POLICY: CommercialPolicy = {
  stock: {
    pexels: { hosts: ['pexels.com'], licenseUrl: 'https://www.pexels.com/license/' },
    pixabay: { hosts: ['pixabay.com'], licenseUrl: 'https://pixabay.com/service/license-summary/' },
  },
  aiModels: {
    // Apache 2.0; the model card allows commercial use (read 2026-12-29)
    'FLUX.1-schnell': { licenseUrl: 'https://huggingface.co/black-forest-labs/FLUX.1-schnell' },
  },
};

const FORMATS: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heif: 'image/avif' };

type WithoutHash<T> = T extends unknown ? Omit<T, 'originalSha256'> : never;

/** Writes the record into the file (same format, near-original quality) and proves it can be read back. */
export async function embedImageRights(original: Buffer, rights: WithoutHash<RightsRecord>): Promise<{ buffer: Buffer; contentType: string; record: RightsRecord }> {
  const record = { ...rights, originalSha256: createHash('sha256').update(original).digest('hex') } as RightsRecord;
  assertCommercial(record, COMMERCIAL_POLICY);
  const { format } = await sharp(original).metadata();
  const contentType = format ? FORMATS[format] : undefined;
  if (!contentType) throw new Error(`פורמט תמונה לא נתמך: ${format ?? 'לא ידוע'}`);
  const img = sharp(original).rotate().withXmp(buildXmp(record));
  const buffer = await (format === 'jpeg' ? img.jpeg({ quality: 95 }) : format === 'webp' ? img.webp({ quality: 95 }) : format === 'png' ? img.png() : img.avif({ quality: 80 })).toBuffer();
  if (!(await readImageRights(buffer))) throw new Error('רישום הזכויות לא נשמר בתוך הקובץ');
  return { buffer, contentType, record };
}

export async function readImageRights(file: Buffer): Promise<RightsRecord | null> {
  const { xmp } = await sharp(file).metadata();
  return xmp ? readXmp(xmp.toString('utf8')) : null;
}

export async function embedStockRights(original: Buffer, credit: StationCoverCredit): Promise<{ buffer: Buffer; contentType: string }> {
  const policy = COMMERCIAL_POLICY.stock[credit.source];
  if (!policy) throw new Error(`אין מדיניות זכויות למקור: ${credit.source}`);
  const { buffer, contentType } = await embedImageRights(original, {
    kind: 'stock',
    provider: credit.source,
    author: credit.photographer,
    authorUrl: credit.photographer_url,
    sourceUrl: credit.page_url,
    licenseName: credit.source === 'pexels' ? 'Pexels License' : 'Pixabay Content License',
    licenseUrl: policy.licenseUrl,
    obtainedAt: new Date().toISOString(),
  });
  return { buffer, contentType };
}
