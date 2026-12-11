/**
 * שליחת Web Push — רק כש-VAPID מוגדר (Node runtime).
 */

import 'server-only';

import type { PushSubscription } from 'web-push';
import type { WebPushSubscriptionJson } from './types';
import { outboundAllowed } from '@/lib/env/deploy-env';

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() &&
      process.env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim() &&
      process.env.WEB_PUSH_VAPID_SUBJECT?.trim()
  );
}

export async function sendWebPushToSubscription(
  subscription: WebPushSubscriptionJson,
  payload: { title: string; body: string; url?: string; tag?: string; notificationId?: string },
  opts: { recipientUserId?: string } = {}
): Promise<{ ok: boolean; error?: string; statusCode?: number }> {
  /** preview / staging: no push to real devices. No statusCode → never treated as a dead subscription. */
  if (opts.recipientUserId !== undefined && !outboundAllowed(opts.recipientUserId)) {
    return { ok: false, error: 'outbound_blocked_in_preview' };
  }
  if (!isWebPushConfigured()) {
    return { ok: false, error: 'not_configured' };
  }
  /** re-checked at send time: ai_context can also be written outside the subscribe route */
  const { isAllowedPushEndpoint } = await import('./endpoint-allowlist');
  if (!isAllowedPushEndpoint(subscription.endpoint)) {
    return { ok: false, error: 'endpoint_not_allowed', statusCode: 410 };
  }

  try {
    const webpush = await import(/* webpackIgnore: true */ 'web-push');
    webpush.setVapidDetails(
      process.env.WEB_PUSH_VAPID_SUBJECT!,
      process.env.WEB_PUSH_VAPID_PUBLIC_KEY!,
      process.env.WEB_PUSH_VAPID_PRIVATE_KEY!
    );

    await webpush.sendNotification(
      subscription as PushSubscription,
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url ?? '/home',
        tag: payload.tag ?? 'almog',
        /** the in-app toast / reply modal key on the notifications row id (uuid) */
        ...(payload.notificationId ? { id: payload.notificationId, notification_id: payload.notificationId } : {}),
      }),
      { TTL: 60 * 60 * 4 }
    );
    await logPush(subscription, payload.tag, true);
    return { ok: true };
  } catch (e) {
    await logPush(subscription, payload.tag, false, e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      statusCode: typeof (e as { statusCode?: unknown })?.statusCode === 'number' ? (e as { statusCode: number }).statusCode : undefined,
    };
  }
}

/** endpoint is a capability URL → only its hash/mask is logged. */
async function logPush(sub: WebPushSubscriptionJson, tag: string | undefined, ok: boolean, error?: unknown) {
  const { logDelivery } = await import('@/lib/logging/delivery');
  const ep = (sub as { endpoint?: string }).endpoint ?? null;
  await logDelivery({ channel: 'push', purpose: tag ?? 'almog', recipient: ep, ok, error });
}
