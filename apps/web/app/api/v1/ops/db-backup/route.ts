import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeDbBackupRequest } from '@/lib/api/authorize-db-backup';
import { legalBucket, legalR2Client } from '@/lib/module-api/legal/lib-legal-evidence-storage';
import { createR2GetPresignedUrl, createR2PutPresignedUrl } from '@/lib/module-api/site-content/lib-storage-r2-presign';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PREFIX = 'backups/db/';
const RETENTION_DAYS = 30;
const NAME = /^nurawell-db-(\d{8}T\d{6}Z)\.dump\.age$/;
/** Objects finalize may prune: exactly a dump or its .sha256 sidecar, directly under PREFIX. */
const PRUNABLE = /^nurawell-db-(\d{8}T\d{6}Z)\.dump\.age(\.sha256)?$/;
/** A presigned name must carry a stamp close to now (no pre-claiming or rewriting of old/future names). */
const STAMP_SKEW_MS = 6 * 3600_000;
/** Never prune below this many verified dumps, whatever their age. */
const KEEP_MIN = 7;
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('presign'), name: z.string().regex(NAME) }),
  z.object({ action: z.literal('presign_latest_get') }),
  z.object({ action: z.literal('finalize'), name: z.string().regex(NAME), sha256: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int().positive() }),
]);

function stampToMs(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) : NaN;
}

/**
 * Nightly encrypted DB backup sink (Bearer DB_BACKUP_SECRET only). The dump is age-encrypted in CI before
 * it leaves the runner; this route only hands out short-lived upload URLs for backups/db/ in the
 * EU legal bucket, then verifies size + SHA-256 server-side and prunes copies older than 30 days.
 */
export async function POST(request: Request) {
  const denied = await authorizeDbBackupRequest(request);
  if (denied) return denied;
  const bucket = legalBucket();
  if (!bucket) return NextResponse.json({ error: 'no_bucket' }, { status: 500 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const jurisdiction = process.env.R2_LEGAL_JURISDICTION?.trim() || null;
  const b = parsed.data;

  if (b.action === 'presign') {
    const stampMs = stampToMs(NAME.exec(b.name)![1]!);
    if (!Number.isFinite(stampMs) || Math.abs(Date.now() - stampMs) > STAMP_SKEW_MS) {
      return NextResponse.json({ error: 'stale_name' }, { status: 422 });
    }
    // Write-once: refuse to hand out an upload URL for a key that already exists (dump or sidecar).
    const { HeadObjectCommand } = await import('@aws-sdk/client-s3');
    const hc = await legalR2Client();
    for (const key of [PREFIX + b.name, `${PREFIX}${b.name}.sha256`]) {
      try {
        await hc.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return NextResponse.json({ error: 'exists' }, { status: 409 });
      } catch (e) {
        const status = (e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
        if (status !== 404) return NextResponse.json({ error: 'head_failed' }, { status: 502 });
      }
    }
    const mk = (key: string) => createR2PutPresignedUrl({ bucket, key, expiresSeconds: 900, jurisdiction });
    return NextResponse.json({ url: mk(PREFIX + b.name), sha_url: mk(`${PREFIX}${b.name}.sha256`) }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const { GetObjectCommand, ListObjectsV2Command, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const c = await legalR2Client();

  if (b.action === 'presign_latest_get') {
    // Restore drill: newest encrypted (age) dump + its hash. Ciphertext only; the age key never touches the app.
    let latest: string | null = null; let tk: string | undefined;
    do {
      const l = await c.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: PREFIX, ContinuationToken: tk }));
      for (const o of l.Contents ?? []) { const n = (o.Key ?? '').slice(PREFIX.length); if (NAME.test(n) && (!latest || n > latest)) latest = n; }
      tk = l.IsTruncated ? l.NextContinuationToken : undefined;
    } while (tk);
    if (!latest) return NextResponse.json({ error: 'none' }, { status: 404 });
    const mk = (key: string) => createR2GetPresignedUrl({ bucket, key, expiresSeconds: 300, jurisdiction });
    return NextResponse.json({ name: latest, url: mk(PREFIX + latest), sha_url: mk(`${PREFIX}${latest}.sha256`) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const obj = await c.send(new GetObjectCommand({ Bucket: bucket, Key: PREFIX + b.name }));
  if (Number(obj.ContentLength) !== b.size) return NextResponse.json({ error: 'size_mismatch' }, { status: 422 });
  const h = createHash('sha256');
  for await (const chunk of obj.Body as AsyncIterable<Uint8Array>) h.update(chunk);
  if (h.digest('hex') !== b.sha256) return NextResponse.json({ error: 'hash_mismatch' }, { status: 422 });

  // Prune only objects this route created: exact dump/sidecar names directly under PREFIX, older than
  // the retention window, and never the newest KEEP_MIN dumps (a clock or name trick cannot empty the prefix).
  const cutoff = Date.now() - RETENTION_DAYS * 86_400_000;
  const candidates: { key: string; stamp: string; ms: number }[] = [];
  const dumps: string[] = [];
  let token: string | undefined;
  do {
    const l = await c.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: PREFIX, ContinuationToken: token }));
    for (const o of l.Contents ?? []) {
      const rel = (o.Key ?? '').slice(PREFIX.length);
      const m = PRUNABLE.exec(rel);
      if (!m || !o.Key) continue;
      if (!m[2]) dumps.push(m[1]!);
      candidates.push({ key: o.Key, stamp: m[1]!, ms: stampToMs(m[1]!) });
    }
    token = l.IsTruncated ? l.NextContinuationToken : undefined;
  } while (token);
  const keep = new Set(dumps.sort().slice(-KEEP_MIN));
  keep.add(NAME.exec(b.name)![1]!);
  const pruned: string[] = [];
  for (const o of candidates) {
    if (keep.has(o.stamp) || !(o.ms < cutoff)) continue;
    await c.send(new DeleteObjectCommand({ Bucket: bucket, Key: o.key }));
    pruned.push(o.key.slice(PREFIX.length));
  }
  return NextResponse.json({ ok: true, verified: true, pruned });
}
