/**
 * Web Push endpoints are capability URLs the *browser* hands us; the server POSTs to them.
 * Only real push services are allowed (https, known hosts) so a crafted subscription cannot
 * turn the notification sender into an SSRF probe (internal IPs, cloud metadata, etc.).
 */
const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com', // Chrome, Edge (Chromium), Opera, Samsung Internet, Android
  'push.services.mozilla.com', // Firefox
  'notify.windows.com', // legacy Edge / Windows WNS
  'push.apple.com', // Safari / iOS PWA (web.push.apple.com)
] as const;

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}
