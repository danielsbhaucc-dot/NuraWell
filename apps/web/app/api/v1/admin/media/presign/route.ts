import { NextResponse } from 'next/server';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { readJsonBody } from '@/lib/api/json-request';
import { mediaPresignSchema } from '@/lib/validation/media-asset';
import {
  bucketForKind,
  buildMediaObjectKey,
  newMediaAssetId,
} from '@/lib/module-api/site-content/lib-media-media-asset-keys';
import { inferFileSubtype } from '@/lib/module-api/site-content/lib-media-file-subtype';
import { r2BucketNameForMediaBucket } from '@/lib/module-api/site-content/lib-storage-r2-almog';
import { createR2PutPresignedUrl } from '@/lib/module-api/site-content/lib-storage-r2-presign';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';

export const runtime = 'nodejs';

const MAX_BYTES: Record<string, number> = {
  image: 2 * 1024 * 1024,
  audio: 25 * 1024 * 1024,
  file: 50 * 1024 * 1024,
};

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
  const parsed = mediaPresignSchema.safeParse(raw.value);
  if (!parsed.success) {
    return NextResponse.json({ error: 'פרטי העלאה לא תקינים' }, { status: 400 });
  }

  const { kind, content_type, size_bytes, original_filename, file_subtype } = parsed.data;
  if (size_bytes > MAX_BYTES[kind]!) {
    return NextResponse.json({ error: 'הקובץ גדול מהמותר לסוג הזה' }, { status: 400 });
  }
  const bucketLabel = bucketForKind(kind);
  const bucket = r2BucketNameForMediaBucket(bucketLabel);
  if (!bucket) {
    return NextResponse.json(
      { error: `חסרה הגדרת דלי ${bucketLabel} בשרת.` },
      { status: 500 }
    );
  }

  const assetId = newMediaAssetId();
  const subtype =
    kind === 'file'
      ? file_subtype ?? inferFileSubtype(original_filename ?? 'file.bin', content_type)
      : undefined;
  const objectKey = buildMediaObjectKey({
    kind,
    assetId,
    contentType: content_type,
    originalFilename: original_filename,
  });

  const uploadUrl = createR2PutPresignedUrl({
    bucket,
    key: objectKey,
    expiresSeconds: 300,
    contentType: content_type,
    contentLength: size_bytes,
  });

  return NextResponse.json({
    asset_id: assetId,
    object_key: objectKey,
    bucket: bucketLabel,
    upload_url: uploadUrl,
    expires_in: 300,
    max_bytes: MAX_BYTES[kind],
    file_subtype: subtype ?? null,
  });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
