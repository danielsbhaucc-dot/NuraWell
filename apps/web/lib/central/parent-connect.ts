/**
 * Connect a parent-platform purchase to this NuraWell account (OAuth 2 authorization code + PKCE, client secret).
 * The parent identity returns an ES256 access token whose `lic` claim is the license id; we verify it locally against
 * the parent's public keys and store the id in app_metadata.pl_lic (server-written only). No parent token is kept.
 */
type Env = Record<string, string | undefined>;

/** Parent origin when PLATFORM_PARENT_ORIGIN is unset or invalid. */
export const DEFAULT_PARENT_ORIGIN = 'https://platform-core-preview.vercel.app';
/**
 * Product origins whose callback is registered with the parent identity client (exact match on the parent side,
 * platform-core migration 000091). The first entry is canonical: a start on any other host is sent there before a
 * transaction cookie is set. The app is served on nurawell.vercel.app today; nurawell.ai is the owned domain and is
 * ready for when the app moves there (then put it first, via PLATFORM_ID_APP_ORIGINS or here).
 */
export const DEFAULT_APP_ORIGINS: readonly string[] = ['https://nurawell.vercel.app', 'https://nurawell.ai'];
export const CALLBACK_PATH = '/api/v1/central/callback';

const LOOPBACK_RE = /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/;
const HTTPS_HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * A bare origin, or null. https with a DNS host and no port, path, query, fragment or credentials.
 * Plain http is accepted only for a loopback host with a port, and never when NODE_ENV is production.
 */
export const strictOrigin = (raw: string | undefined, env: Env = process.env): string | null => {
  const value = raw?.trim() ?? '';
  if (!value || value.length > 200) return null;
  if (LOOPBACK_RE.test(value)) return env.NODE_ENV === 'production' ? null : value;
  try {
    const url = new URL(value);
    const bare = url.protocol === 'https:' && !url.port && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash;
    return bare && HTTPS_HOST_RE.test(url.hostname) && value.replace(/\/$/, '') === url.origin ? url.origin : null;
  } catch { return null; }
};

/** Parent origin from PLATFORM_PARENT_ORIGIN, else the default. */
export const parentOrigin = (env: Env = process.env): string => strictOrigin(env.PLATFORM_PARENT_ORIGIN, env) ?? DEFAULT_PARENT_ORIGIN;

/**
 * Allowlisted product origins from PLATFORM_ID_APP_ORIGINS (comma separated, canonical first), else the defaults.
 * One invalid entry makes the whole value fall back to the defaults, so a typo cannot silently drop the canonical host.
 */
export const appOrigins = (env: Env = process.env): string[] => {
  const raw = env.PLATFORM_ID_APP_ORIGINS?.trim();
  if (!raw) return [...DEFAULT_APP_ORIGINS];
  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
  const origins = parts.map((part) => strictOrigin(part, env));
  if (!origins.length || origins.length > 5 || origins.some((origin) => origin === null)) return [...DEFAULT_APP_ORIGINS];
  return [...new Set(origins as string[])];
};

/** Canonical product origin (first allowlisted origin). */
export const canonicalAppOrigin = (env: Env = process.env): string => appOrigins(env)[0] as string;

/** The callback URI registered for an allowlisted origin. */
export const redirectUriFor = (origin: string): string => `${origin}${CALLBACK_PATH}`;

/**
 * The allowlisted origin this request arrived on, or null. The request host is only compared, never copied:
 * the returned value is always an entry of the allowlist.
 */
export const appOriginForRequest = (requestUrl: string | URL, env: Env = process.env): string | null => {
  let origin: string;
  try { origin = new URL(requestUrl).origin; } catch { return null; }
  return appOrigins(env).find((allowed) => allowed === origin) ?? null;
};

/** Same path and query on the canonical origin (used when a flow starts on a host that is not allowlisted). */
export const onCanonicalOrigin = (requestUrl: string | URL, env: Env = process.env): string => {
  const url = new URL(requestUrl);
  return `${canonicalAppOrigin(env)}${url.pathname}${url.search}`;
};

