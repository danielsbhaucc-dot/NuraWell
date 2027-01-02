/**
 * Web Push subscriptions: one row per device endpoint in public.push_subscriptions (migration 000268).
 *
 * Before: a single profiles.ai_context.web_push per user (the last device to subscribe won), and the 404/410
 * cleanup rewrote the whole ai_context (lost-update race with every other ai_context writer). Now:
 *  - subscribe upserts the device row (endpoint_hash unique; a device that changes account moves with it);
 *  - send reads all live rows (revoked_at is null) + the legacy ai_context.web_push as a fallback;
 *  - a dead endpoint (404/410) is soft-revoked on its own row — ai_context is never rewritten here;
 *  - the legacy value is imported once with ON CONFLICT DO NOTHING, so a revoked endpoint stays revoked.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WebPushSubscriptionJson } from './types';

/** sha256 of the capability URL: a stable unique key that does not store the URL in clear in the index. */
export function pushEndpointHash(endpoint: string): string {
  return createHash('sha256').update(endpoint.trim()).digest('hex');
}

export function isCompleteSubscription(v: unknown): v is WebPushSubscriptionJson {
  const s = v as Partial<WebPushSubscriptionJson> | null | undefined;
  return Boolean(
    s && typeof s.endpoint === 'string' && s.endpoint && typeof s.keys?.p256dh === 'string' && s.keys.p256dh && typeof s.keys?.auth === 'string' && s.keys.auth
  );
}

export type DeviceSubscription = {
  /** null = legacy ai_context.web_push that could not be imported */
  id: string | null;
  endpointHash: string;
  subscription: WebPushSubscriptionJson;
};

/** Table rows + legacy fallback, one entry per endpoint (table row wins). */
export function mergeDeviceSubscriptions(
  rows: Array<{ id: string; endpoint_hash: string; subscription: unknown }>,
  legacy: unknown
): DeviceSubscription[] {
  const out: DeviceSubscription[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!isCompleteSubscription(r.subscription) || seen.has(r.endpoint_hash)) continue;
    seen.add(r.endpoint_hash);
    out.push({ id: r.id, endpointHash: r.endpoint_hash, subscription: r.subscription });
  }
  if (isCompleteSubscription(legacy)) {
    const h = pushEndpointHash(legacy.endpoint);
    if (!seen.has(h)) out.push({ id: null, endpointHash: h, subscription: legacy });
  }
  return out;
}

function toStored(sub: WebPushSubscriptionJson) {
  return {
    endpoint: sub.endpoint,
    expirationTime: sub.expirationTime ?? null,
    keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  };
}

/** Explicit (re)subscribe from the device: live again, owned by this user. */
export async function upsertPushSubscription(
  admin: SupabaseClient,
  userId: string,
  sub: WebPushSubscriptionJson
): Promise<{ error: string | null }> {
  const now = new Date().toISOString();
  const { error } = await admin.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint_hash: pushEndpointHash(sub.endpoint),
      subscription: toStored(sub),
      revoked_at: null,
      failure_count: 0,
      updated_at: now,
    },
    { onConflict: 'endpoint_hash' }
  );
  return { error: error?.message ?? null };
}

/** Unsubscribe: one endpoint, or every device of the user when no endpoint is given. */
export async function revokePushSubscriptions(
  admin: SupabaseClient,
  userId: string,
  endpoint?: string | null
): Promise<void> {
  let q = admin
    .from('push_subscriptions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('revoked_at', null);
  if (endpoint) q = q.eq('endpoint_hash', pushEndpointHash(endpoint));
  await q;
}

/** Live device subscriptions of a user (+ legacy fallback, imported once). Errors → table part empty. */
export async function loadDeviceSubscriptions(
  admin: SupabaseClient,
  userId: string,
  legacy: unknown
): Promise<DeviceSubscription[]> {
  const { data, error } = await admin
    .from('push_subscriptions')
    .select('id, endpoint_hash, subscription')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .order('updated_at', { ascending: false })
    .limit(10);
  if (error) console.warn('[push/subscriptions] load failed', error.message);
  const rows = (error ? [] : (data ?? [])) as Array<{ id: string; endpoint_hash: string; subscription: unknown }>;
  const merged = mergeDeviceSubscriptions(rows, legacy);
  const legacyOnly = merged.find((d) => d.id === null);
  if (legacyOnly && !error) {
    // import once; ON CONFLICT DO NOTHING keeps an endpoint that was already revoked (404/410) revoked
    const { data: ins } = await admin
      .from('push_subscriptions')
      .upsert(
        { user_id: userId, endpoint_hash: legacyOnly.endpointHash, subscription: toStored(legacyOnly.subscription) },
        { onConflict: 'endpoint_hash', ignoreDuplicates: true }
      )
      .select('id');
    const id = Array.isArray(ins) && ins[0] && typeof (ins[0] as { id?: unknown }).id === 'string' ? (ins[0] as { id: string }).id : null;
    if (id) legacyOnly.id = id;
    else {
      // already known (live for another owner or revoked) → do not send to it from the legacy copy
      return merged.filter((d) => d !== legacyOnly);
    }
  }
  return merged;
}

/** A dead endpoint (404/410 from the push service) is revoked on its own row: no ai_context rewrite. */
export async function revokeDeadSubscription(admin: SupabaseClient, sub: DeviceSubscription): Promise<void> {
  await admin
    .from('push_subscriptions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('endpoint_hash', sub.endpointHash);
}

export async function markSubscriptionResult(admin: SupabaseClient, sub: DeviceSubscription, ok: boolean): Promise<void> {
  if (!sub.id) return;
  if (ok) {
    await admin.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq('id', sub.id);
  }
}
