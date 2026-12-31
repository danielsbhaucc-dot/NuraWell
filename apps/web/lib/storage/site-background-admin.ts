import { NextResponse } from 'next/server';
import type { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { getPublicCdnImageUrl } from '@/lib/cdn/public-images';
import { stationCoverCreditSchema, type StationCoverCredit } from '@/lib/media/stock-image-attribution';
import { copyImageSourceToKey } from '@/lib/storage/apply-source-image';
import { headPicture, keepAsPrevious, removePicture, swapWithPrevious, writePicture } from '@/lib/storage/background-previous';
import { r2ImageBucketName } from '@/lib/storage/r2-almog';
import { applyFromLibrarySchema, restorePreviousSchema } from '@/lib/validation/admin-image-upload';
import { isWebpBuffer, MAX_UPLOAD_BYTES } from '@/lib/validation/webp';

/** Same limit as copyImageSourceToKey. */
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

export type BackgroundName = 'login' | 'register' | 'chat';
type Admin = Extract<Awaited<ReturnType<typeof requireOpsApiAdmin>>, { ok: true }>;
type Place = { bucket: string; currentKey: string; previousKey: string; credit: StationCoverCredit | null };

const objectKey = (name: BackgroundName) => `site/${name}-background.webp`;
/** The picture that was there before the last change, kept so it can come back. */
const previousKey = (name: BackgroundName) => `site/${name}-background-previous.webp`;
/** Leftovers of older uploads. */
const legacyKeys = (name: BackgroundName) => ['', '.png', '.jpg'].map((ending) => `site/${name}-background${ending}`);

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

async function limited({ user }: Admin): Promise<Response | null> {
  const rl = await consumeMultiRateLimits(user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  return rl.ok ? null : rateLimitResponse(rl);
}

async function readPlace({ supabase }: Admin, name: BackgroundName, bucket: string): Promise<Place> {
  const { data, error } = await supabase
    .from('site_settings')
    .select(`${name}_background_key, ${name}_background_credit`)
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as Record<string, unknown>;
  const key = row[`${name}_background_key`];
  const credit = stationCoverCreditSchema.safeParse(row[`${name}_background_credit`]);
  return {
    bucket,
    currentKey: typeof key === 'string' && key ? key : objectKey(name),
    previousKey: previousKey(name),
    credit: credit.success ? credit.data : null,
  };
}

async function save({ supabase }: Admin, name: BackgroundName, key: string | null, credit: StationCoverCredit | null): Promise<void> {
  const patch: Record<string, unknown> = {
    [`${name}_background_key`]: key,
    [`${name}_background_credit`]: credit,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from('site_settings').update(patch as never).eq('id', 1);
  if (error) throw new Error(error.message);
}

async function removeLeftovers(name: BackgroundName, bucket: string): Promise<void> {
  await Promise.allSettled(legacyKeys(name).map((key) => removePicture({ bucket, key })));
}

/** What is shown now, and what there is to go back to. */
export async function readBackground(admin: Admin, name: BackgroundName): Promise<Response> {
  const blocked = await limited(admin);
  if (blocked) return blocked;
  const bucket = r2ImageBucketName();
  if (!bucket) return fail('חסרה הגדרת אחסון תמונות.', 500);
  try {
    const place = await readPlace(admin, name, bucket);
    const [current, previous] = await Promise.all([
      headPicture({ bucket, key: place.currentKey }),
      headPicture({ bucket, key: place.previousKey }),
    ]);
    // the same picture in both places is not something to go back to
    const kept = previous && previous.etag !== current?.etag ? previous : null;
    return NextResponse.json({
      cover_url: current ? getPublicCdnImageUrl(place.currentKey, current.version) : null,
      previous_url: kept ? getPublicCdnImageUrl(place.previousKey, kept.version) : null,
      credit: place.credit,
    });
  } catch (e) {
    console.error(`[${name}-background GET]`, e);
    return fail('לא הצלחנו לבדוק מה הרקע עכשיו.', 502);
  }
}

async function applyFromLibrary(admin: Admin, name: BackgroundName, place: Place, body: unknown): Promise<Response> {
  const lib = applyFromLibrarySchema.safeParse(body);
  if (!lib.success) return fail('פרטי התמונה לא תקינים', 400);
  const sourceKey = lib.data.source_object_key.replace(/^\/+/, '');
  const [source, current] = await Promise.all([
    headPicture({ bucket: place.bucket, key: sourceKey }),
    headPicture({ bucket: place.bucket, key: place.currentKey }),
  ]);
  if (!source) return fail('קובץ התמונה לא נמצא באחסון. אפשר לבחור אחרת.', 404);
  if (source.size > MAX_SOURCE_BYTES) return fail('התמונה גדולה מדי. עד 2MB.', 400);
  // choosing the picture that is already there must not push out the one kept before it
  if (current?.etag !== source.etag) await keepAsPrevious(place);
  await copyImageSourceToKey({ sourceObjectKey: sourceKey, destObjectKey: objectKey(name) });
  await save(admin, name, objectKey(name), lib.data.credit ?? null);
  return NextResponse.json({ ok: true });
}

function parseCredit(raw: FormDataEntryValue | null) {
  try {
    return stationCoverCreditSchema.safeParse(typeof raw === 'string' ? JSON.parse(raw) : null);
  } catch {
    return stationCoverCreditSchema.safeParse(null);
  }
}

async function applyUpload(admin: Admin, name: BackgroundName, place: Place, form: FormData): Promise<Response> {
  const file = form.get('file');
  if (!(file instanceof File)) return fail('לא נבחר קובץ', 400);
  const credit = parseCredit(form.get('credit'));
  if (!credit.success) return fail('קרדיט לא תקין', 400);
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) return fail('קובץ גדול מדי', 400);
  const buf = Buffer.from(await file.arrayBuffer());
  if (!isWebpBuffer(buf)) return fail('נדרש WebP', 400);

  await keepAsPrevious(place);
  await writePicture({ bucket: place.bucket, key: objectKey(name) }, { body: buf, contentType: 'image/webp', credit: credit.data });
  await save(admin, name, objectKey(name), credit.data);
  await removeLeftovers(name, place.bucket);
  return NextResponse.json({ ok: true });
}

async function goBack(admin: Admin, name: BackgroundName, place: Place): Promise<Response> {
  const back = await swapWithPrevious(place);
  if (!back) return fail('אין תמונה קודמת לחזור אליה.', 404);
  await save(admin, name, place.currentKey, back.credit);
  return NextResponse.json({ ok: true });
}

/** A picture from the library, an uploaded file, or `{ action: 'restore_previous' }`. */
export async function changeBackground(request: Request, admin: Admin, name: BackgroundName): Promise<Response> {
  const blocked = await limited(admin);
  if (blocked) return blocked;
  const bucket = r2ImageBucketName();
  if (!bucket) return fail('חסרה הגדרת אחסון תמונות.', 500);
  try {
    const place = await readPlace(admin, name, bucket);
    if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
      return await applyUpload(admin, name, place, await request.formData());
    }
    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;
    if (restorePreviousSchema.safeParse(raw.value).success) return await goBack(admin, name, place);
    return await applyFromLibrary(admin, name, place, raw.value);
  } catch (e) {
    console.error(`[${name}-background POST]`, e);
    return fail('השינוי לא נשמר. אפשר לנסות שוב.', 500);
  }
}

/** Back to what the page shows without a picture. The picture itself is kept as the previous one. */
export async function removeBackground(admin: Admin, name: BackgroundName): Promise<Response> {
  const blocked = await limited(admin);
  if (blocked) return blocked;
  const bucket = r2ImageBucketName();
  if (!bucket) return fail('חסרה הגדרת אחסון תמונות.', 500);
  try {
    const place = await readPlace(admin, name, bucket);
    await keepAsPrevious(place);
    await removePicture({ bucket, key: place.currentKey });
    await removeLeftovers(name, bucket);
    await save(admin, name, null, null);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(`[${name}-background DELETE]`, e);
    return fail('התמונה לא הוסרה. אפשר לנסות שוב.', 502);
  }
}
