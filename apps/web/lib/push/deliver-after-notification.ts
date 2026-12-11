import { sealProfilePatch } from '@/lib/crypto/pii-seal';
import { decProfileResult } from '@/lib/crypto/pii-fields';
/**
 * אחרי insert ל-notifications — ניסיון push למכשיר (לא חוסם).
 */

import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import { isAvoidPushActive } from '@/lib/module-api/agent/lib-ai-avoid-push';
import type { WebPushStored } from './types';
import { truncateAtWordBoundary } from '@/lib/text/truncate-graphemes';
import { parseNotificationPrefs } from '@/lib/notifications/inactivity-fade';

export async function deliverWebPushAfterAlmogNotification(
  userId: string,
  title: string,
  body: string,
  opts?: { url?: string; tag?: string },
): Promise<void> {
  const { sendWebPushToSubscription, isWebPushConfigured } = await import('./send-web-push');
  if (!isWebPushConfigured()) return;

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: profile } = await admin
    .from('profiles')
    .select('ai_context, notification_prefs')
    .eq('id', userId)
    .maybeSingle().then(decProfileResult(userId));

  /** notification_prefs.push=false → no device push (in-app bell still shows it). */
  if (!parseNotificationPrefs((profile as { notification_prefs?: unknown } | null)?.notification_prefs).push) return;

  const ctx = (profile?.ai_context ?? {}) as Record<string, unknown>;
  /** avoid_push חוסם רק Web Push למכשיר — לא התראות in-app בפעמון. */
  if (isAvoidPushActive(ctx)) return;

  const sub = ctx.web_push as WebPushStored | undefined;
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return;

  const result = await sendWebPushToSubscription(sub, {
    title: truncateAtWordBoundary(title, 48),
    body: truncateAtWordBoundary(body, 180),
    url: opts?.url ?? '/home',
    tag: opts?.tag ?? `almog-${userId.slice(0, 8)}`,
  });

  /** 404/410 = subscription expired or revoked by the browser → forget it. */
  if (!result.ok && (result.statusCode === 404 || result.statusCode === 410)) {
    const next = { ...ctx };
    delete next.web_push;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await admin.from('profiles').update(await sealProfilePatch({ ai_context: next }, userId)).eq('id', userId);
  }
}
