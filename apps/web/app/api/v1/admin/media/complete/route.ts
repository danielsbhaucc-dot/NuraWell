import { NextResponse, after } from 'next/server';
import { internalApiError } from '@/lib/api/error-response';
import { scanStorage } from '@/lib/module-api/legal/lib-legal-media-ingest';
import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { readJsonBody } from '@/lib/api/json-request';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildPublicUrlForUpload } from '@/lib/module-api/site-content/lib-cdn-public-media';
import { bucketForKind, buildMediaObjectKey } from '@/lib/module-api/site-content/lib-media-media-asset-keys';
import { nurawellPlaylistFromVideoId } from '@/lib/module-api/journey/lib-journey-bunny-pull';
import {
  mediaCompleteUploadSchema,
  mediaCompleteVideoSchema,
} from '@/lib/validation/media-asset';
import { getR2Client, r2BucketNameForMediaBucket } from '@/lib/module-api/site-content/lib-storage-r2-almog';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;

  const videoParsed = mediaCompleteVideoSchema.safeParse(raw.value);
  if (videoParsed.success) {
    return completeVideo(auth.user.id, videoParsed.data);
  }

  const uploadParsed = mediaCompleteUploadSchema.safeParse(raw.value);
  if (!uploadParsed.success) {
    return NextResponse.json({ error: 'פרטי השלמה לא תקינים' }, { status: 400 });
  }

  return completeUpload(auth.user.id, uploadParsed.data);
}

async function completeUpload(
  userId: string,
  data: ReturnType<typeof mediaCompleteUploadSchema.parse>
) {
  const bucketLabel = bucketForKind(data.kind);
  const bucket = r2BucketNameForMediaBucket(bucketLabel);
  if (!bucket) {
    return NextResponse.json({ error: `חסרה הגדרת דלי ${bucketLabel}.` }, { status: 500 });
  }

  const expectedKey = buildMediaObjectKey({
    kind: data.kind,
    assetId: data.asset_id,
    contentType: data.mime_type,
    originalFilename: data.original_filename,
  });
  if (data.object_key !== expectedKey) {
    return NextResponse.json({ error: 'מפתח האובייקט לא תואם' }, { status: 400 });
  }

  // Verify the stored object against the declaration: size and content type come
  // from R2 (HeadObject), never from the client. The presigned PUT already binds
  // both, so a mismatch means the upload did not go through the issued URL.
  const MAX_BYTES: Record<string, number> = { image: 2 * 1024 * 1024, audio: 25 * 1024 * 1024, file: 50 * 1024 * 1024 };
  try {
    const s3 = getR2Client();
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: data.object_key }));
    const storedType = (head.ContentType ?? '').trim().toLowerCase().split(';')[0];
    const declaredType = data.mime_type.trim().toLowerCase().split(';')[0];
    if (
      head.ContentLength == null ||
      head.ContentLength !== data.size_bytes ||
      head.ContentLength > (MAX_BYTES[data.kind] ?? 0) ||
      (storedType && storedType !== declaredType)
    ) {
      return NextResponse.json({ error: 'הקובץ שהועלה לא תואם את ההצהרה (גודל/סוג).' }, { status: 400 });
    }
  } catch (e) {
    console.error('[media complete] R2 head failed', e);
    return NextResponse.json({ error: 'הקובץ עדיין לא נמצא ב-R2. נסה שוב.' }, { status: 409 });
  }

  const publicUrl = buildPublicUrlForUpload({ kind: data.kind, objectKey: data.object_key });
  const admin = createAdminClient();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: row, error } = await admin
    .from('media_assets')
    .insert({
      id: data.asset_id,
      kind: data.kind,
      file_subtype: data.file_subtype ?? (data.kind === 'file' ? 'other' : null),
      bucket: bucketLabel,
      object_key: data.object_key,
      public_url: publicUrl,
      title: data.title ?? data.original_filename ?? 'ללא שם',
      original_filename: data.original_filename ?? null,
      mime_type: data.mime_type,
      size_bytes: data.size_bytes,
      original_bytes: data.original_bytes ?? null,
      width: data.width ?? null,
      height: data.height ?? null,
      duration_seconds: data.duration_seconds ?? null,
      alt_text: data.alt_text ?? null,
      folder: data.folder ?? null,
      source: data.source,
      credit: data.credit ?? {},
      created_by: userId,
    })
    .select('*')
    .single();

  if (error) return internalApiError(error);
  // legal provenance: hash + record the new file right after the response (never blocks the upload)
  after(() => scanStorage(createAdminClient(), { only: (row as { id: string }).id }).then(() => undefined, () => undefined));

  return NextResponse.json({ ...row, url: publicUrl });
}

async function completeVideo(
  userId: string,
  data: ReturnType<typeof mediaCompleteVideoSchema.parse>
) {
  let externalUrl = data.external_url?.trim() ?? null;
  const externalId = data.external_id?.trim() ?? null;

  if (!externalUrl && externalId) {
    externalUrl = nurawellPlaylistFromVideoId(externalId);
  }

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: row, error } = await admin
    .from('media_assets')
    .insert({
      kind: 'video',
      provider: 'bunny',
      external_id: externalId,
      external_url: externalUrl,
      public_url: externalUrl,
      title: data.title,
      alt_text: data.alt_text ?? null,
      folder: data.folder ?? null,
      source: data.source,
      credit: data.credit ?? {},
      created_by: userId,
    })
    .select('*')
    .single();

  if (error) return internalApiError(error);
  // legal provenance: hash + record the new file right after the response (never blocks the upload)
  after(() => scanStorage(createAdminClient(), { only: (row as { id: string }).id }).then(() => undefined, () => undefined));

  return NextResponse.json({ ...row, url: externalUrl });
}
