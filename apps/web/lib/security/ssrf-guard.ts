import 'server-only';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * SSRF guard for server-side fetching of user-supplied URLs (admin research scan).
 * https only, no embedded credentials, no localhost/internal names, and every
 * resolved address must be a public IP. Redirects are followed manually by the
 * caller, re-validating each hop, so a public URL cannot bounce into the LAN
 * or a cloud metadata endpoint. (DNS-rebinding TOCTOU between lookup and
 * connect remains a residual risk; the fetch itself is short-lived and the
 * response is treated as untrusted text.)
 */

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local incl. cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 88) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51) ||
    (a === 203 && b === 0) ||
    a >= 224 // multicast + reserved
  );
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().split('%')[0] ?? '';
  if (lower === '::' || lower === '::1') return true;
  // IPv4-mapped / compatible forms: judge by the embedded IPv4.
  const mapped = lower.match(/^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPrivateIpv4(mapped[1]);
  const first = lower.split(':')[0] ?? '';
  const head = Number.parseInt(first || '0', 16);
  if ((head & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((head & 0xfe00) === 0xfc00) return true; // unique-local fc00::/7
  if ((head & 0xff00) === 0xff00) return true; // multicast
  if (lower.startsWith('2001:db8:') || lower === '2001:db8::') return true; // documentation
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return isPrivateIpv4(ip);
  if (kind === 6) return isPrivateIpv6(ip);
  return true; // unparseable: fail closed
}

const BLOCKED_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.home', '.lan', '.corp'];

export async function validatePublicHttpsUrl(raw: string): Promise<URL | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) return null;
  if (isIP(host)) return isPrivateIp(host) ? null : url;
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    return null;
  }
  if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) return null;
  return url;
}

export type GuardedFetchResult =
  | { ok: true; response: Response; finalUrl: string }
  | { ok: false; reason: 'blocked' | 'unreachable' };

/** Fetch a user-supplied URL with SSRF validation on the first URL and every redirect hop. */
export async function fetchPublicHttps(
  rawUrl: string,
  init: { headers?: Record<string, string>; timeoutMs: number; maxRedirects?: number }
): Promise<GuardedFetchResult> {
  let current = rawUrl;
  const maxRedirects = init.maxRedirects ?? 5;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await validatePublicHttpsUrl(current);
    if (!url) return { ok: false, reason: 'blocked' };
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(init.timeoutMs),
        headers: init.headers,
      });
    } catch {
      return { ok: false, reason: 'unreachable' };
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => undefined);
      if (!location || hop === maxRedirects) return { ok: false, reason: 'unreachable' };
      try {
        current = new URL(location, url).toString();
      } catch {
        return { ok: false, reason: 'blocked' };
      }
      continue;
    }
    return { ok: true, response: res, finalUrl: url.toString() };
  }
  return { ok: false, reason: 'unreachable' };
}

/** Read a response body with a hard byte cap (streaming; never buffers unbounded input). */
export async function readBodyCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      chunks.push(value.subarray(0, value.byteLength - (total - maxBytes)));
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return buf.toString('utf8');
}
