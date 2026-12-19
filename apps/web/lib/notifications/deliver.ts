import { markTouchUnitUsed } from './touch-budget-scope';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 📬 Unified notification delivery — the ONE write path into `notifications` (the single log).
 *
 * All senders (habit checkpoints, check-ins, passive presence, reminders, companion nudges,
 * guardian, master cron celebrations/churn, life-context, orchestrator, task celebration,
 * challenge, admin transcript) call this instead of inserting directly.
 *
 *  - DB-level dedupe: unique violations (23505: uq_notifications_user_dedupe_key on the app-computed
 *    HMAC dedupe_key, idx_notifications_meta_unique_bidx for checkpoint slots) are flagged `deduped: true`.
 *  - Device push stays on the single push path: `afterAlmogInAppNotification` (honors
 *    notification_prefs.push and avoid_push).
 *  - Send decisions (recipient / prefs / inactivity fade / touch fatigue) happen BEFORE content
 *    generation via `gateAlmogUserFacingTouch` → `evaluateNotifyGate`.
 */
/** Mirrors public.dedupe_normalize (DB) — punctuation/emoji/space/case-insensitive. */
export function normalizeForDedupe(t: string | null | undefined): string {
  return (t ?? '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export type NotificationRow = Record<string, unknown> & {
  user_id: string;
  type: string;
  title: string;
  body: string;
};

export type DeliverResult<T = Record<string, unknown>> = {
  data: T | null;
  error: { message: string; code?: string } | null;
  deduped: boolean;
};

/** Prefix of app-computed keys: only these are covered by uq_notifications_user_dedupe_key (000266). */
export const DEDUPE_KEY_PREFIX = 'dk1:';

export function israelDayKey(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * The plaintext that is HMAC'd into notifications.dedupe_key. Never stored: only the keyed hash is.
 *  - explicit idempotency key (deterministic per source + slot/day/run, chosen by the caller): `k|source|key`
 *    — no day scope, the caller's key already says what "the same notification" means;
 *  - otherwise content-based, scoped to the Israel day: `c|type|source|day|norm(title)|norm(body)`
 *    (what the old trigger hashed, which stopped working once title/body/metadata became enc:v2).
 */
export function notificationDedupeMaterial(input: {
  type: string;
  source?: string | null;
  idempotencyKey?: string | null;
  title?: string | null;
  body?: string | null;
  now?: Date;
}): string {
  const source = (input.source ?? '').trim();
  const key = input.idempotencyKey?.trim();
  if (key) return `k|${source}|${key}`;
  return `c|${input.type}|${source}|${israelDayKey(input.now ?? new Date())}|${normalizeForDedupe(input.title)}|${normalizeForDedupe(input.body)}`;
}

/**
 * notifications.dedupe_key = 'dk1:' + HMAC(per-user key, material). Computed app-side because the columns the
 * DB trigger used to hash are ciphertext with a random IV. Keyed + per-user: no content, ids or cross-user
 * linkage in clear. Returns null when the index key is unavailable (no PII_ENCRYPTION_KEY: local scripts/tests).
 */
export async function computeNotificationDedupeKey(userId: string, material: string): Promise<string | null> {
  try {
    const { blindIndexForUser } = await import('@/lib/security/field-crypto');
    return DEDUPE_KEY_PREFIX + blindIndexForUser('notifications', 'dedupe_key', userId, material);
  } catch (e) {
    console.warn('[notifications/deliver] dedupe key unavailable', e instanceof Error ? e.message : String(e));
    return null;
  }
}

export function isUniqueViolation(err: { code?: string } | null | undefined): boolean {
  return err?.code === '23505';
}

export async function insertNotification<T = Record<string, unknown>>(
  admin: SupabaseClient,
  row: NotificationRow,
  opts: { select?: string; single?: 'single' | 'maybeSingle'; idempotencyKey?: string } = {}
): Promise<DeliverResult<T>> {
  // dedupe_key is computed here (HMAC, plaintext column) and enforced by a unique index on
  // (user_id, dedupe_key) (000266) → 23505 → deduped. Pass a deterministic idempotencyKey
  // (source-specific: slot/date/run id) so retries and overlapping ticks collapse to one row.
  const meta = (row.metadata as Record<string, unknown> | null | undefined) ?? {};
  if (opts.idempotencyKey) {
    row = { ...row, metadata: { ...meta, idempotency_key: opts.idempotencyKey } };
  }
  if (row.dedupe_key == null && typeof row.user_id === 'string' && row.user_id) {
    const dedupeKey = await computeNotificationDedupeKey(
      row.user_id,
      notificationDedupeMaterial({
        type: row.type,
        source: typeof meta.source === 'string' ? meta.source : null,
        idempotencyKey: opts.idempotencyKey ?? null,
        title: row.title,
        body: row.body,
      })
    );
    if (dedupeKey) row = { ...row, dedupe_key: dedupeKey };
  }
  const base = admin.from('notifications').insert(row);
  let res: { data: unknown; error: { message: string; code?: string } | null };
  if (opts.select) {
    const q = base.select(opts.select);
    res = (await (opts.single === 'maybeSingle' ? q.maybeSingle() : q.single())) as typeof res;
  } else {
    res = (await base) as unknown as typeof res;
  }
  if (!res.error && typeof row.user_id === 'string') markTouchUnitUsed(row.user_id);
  // error is passed through unchanged (callers' existing handling stays identical);
  // `deduped` lets callers treat a unique violation as "already sent" (check it BEFORE error).
  return {
    data: (res.data ?? null) as T | null,
    error: res.error ?? null,
    deduped: isUniqueViolation(res.error),
  };
}
