import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { buildXmp, CC0_URL, readXmp, rightsProblems, RightsError, searchCc0, type RightsRecord } from '@platform/media-rights';
import { COMMERCIAL_POLICY, embedImageRights, embedStockRights, readImageRights } from '@/lib/media/image-rights';
import { optimizeImageToWebP } from '@/lib/media/image-optimization';
import { extractEmbeddedMeta } from '@/lib/legal/media/core';

const base = { obtainedAt: '2026-12-29T10:00:00.000Z', originalSha256: 'a'.repeat(64) };
const cc0: RightsRecord = { ...base, kind: 'cc0', author: 'Travel Adventures', provider: 'stocksnap', sourceUrl: 'https://stocksnap.io/photo/x', licenseName: 'CC0 1.0', licenseUrl: CC0_URL };
const ai: RightsRecord = { ...base, kind: 'ai', model: 'FLUX.1-schnell', prompt: 'ביצה על צלחת & <לחם>', sourceUrl: 'https://nurawell.ai/x', licenseName: 'Apache 2.0', licenseUrl: COMMERCIAL_POLICY.aiModels['FLUX.1-schnell']!.licenseUrl };
const photo = () => sharp({ create: { width: 64, height: 48, channels: 3, background: '#aabbcc' } }).jpeg().toBuffer();

describe('@platform/media-rights', () => {
  it('accepts complete CC0 and approved AI records', () => {
    expect(rightsProblems(cc0, COMMERCIAL_POLICY)).toEqual([]);
    expect(rightsProblems(ai, COMMERCIAL_POLICY)).toEqual([]);
  });
  it('unknown-licence-is-refused', () => {
    expect(rightsProblems({ ...cc0, licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/' }, COMMERCIAL_POLICY)).toHaveLength(1);
    expect(rightsProblems({ ...cc0, kind: 'stock' }, COMMERCIAL_POLICY)[0]).toContain('stocksnap');
    expect(rightsProblems({ ...ai, model: 'constructor' }, COMMERCIAL_POLICY)[0]).toContain('לא אושר');
    expect(rightsProblems({ ...ai, prompt: ' ' }, COMMERCIAL_POLICY)).toHaveLength(1);
    expect(rightsProblems({ ...cc0, author: '', sourceUrl: 'http://x.com', originalSha256: '', obtainedAt: '' }, COMMERCIAL_POLICY)).toHaveLength(4);
  });
  it('a stock photo must link to the stock site itself', () => {
    const r: RightsRecord = { ...cc0, kind: 'stock', provider: 'pexels', licenseUrl: 'https://www.pexels.com/license/', sourceUrl: 'https://notpexels.com/photo/1' };
    expect(rightsProblems(r, COMMERCIAL_POLICY)).toHaveLength(1);
    expect(rightsProblems({ ...r, sourceUrl: 'https://www.pexels.com/photo/1' }, COMMERCIAL_POLICY)).toEqual([]);
  });
  it('record-survives-roundtrip, also with Hebrew and markup in the prompt', () => {
    expect(readXmp(buildXmp(ai))).toEqual(ai);
    expect(readXmp(new TextEncoder().encode(buildXmp(ai)))).toEqual(ai);
    expect(readXmp('<x/>')).toBeNull();
  });
  it('the record is inside the file and survives resizing', async () => {
    const original = await photo();
    const out = await embedImageRights(original, ai);
    expect(out.contentType).toBe('image/jpeg');
    expect(out.record.originalSha256).not.toBe(ai.originalSha256);
    const small = await optimizeImageToWebP(out.buffer, 32, 24);
    expect(await readImageRights(small)).toEqual(out.record);
    // the existing legal scan recognises it too
    const seen = extractEmbeddedMeta(small, 'image/webp');
    expect(seen).toMatchObject({ artist: 'FLUX.1-schnell', copyright: 'Apache 2.0', ai_hint: 'other' });
  });
  it('writes the photographer and page of a stock photo, in every format we store', async () => {
    const credit = { source: 'pexels' as const, photographer: 'Dana', page_url: 'https://www.pexels.com/photo/1/', provider_url: 'https://www.pexels.com/' };
    for (const f of ['png', 'webp', 'avif'] as const) {
      const { buffer, contentType } = await embedStockRights(await sharp(await photo()).toFormat(f).toBuffer(), credit);
      expect(contentType).toBe(`image/${f}`);
      expect(await readImageRights(buffer)).toMatchObject({ kind: 'stock', author: 'Dana', sourceUrl: credit.page_url });
    }
  });
  it('refuses before writing', async () => {
    await expect(embedImageRights(await photo(), { ...ai, model: 'mystery' })).rejects.toBeInstanceOf(RightsError);
  });
  it('CC0 search drops rows that are not provably CC0', async () => {
    const row = { license: 'cc0', license_url: CC0_URL, mature: false, foreign_landing_url: 'https://stocksnap.io/photo/x', url: 'https://cdn.stocksnap.io/x.jpg', creator: 'A', source: 'stocksnap', title: 't', width: 1, height: 1 };
    const results = [row, { ...row, license: 'by' }, { ...row, creator: null }, { ...row, foreign_landing_url: 'http://a.b' }, { ...row, license_url: 'https://creativecommons.org/licenses/by/4.0/' }];
    const hits = await searchCc0('eggs', async () => ({ ok: true, status: 200, json: async () => ({ results }) }));
    expect(hits).toHaveLength(1);
  });
});