export const PARENT = parentOrigin();
export const ISSUER = `${PARENT}/id`;
export const CLIENT_ID = 'nurawell';
/** Callback on the canonical origin. Flows use redirectUriFor(appOriginForRequest(...)) for the host they run on. */
export const REDIRECT_URI = redirectUriFor(canonicalAppOrigin());
export const TX_COOKIE = 'pl_connect';
/** R20 sign-in transaction (no NuraWell session yet): state.verifier.nonce. */
export const SIGNIN_COOKIE = 'pl_signin';

const b64u = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const fromB64u = (text: string) => new Uint8Array(Buffer.from(text, 'base64url'));
const decodeJson = <T>(part: string): T => JSON.parse(new TextDecoder().decode(fromB64u(part))) as T;

/** Random base64url token of `size` bytes. */
export const randomToken = (size = 32) => b64u(crypto.getRandomValues(new Uint8Array(size)));

/** PKCE S256 challenge for a verifier. */
export const pkceChallenge = async (verifier: string): Promise<string> =>
  b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

export type AuthorizeMode = 'passkey' | 'qr';

/**
 * Parent authorize URL. Password login sends no mode. Face ID sends mode=passkey and QR sends mode=qr.
 * Signup sends screen=signup. Unknown modes are not turned into a password authorize URL.
 */
export const authorizeUrl = (state: string, challenge: string, nonce?: string, extra?: { mode?: AuthorizeMode; screen?: 'signup'; origin?: string; redirectUri?: string }): string => {
  const url = new URL(`${extra?.origin ?? PARENT}/id/authorize`);
  const params = { response_type: 'code', client_id: CLIENT_ID, redirect_uri: extra?.redirectUri ?? REDIRECT_URI, state, code_challenge: challenge, code_challenge_method: 'S256' };
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  if (nonce) url.searchParams.set('nonce', nonce);
  if (extra?.mode) url.searchParams.set('mode', extra.mode);
  if (extra?.screen) url.searchParams.set('screen', extra.screen);
  return url.toString();
};

/** Token request the callback sends. redirect_uri must equal the one sent to authorize. The secret stays server-side. */
export const tokenRequest = (origin: string, input: { code: string; verifier: string; secret: string; redirectUri: string }) => ({
  url: `${origin.replace(/\/$/, '')}/id/token`,
  body: {
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier,
    client_id: CLIENT_ID,
    client_secret: input.secret,
  },
});

/** Transaction cookie value: state.verifier (both random, base64url). */
export const packTx = (state: string, verifier: string) => `${state}.${verifier}`;

/** Parse the transaction cookie; null when missing or malformed. */
export const unpackTx = (raw: string | undefined): { state: string; verifier: string } | null => {
  const match = /^([A-Za-z0-9_-]{32,64})\.([A-Za-z0-9_-]{43,128})$/.exec(raw ?? '');
  const [, state, verifier] = match ?? [];
  return state && verifier ? { state, verifier } : null;
};

export type SigninIntent = 'login' | 'signup';

/** Sign-in transaction cookie: state.verifier.nonce or state.verifier.nonce.signup. */
export const packSigninTx = (state: string, verifier: string, nonce: string, intent: SigninIntent = 'login') =>
  intent === 'signup' ? `${state}.${verifier}.${nonce}.signup` : `${state}.${verifier}.${nonce}`;
const SIGNIN_TX_RE = /^([A-Za-z0-9_-]{32,64})\.([A-Za-z0-9_-]{43,128})\.([A-Za-z0-9_-]{16,128})(?:\.(signup))?$/;
// skipcq: JS-R1005 -- one regex, typed fallbacks
export const unpackSigninTx = (raw: string | undefined): { state: string; verifier: string; nonce: string; intent: SigninIntent } | null => {
  const match = SIGNIN_TX_RE.exec(raw ?? '');
  return match ? { state: match[1] as string, verifier: match[2] as string, nonce: match[3] as string, intent: match[4] === 'signup' ? 'signup' : 'login' } : null;
};

