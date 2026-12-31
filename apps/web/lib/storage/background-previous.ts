import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getR2Client } from '@/lib/storage/r2-almog';
import { stationCoverCreditSchema, type StationCoverCredit } from '@/lib/media/stock-image-attribution';

const WEBP_CACHE = 'public, max-age=31536000, immutable';

type Slot = { bucket: string; key: string };
type StoredPicture = { body: Uint8Array; contentType: string; credit: StationCoverCredit | null };

const isMissing = (e: unknown) => {
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return err?.name === 'NoSuchKey' || err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404;
};

/** The credit travels with the picture, as object metadata (which must be plain ASCII). */
const packCredit = (credit: StationCoverCredit | null) => (credit ? { credit: encodeURIComponent(JSON.stringify(credit)) } : undefined);

function unpackCredit(value: string | undefined): StationCoverCredit | null {
  if (!value) return null;
  try {
    const parsed = stationCoverCreditSchema.safeParse(JSON.parse(decodeURIComponent(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Null only when the picture does not exist. Any other storage error is thrown, so it is never read as "nothing to keep". */
export async function headPicture({ bucket, key }: Slot): Promise<{ etag: string; version: string; size: number } | null> {
  try {
    const head = await getR2Client().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { etag: head.ETag ?? '', version: String(head.LastModified?.getTime() ?? 1), size: head.ContentLength ?? 0 };
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}

async function readPicture({ bucket, key }: Slot): Promise<StoredPicture | null> {
  try {
    const got = await getR2Client().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const body = await got.Body?.transformToByteArray();
    if (!body?.length) throw new Error('EMPTY_PICTURE');
    return { body, contentType: got.ContentType ?? 'image/webp', credit: unpackCredit(got.Metadata?.credit) };
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}

export async function writePicture({ bucket, key }: Slot, picture: StoredPicture): Promise<void> {
  await getR2Client().send(
    new PutObjectCommand({
      Bucket: bucket, Key: key, Body: picture.body, ContentType: picture.contentType,
      CacheControl: WEBP_CACHE, Metadata: packCredit(picture.credit),
    }),
  );
}

type Slots = { bucket: string; currentKey: string; previousKey: string; credit: StationCoverCredit | null };

/** Call before replacing or removing the current picture. If it throws, nothing may be replaced. */
export async function keepAsPrevious({ bucket, currentKey, previousKey, credit }: Slots): Promise<void> {
  const current = await readPicture({ bucket, key: currentKey });
  if (current) await writePicture({ bucket, key: previousKey }, { ...current, credit });
}

/** Swaps the two, so going back can itself be undone. Null when there is no previous picture. */
export async function swapWithPrevious({ bucket, currentKey, previousKey, credit }: Slots): Promise<{ credit: StationCoverCredit | null } | null> {
  const [current, previous] = await Promise.all([readPicture({ bucket, key: currentKey }), readPicture({ bucket, key: previousKey })]);
  if (!previous) return null;
  await writePicture({ bucket, key: currentKey }, previous);
  if (current) {
    try {
      await writePicture({ bucket, key: previousKey }, { ...current, credit });
    } catch (e) {
      await writePicture({ bucket, key: currentKey }, { ...current, credit });
      throw e;
    }
  }
  return { credit: previous.credit };
}

export async function removePicture({ bucket, key }: Slot): Promise<void> {
  await getR2Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
