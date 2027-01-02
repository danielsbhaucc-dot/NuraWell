import type { SupabaseClient } from '@supabase/supabase-js';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getR2Client, r2ImageBucketName } from '@/lib/module-api/site-content/lib-storage-r2-almog';
import { getUserAvatarCdnUrl, userAvatarLegacyKeys, userAvatarObjectKey } from '@/lib/module-api/site-content/lib-storage-user-avatar';
import { isWebpBuffer, MAX_UPLOAD_BYTES } from '@/lib/validation/webp';
import type { TesterRow } from './service';

/**
 * An agent's picture is the profile avatar of its own customer account (same R2 key, same profiles.avatar_url), so
 * it shows in Ops, on /tester and everywhere the site shows the user's avatar. Upload is WebP only, encoded in the
 * browser, like the profile upload.
 */
export type AvatarResult = { ok: true; avatar_url: string | null } | { ok: false; status: number; error: string };

export async function setTesterAvatar(admin: SupabaseClient, t: TesterRow, buf: Buffer): Promise<AvatarResult> {
  const bucket = r2ImageBucketName();
  if (!bucket) return { ok: false, status: 503, error: 'אחסון תמונות לא מוגדר' };
  if (buf.length === 0) return { ok: false, status: 400, error: 'קובץ ריק' };
  if (buf.length > MAX_UPLOAD_BYTES) return { ok: false, status: 400, error: 'הקובץ גדול מדי' };
  if (!isWebpBuffer(buf)) return { ok: false, status: 400, error: 'פורמט לא נתמך' };
  const s3 = getR2Client();
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: userAvatarObjectKey(t.user_id),
      Body: buf,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );
  const avatar_url = getUserAvatarCdnUrl(t.user_id, Date.now().toString());
  await admin.from('profiles').update({ avatar_url, updated_at: new Date().toISOString() }).eq('id', t.user_id);
  return { ok: true, avatar_url };
}

export async function clearTesterAvatar(admin: SupabaseClient, t: TesterRow): Promise<AvatarResult> {
  const bucket = r2ImageBucketName();
  if (bucket) {
    const s3 = getR2Client();
    for (const key of [userAvatarObjectKey(t.user_id), ...userAvatarLegacyKeys(t.user_id)]) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    }
  }
  await admin.from('profiles').update({ avatar_url: null, updated_at: new Date().toISOString() }).eq('id', t.user_id);
  return { ok: true, avatar_url: null };
}

/** profiles.avatar_url for a set of accounts (one query). */
export async function avatarsFor(admin: SupabaseClient, userIds: string[]): Promise<Map<string, string | null>> {
  if (userIds.length === 0) return new Map();
  const { data } = await admin.from('profiles').select('id, avatar_url').in('id', userIds);
  return new Map(((data ?? []) as Array<{ id: string; avatar_url: string | null }>).map((r) => [r.id, r.avatar_url]));
}