export type Claims = { iss: string; aud: string; sub: string; lic: string; exp: number; iat: number; email?: string; email_verified?: boolean; nonce?: string };
type Jwk = JsonWebKey & { kid?: string };
type Head = { alg?: string; kid?: string };

const pickKey = (jwks: { keys: Jwk[] }, head: Head): Jwk | undefined =>
  jwks.keys.find((key) => key.kty === 'EC' && key.crv === 'P-256' && (!head.kid || !key.kid || key.kid === head.kid));

const signatureOk = async (jwk: Jwk, signed: string, signature: string): Promise<boolean> => {
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64u(signature), new TextEncoder().encode(signed));
};

const timeOk = (claims: Claims, nowS: number) => typeof claims.exp === 'number' && claims.exp >= nowS - 30;
const whoOk = (claims: Claims) => claims.iss === ISSUER && claims.aud === CLIENT_ID && typeof claims.sub === 'string';
const licOk = (claims: Claims) => typeof claims.lic === 'string' && /^lic_[A-Za-z0-9_-]{4,80}$/.test(claims.lic);
const claimsOk = (claims: Claims, nowS: number): boolean => timeOk(claims, nowS) && whoOk(claims) && licOk(claims);

type Parts = { header: string; payload: string; signature: string };
const splitToken = (token: string): Parts | null => {
  const match = /^([\w-]{1,1500})\.([\w-]{1,2000})\.([\w-]{1,400})$/.exec(token);
  if (!match) return null;
  const [, header, payload, signature] = match as unknown as [string, string, string, string];
  return { header, payload, signature };
};

const keyFor = (jwks: { keys: Jwk[] }, header: string): Jwk | undefined => {
  const head = decodeJson<Head>(header);
  return head.alg === 'ES256' ? pickKey(jwks, head) : undefined;
};

const partsVerified = (parts: Parts, jwks: { keys: Jwk[] }): Promise<boolean> => {
  const jwk = keyFor(jwks, parts.header);
  return jwk ? signatureOk(jwk, `${parts.header}.${parts.payload}`, parts.signature) : Promise.resolve(false);
};

/** Verify an ES256 JWT against a JWKS. Returns the claims or null (never throws). */
export const verifyAccessToken = async (token: string, jwks: { keys: Jwk[] }, nowS = Math.floor(Date.now() / 1000)): Promise<Claims | null> => {
  try {
    const parts = splitToken(token);
    if (!parts || !(await partsVerified(parts, jwks))) return null;
    const claims = decodeJson<Claims>(parts.payload);
    return claimsOk(claims, nowS) ? claims : null;
  } catch { return null; }
};

/**
 * Verify a parent-signed purpose token (not an access token): ES256, header typ must equal `typ`, issuer and
 * audience are this product, and it is short-lived. Returns the payload or null (never throws).
 */
export const verifyPurposeToken = async (token: string, jwks: { keys: Jwk[] }, typ: string, nowS = Math.floor(Date.now() / 1000)): Promise<Record<string, unknown> | null> => {
  try {
    const parts = splitToken(token);
    if (!parts) return null;
    const head = decodeJson<Head & { typ?: string }>(parts.header);
    if (head.typ !== typ || !(await partsVerified(parts, jwks))) return null;
    const c = decodeJson<Record<string, unknown>>(parts.payload);
    const exp = typeof c.exp === 'number' ? c.exp : 0, iat = typeof c.iat === 'number' ? c.iat : 0;
    if (c.iss !== ISSUER || c.aud !== CLIENT_ID || exp < nowS || exp - iat > 300 || typeof c.jti !== 'string') return null;
    return c;
  } catch { return null; }
};
