import { after } from 'next/server';

/**
 * Fan-out to delivery channels (web push today; WhatsApp-ready) after an in-app notification.
 * Runs via next/server `after()` so the serverless function stays alive until delivery finishes
 * (a bare `void promise` is cut off when the response returns). Outside a request scope
 * (scripts/tests) it falls back to a detached promise.
 */
export function afterAlmogInAppNotification(
  userId: string,
  title: string,
  body: string,
  opts: { notificationId?: string | null; url?: string } = {}
): void {
  const run = async () => {
    try {
      const { fanOut } = await import('./channels');
      await fanOut({ userId, title, body, notificationId: opts.notificationId ?? undefined, url: opts.url });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[after-almog-insert] fan-out:', e);
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}
