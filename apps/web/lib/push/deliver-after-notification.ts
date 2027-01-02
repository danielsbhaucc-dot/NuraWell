import { decProfileResult } from '@/lib/crypto/pii-fields';
/**
 * אחרי insert ל-notifications — ניסיון push למכשיר (לא חוסם).
 */

import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import { isAvoidPushActive } from '@/lib/module-api/agent/lib-ai-avoid-push';
import type { WebPushStored } from './types';
import { outboundAllowed } from '@/lib/env/deploy-env';
import { loadDeviceSubscriptions, markSubscriptionResult, revokeDeadSubscription } from './subscriptions';
import { truncateAtWordBoundary } from '@/lib/text/truncate-graphemes';
import { parseNotificationPrefs } from '@/lib/notifications/inactivity-fade';

export type PushDeliverySummary = {
  ok: boolean;
  sent: number;
  /** non-error skips: not_configured | prefs_off | avoid_push | no_subscription | outbound_blocked_in_preview */
  error?: string;
  revoked?: number;
};

/** Deep link for a push: the notification id lets the app open that exact message (`?n=<uuid>`). */
export function pushDeepLink(baseUrl: string | undefined, notificationId: string | undefined): string {
  const base = baseUrl && baseUrl.startsWith('/') ? baseUrl : '/home';
  if (!notificationId) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}n=${encodeURIComponent(notificationId)}`;
}

export async function deliverWebPushAfterAlmogNotification(
  userId: string,
  title: string,
  body: string,
  opts?: { url?: string; tag?: string; notificationId?: string },
): Promise<PushDeliverySummary> {
  /** Vercel preview / staging never reach real devices (lib/env/deploy-env.ts). Not a dead subscription:
   *  returned before any send, so the 404/410 cleanup below can never run for it. */
  if (!outboundAllowed(userId)) return { ok: false, sent: 0, error: 'outbound_blocked_in_preview' };

  const { sendWebPushToSubscription, isWebPushConfigured } = await import('./send-web-push');
  if (!isWebPushConfigured()) return { ok: false, sent: 0, error: 'not_configured' };

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: profile } = await admin
    .from('profiles')
    .select('ai_context, notification_prefs')
    .eq('id', userId)
    .maybeSingle().then(decProfileResult(userId));

  /** notification_prefs.push=false → no device push (in-app bell still shows it). */
  if (!parseNotificationPrefs((profile as { notification_prefs?: unknown } | null)?.notification_prefs).push) {
    return { ok: false, sent: 0, error: 'prefs_off' };
  }

  const ctx = (profile?.ai_context ?? {}) as Record<string, unknown>;
  /** avoid_push חוסם רק Web Push למכשיר — לא התראות in-app בפעמון. */
  if (isAvoidPushActive(ctx)) return { ok: false, sent: 0, error: 'avoid_push' };

  /** every device of the user (push_subscriptions, 000268) + legacy ai_context.web_push fallback */
  const devices = await loadDeviceSubscriptions(admin, userId, (ctx as { web_push?: WebPushStored }).web_push);
  if (devices.length === 0) return { ok: false, sent: 0, error: 'no_subscription' };

  const payload = {
    title: truncateAtWordBoundary(title, 48),
    body: truncateAtWordBoundary(body, 180),
    url: pushDeepLink(opts?.url, opts?.notificationId),
    tag: opts?.tag ?? (opts?.notificationId ? `almog-${opts.notificationId}` : `almog-${userId.slice(0, 8)}`),
    ...(opts?.notificationId ? { notificationId: opts.notificationId } : {}),
  };

  let sent = 0;
  let revoked = 0;
  for (const device of devices) {
    const result = await sendWebPushToSubscription(device.subscription, payload, { recipientUserId: userId });
    if (result.ok) {
      sent++;
      await markSubscriptionResult(admin, device, true).catch(() => undefined);
      continue;
    }
    /** 404/410 = subscription expired or revoked by the browser → revoke that device row only. */
    if (isDeadSubscriptionResult(result)) {
      await revokeDeadSubscription(admin, device).catch(() => undefined);
      revoked++;
    }
  }
  return { ok: sent > 0, sent, revoked };
}

/** Only a real push-service 404/410 marks a subscription dead; skips (preview block, config) never do. */
export function isDeadSubscriptionResult(result: { ok: boolean; error?: string; statusCode?: number }): boolean {
  if (result.ok || result.error === 'outbound_blocked_in_preview') return false;
  return result.statusCode === 404 || result.statusCode === 410;
}
