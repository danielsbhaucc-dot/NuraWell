/**
 * Revoke web push for THIS device only (browser). Used by the settings toggle and on sign-out.
 *
 * Before: the toggle sent DELETE without a body, which the route reads as "every device of the user",
 * and sign-out did not touch push at all, so on a shared phone the previous user's notifications kept
 * arriving on the lock screen. Must run while the session is still valid (the route needs auth).
 */
export async function revokeThisDevicePush(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  let sub: PushSubscription | null = null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    sub = (await reg?.pushManager.getSubscription()) ?? null;
  } catch {
    sub = null;
  }
  if (!sub) return;
  try {
    await fetch('/api/v1/push/subscribe', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
      keepalive: true,
    });
  } catch {
    /* the local unsubscribe below still stops delivery to this browser */
  }
  try {
    await sub.unsubscribe();
  } catch {
    /* ignore */
  }
}
