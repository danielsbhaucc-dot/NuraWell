import { describe, expect, it } from 'vitest';
import { isPrivateIp, validatePublicHttpsUrl } from '@/lib/security/ssrf-guard';
import { buildMediaObjectKey } from '@/lib/media/media-asset-keys';
import { mediaCompleteUploadSchema, mediaPresignSchema } from '@/lib/validation/media-asset';
import { ilikeOrFilter } from '@/lib/supabase/postgrest-filter';
import { clientIp } from '@/lib/auth/http';
import { agentReportSchema } from '@/lib/ai-testers/validation';

describe('SSRF guard (2027-01-01 audit)', () => {
  it('classifies private/reserved IPs as private', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.1.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1']) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });

  it('rejects non-https, credentials, localhost and private literals without DNS', async () => {
    await expect(validatePublicHttpsUrl('http://example.com')).resolves.toBeNull();
    await expect(validatePublicHttpsUrl('https://user:pass@example.com')).resolves.toBeNull();
    await expect(validatePublicHttpsUrl('https://localhost/admin')).resolves.toBeNull();
    await expect(validatePublicHttpsUrl('https://169.254.169.254/latest/meta-data')).resolves.toBeNull();
    await expect(validatePublicHttpsUrl('https://[::1]/')).resolves.toBeNull();
    await expect(validatePublicHttpsUrl('not a url')).resolves.toBeNull();
  });
});

describe('media upload binding (2027-01-01 audit)', () => {
  it('presign requires an exact size', () => {
    const base = { kind: 'image', content_type: 'image/webp' } as const;
    expect(mediaPresignSchema.safeParse(base).success).toBe(false);
    expect(mediaPresignSchema.safeParse({ ...base, size_bytes: 1234 }).success).toBe(true);
    expect(mediaPresignSchema.safeParse({ ...base, size_bytes: 60 * 1024 * 1024 }).success).toBe(false);
  });

  it('complete rejects active mime types and oversize declarations', () => {
    const base = {
      asset_id: '00000000-0000-4000-8000-000000000001',
      object_key: 'media/files/x.bin',
      kind: 'file',
      size_bytes: 10,
    } as const;
    expect(mediaCompleteUploadSchema.safeParse({ ...base, mime_type: 'text/html' }).success).toBe(false);
    expect(mediaCompleteUploadSchema.safeParse({ ...base, mime_type: 'application/pdf' }).success).toBe(true);
    expect(
      mediaCompleteUploadSchema.safeParse({ ...base, mime_type: 'application/pdf', size_bytes: 60 * 1024 * 1024 }).success
    ).toBe(false);
  });

  it('active extensions never survive into the object key', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    for (const name of ['evil.html', 'evil.svg', 'evil.js', 'evil.php']) {
      expect(buildMediaObjectKey({ kind: 'file', assetId: id, contentType: 'application/octet-stream', originalFilename: name }))
        .toBe(`media/files/${id}.bin`);
    }
    expect(buildMediaObjectKey({ kind: 'file', assetId: id, contentType: 'application/pdf', originalFilename: 'doc.pdf' }))
      .toBe(`media/files/${id}.pdf`);
  });
});

describe('PostgREST or-filter escaping', () => {
  it('quotes the term so commas/parentheses are literal', () => {
    expect(ilikeOrFilter(['title'], 'a, (b)')).toBe('title.ilike."%a, (b)%"');
    expect(ilikeOrFilter(['title', 'body'], '50%')).toContain('title.ilike.');
    expect(ilikeOrFilter(['title'], 'x"y')).toBe('title.ilike."%x\\"y%"');
  });
});

describe('rate-limit IP + same-origin paths (extra scan)', () => {
  it('clientIp prefers platform x-real-ip over spoofable x-forwarded-for', () => {
    const req = new Request('https://example.com', { headers: { 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '1.2.3.4' } });
    expect(clientIp(req)).toBe('203.0.113.9');
  });

  it('page_path rejects protocol-relative and backslash redirects', () => {
    expect(agentReportSchema.safeParse({ body: 'x', page_path: '/home' }).success).toBe(true);
    expect(agentReportSchema.safeParse({ body: 'x', page_path: '//evil.com' }).success).toBe(false);
    expect(agentReportSchema.safeParse({ body: 'x', page_path: '/\\evil.com' }).success).toBe(false);
  });
});
