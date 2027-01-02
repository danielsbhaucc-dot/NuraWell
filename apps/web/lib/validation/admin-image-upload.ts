import { z } from 'zod';
import { stationCoverCreditSchema } from '@/lib/validation/admin-journey-station';

/** Bring back the picture that was there before the last change. */
export const restorePreviousSchema = z.object({ action: z.literal('restore_previous') }).strict();

/** Shared Zod schema for "apply image from media library" admin requests. */
export const applyFromLibrarySchema = z
  .object({
    source_object_key: z.string().min(1).max(1000),
    credit: stationCoverCreditSchema.optional(),
  })
  .strict();
