/**
 * Parent platform origin, validated. Client-safe (no server imports): the server reads PLATFORM_PARENT_ORIGIN, and the
 * browser bundle gets the same value as NEXT_PUBLIC_PLATFORM_PARENT_ORIGIN (next.config.js copies it at build time).
 */
export type Env = Record<string, string | undefined>;

/** Parent origin when PLATFORM_PARENT_ORIGIN is unset or invalid. */
export const DEFAULT_PARENT_ORIGIN = 'https://platform-core-preview.vercel.app';

const LOOPBACK_RE = /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/;
const HTTPS_HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const parseUrl = (value: string): URL | null => { try { return new URL(value); } catch { return null; } };

/** https, no port, credentials, path, query or fragment. */
const isBareHttps = (url: URL): boolean =>
  url.protocol === 'https:' && [url.port, url.username, url.password, url.search, url.hash].every((part) => part === '') && url.pathname === '/';

/** The origin of an https URL with a lowercase DNS host, written exactly as its origin (an optional trailing slash). */
const httpsOrigin = (value: string): string | null => {
  const url = parseUrl(value);
  if (!url || !isBareHttps(url) || !HTTPS_HOST_RE.test(url.hostname)) return null;
  return value.replace(/\/$/, '') === url.origin ? url.origin : null;
};

/**
 * A bare origin, or null. https with a DNS host and no port, path, query, fragment or credentials.
 * Plain http is accepted only for a loopback host with a port, and never when NODE_ENV is production.
 */
const loopbackOrigin = (value: string, env: Env): string | null => (env.NODE_ENV === 'production' ? null : value);

export const strictOrigin = (raw: string | undefined, env: Env = process.env): string | null => {
  const value = (raw ?? '').trim();
  if (!/^.{1,200}$/.test(value)) return null;
  return LOOPBACK_RE.test(value) ? loopbackOrigin(value, env) : httpsOrigin(value);
};

/** Parent origin from PLATFORM_PARENT_ORIGIN, else the default. */
export const parentOrigin = (env: Env = process.env): string => strictOrigin(env.PLATFORM_PARENT_ORIGIN, env) ?? DEFAULT_PARENT_ORIGIN;

/** Parent origin for client components: the build-time copy of PLATFORM_PARENT_ORIGIN, checked the same way. */
export const publicParentOrigin = (): string =>
  parentOrigin({ PLATFORM_PARENT_ORIGIN: process.env.NEXT_PUBLIC_PLATFORM_PARENT_ORIGIN, NODE_ENV: process.env.NODE_ENV });
