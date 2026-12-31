import { NextResponse } from 'next/server';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { getPublicCdnImageUrl } from '@/lib/module-api/site-content/lib-cdn-public-images';
import { almogCdnHostname, resolveCdnImagesPrefix } from '@/lib/module-api/agent/lib-ai-almog-avatar';
import { getR2Client, r2ImageBucketName } from '@/lib/module-api/site-content/lib-storage-r2-almog';
import { copyImageSourceToKey } from '@/lib/module-api/site-content/lib-storage-apply-source-image';
import { headPicture, keepAsPrevious, removePicture, swapWithPrevious } from '@/lib/module-api/site-content/lib-storage-background-previous';
import { readJsonBody } from '@/lib/api/json-request';
import {
  LOGIN_BACKGROUND_LEGACY_KEYS,
  LOGIN_BACKGROUND_OBJECT_KEY,
  LOGIN_BACKGROUND_PREVIOUS_KEY,
} from '@/lib/module-api/site-content/lib-storage-login-background';
import { stationCoverCreditSchema, type StationCoverCredit } from '@/lib/validation/admin-journey-station';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { isWebpBuffer, MAX_UPLOAD_BYTES } from '@/lib/validation/webp';
import { applyFromLibrarySchema, restorePreviousSchema } from '@/lib/validation/admin-image-upload';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Same limit as copyImageSourceToKey. */
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

type Settings = { login_background_key?: string | null; login_background_credit?: unknown } | null;

/** The live picture and where the one before it is kept. */
function slots(bucket: string, settings: Settings) {
  const credit = stationCoverCreditSchema.safeParse(settings?.login_background_credit);
  return {
    bucket,
    currentKey: settings?.login_background_key || LOGIN_BACKGROUND_OBJECT_KEY,
    previousKey: LOGIN_BACKGROUND_PREVIOUS_KEY,
    credit: (credit.success ? credit.data : null) as StationCoverCredit | null,
  };
}

export async function GET(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const { supabase } = auth;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await supabase
    .from('site_settings')
    .select('login_background_key, login_background_credit, updated_at')
    .eq('id', 1)
    .maybeSingle();

  const key = data?.login_background_key ?? LOGIN_BACKGROUND_OBJECT_KEY;
  const bucket = r2ImageBucketName();
  if (!bucket) return NextResponse.json({ error: 'חסרה הגדרת אחסון תמונות.' }, { status: 500 });

  let current: Awaited<ReturnType<typeof headPicture>>;
  let previous: Awaited<ReturnType<typeof headPicture>>;
  try {
    [current, previous] = await Promise.all([
      headPicture({ bucket, key }),
      headPicture({ bucket, key: LOGIN_BACKGROUND_PREVIOUS_KEY }),
    ]);
  } catch (e) {
    console.error('[login-background GET]', e);
    return NextResponse.json({ error: 'לא הצלחנו לבדוק מה הרקע עכשיו.' }, { status: 502 });
  }
  // the same picture in both places is not something to go back to
  const kept = previous && previous.etag !== current?.etag ? previous : null;

  return NextResponse.json({
    object_key: key,
    cover_url: current ? getPublicCdnImageUrl(key, current.version) : null,
    previous_url: kept ? getPublicCdnImageUrl(LOGIN_BACKGROUND_PREVIOUS_KEY, kept.version) : null,
    credit: data?.login_background_credit ?? null,
    cdn_hostname: almogCdnHostname(),
    public_object_path: `${resolveCdnImagesPrefix()}/${key}`,
  });
}

export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  try {
    const bucket = r2ImageBucketName();
    if (!bucket) {
      return NextResponse.json({ error: 'חסרה הגדרת אחסון תמונות.' }, { status: 500 });
    }

    const s3 = getR2Client();
    const { supabase } = auth;

    const { data: settings, error: readError } = await supabase
      .from('site_settings')
      .select('login_background_key, login_background_credit')
      .eq('id', 1)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const place = slots(bucket, settings as Settings);

    const ct = request.headers.get('content-type') ?? '';
    if (ct.includes('application/json')) {
      const raw = await readJsonBody(request);
      if (!raw.ok) return raw.response;
      if (restorePreviousSchema.safeParse(raw.value).success) {
        const back = await swapWithPrevious(place);
        if (!back) return NextResponse.json({ error: 'אין תמונה קודמת לחזור אליה.' }, { status: 404 });
        const { error } = await supabase
          .from('site_settings')
          .update({
            login_background_key: place.currentKey,
            login_background_credit: back.credit,
            updated_at: new Date().toISOString(),
          })
          .eq('id', 1);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ ok: true, object_key: place.currentKey });
      }
      const lib = applyFromLibrarySchema.safeParse(raw.value);
      if (!lib.success) return NextResponse.json({ error: 'פרטי התמונה לא תקינים' }, { status: 400 });
      const [source, current] = await Promise.all([
        headPicture({ bucket, key: lib.data.source_object_key.replace(/^\/+/, '') }),
        headPicture({ bucket, key: place.currentKey }),
      ]);
      if (!source) return NextResponse.json({ error: 'קובץ התמונה לא נמצא באחסון. אפשר לבחור אחרת.' }, { status: 404 });
      if (source.size > MAX_SOURCE_BYTES) return NextResponse.json({ error: 'התמונה גדולה מדי. עד 2MB.' }, { status: 400 });
      // choosing the picture that is already there must not push out the one kept before it
      if (current?.etag !== source.etag) await keepAsPrevious(place);
      await copyImageSourceToKey({
        sourceObjectKey: lib.data.source_object_key,
        destObjectKey: LOGIN_BACKGROUND_OBJECT_KEY,
      });
      const { error } = await supabase
        .from('site_settings')
        .update({
          login_background_key: LOGIN_BACKGROUND_OBJECT_KEY,
          login_background_credit: lib.data.credit ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({
        ok: true,
        cover_url: getPublicCdnImageUrl(LOGIN_BACKGROUND_OBJECT_KEY, String(Date.now())),
        object_key: LOGIN_BACKGROUND_OBJECT_KEY,
      });
    }

    const form = await request.formData();
    const file = form.get('file');
    const creditRaw = form.get('credit');

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'לא נבחר קובץ' }, { status: 400 });
    }

    let creditJson: unknown;
    try {
      creditJson = typeof creditRaw === 'string' ? JSON.parse(creditRaw) : null;
    } catch {
      return NextResponse.json({ error: 'קרדיט לא תקין' }, { status: 400 });
    }
    const creditParsed = stationCoverCreditSchema.safeParse(creditJson);
    if (!creditParsed.success) {
      return NextResponse.json({ error: 'קרדיט לא תקין' }, { status: 400 });
    }

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'קובץ גדול מדי' }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (!isWebpBuffer(buf)) {
      return NextResponse.json({ error: 'נדרש WebP' }, { status: 400 });
    }

    await keepAsPrevious(place);

    const oldKey = place.currentKey;
    if (oldKey !== LOGIN_BACKGROUND_OBJECT_KEY) {
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: oldKey }));
      } catch {
        /* ignore */
      }
    }

    for (const legacy of LOGIN_BACKGROUND_LEGACY_KEYS) {
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: legacy }));
      } catch {
        /* ignore */
      }
    }

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: LOGIN_BACKGROUND_OBJECT_KEY,
        Body: buf,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await supabase
      .from('site_settings')
      .update({
        login_background_key: LOGIN_BACKGROUND_OBJECT_KEY,
        login_background_credit: creditParsed.data,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const version = Date.now().toString();
    return NextResponse.json({
      ok: true,
      cover_url: getPublicCdnImageUrl(LOGIN_BACKGROUND_OBJECT_KEY, version),
      object_key: LOGIN_BACKGROUND_OBJECT_KEY,
      cdn_hostname: almogCdnHostname(),
    });
  } catch (e) {
    console.error('[login-background POST]', e);
    return NextResponse.json({ error: 'העלאה נכשלה' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const bucket = r2ImageBucketName();
  if (!bucket) {
    return NextResponse.json({ error: 'חסר אחסון' }, { status: 500 });
  }

  const { supabase } = auth;
  try {
    const { data: settings, error: readError } = await supabase
      .from('site_settings')
      .select('login_background_key, login_background_credit')
      .eq('id', 1)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const place = slots(bucket, settings as Settings);
    await keepAsPrevious(place);
    await removePicture({ bucket, key: place.currentKey });
  } catch (e) {
    console.error('[login-background DELETE]', e);
    return NextResponse.json({ error: 'לא הצלחנו לשמור את התמונה הנוכחית, אז לא שינינו כלום.' }, { status: 502 });
  }

  const s3 = getR2Client();
  const keys = [LOGIN_BACKGROUND_OBJECT_KEY, ...LOGIN_BACKGROUND_LEGACY_KEYS];
  for (const key of keys) {
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch {
      /* ignore */
    }
  }

  const { error } = await supabase
    .from('site_settings')
    .update({
      login_background_key: null,
      login_background_credit: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
