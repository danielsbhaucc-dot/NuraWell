/**
 * Workload identity for server products (000095): a product running on Vercel proves who it is with the OIDC token Vercel
 * signs for each deployment, and the central side hands back the product's link credentials. No key is copied anywhere.
 *
 * Central side: verifyVercelOidc() checks the RS256 signature against Vercel's published keys, the issuer (only
 * https://oidc.vercel.com or https://oidc.vercel.com/<team-slug>, so the JWKS URL can never point elsewhere), the audience,
 * expiry and the claims the binding is matched on (owner_id, project_id, environment). Web Crypto only (Deno, Node 20, browsers).
 * Product side: enrollWithOidc() exchanges the token for { productId, keyId, secret } and caches it in memory.
 */
const ISS_RE = /^https:\/\/oidc\.vercel\.com(?:\/[a-z0-9][a-z0-9-]{0,62})?$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const b64uBytes = (s: string) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
const b64uJson = (s: string) => JSON.parse(new TextDecoder().decode(b64uBytes(s)));

export interface VercelClaims { iss: string; aud: string; sub: string; owner: string; owner_id: string; project: string; project_id: string; environment: string; exp: number; iat: number; nbf?: number }
export type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
export type JwksFetch = (url: string) => Promise<{ keys: Jwk[] }>;

/** JWKS cache per issuer, 10 minutes; a token with an unknown kid triggers at most one refetch a minute. */
const cache = new Map<string, { keys: Jwk[]; at: number; miss: number }>();
export const _resetJwksCache = () => cache.clear();
async function keyFor(iss: string, kid: string, fetchJwks: JwksFetch, now: number): Promise<Jwk | null> {
  let c = cache.get(iss);
  const stale = !c || now - c.at > 600_000;
  if (stale || (!c!.keys.some((k) => k.kid === kid) && now - c!.miss > 60_000)) {
    const j = await fetchJwks(`${iss}/.well-known/jwks`);
    const keys = Array.isArray(j?.keys) ? j.keys.filter((k) => k && k.kty === 'RSA' && typeof k.kid === 'string').slice(0, 20) : [];
    c = { keys, at: now, miss: stale ? 0 : now }; cache.set(iss, c);
  }
  return c!.keys.find((k) => k.kid === kid) ?? null;
}

export const defaultJwksFetch: JwksFetch = async (url) => {
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error('jwks');
  return await r.json();
};

/** Returns the verified claims, or null for anything that is not a valid, current Vercel OIDC token. Never throws on bad input. */
export async function verifyVercelOidc(token: string, opts: { fetchJwks?: JwksFetch; now?: number; skewS?: number } = {}): Promise<VercelClaims | null> {
  try {
    const now = opts.now ?? Date.now(), skew = opts.skewS ?? 60;
    if (typeof token !== 'string' || token.length > 4096) return null;
    const parts = token.split('.'); if (parts.length !== 3) return null;
    const [h64, p64, s64] = parts as [string, string, string];
    const head = b64uJson(h64), c = b64uJson(p64) as VercelClaims;
    if (head?.alg !== 'RS256' || typeof head.kid !== 'string' || !c || typeof c !== 'object') return null;
    if (typeof c.iss !== 'string' || !ISS_RE.test(c.iss)) return null;
    if (typeof c.owner !== 'string' || !SLUG_RE.test(c.owner)) return null;
    if (c.aud !== `https://vercel.com/${c.owner}`) return null;
    if (c.iss !== 'https://oidc.vercel.com' && c.iss !== `https://oidc.vercel.com/${c.owner}`) return null;
    for (const k of ['owner_id', 'project_id', 'project', 'environment', 'sub'] as const) if (typeof c[k] !== 'string' || !c[k] || c[k].length > 200) return null;
    if (!Number.isFinite(c.exp) || c.exp * 1000 <= now - skew * 1000) return null;
    if (Number.isFinite(c.nbf) && c.nbf! * 1000 > now + skew * 1000) return null;
    if (!Number.isFinite(c.iat) || c.iat * 1000 > now + skew * 1000) return null;
    const jwk = await keyFor(c.iss, head.kid, opts.fetchJwks ?? defaultJwksFetch, now); if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(s64) as BufferSource, new TextEncoder().encode(`${h64}.${p64}`) as BufferSource);
    return ok ? c : null;
  } catch { return null; }
}

// ── product side ──
export interface Enrolled { productId: string; keyId: string; secret: string }
let held: { v: Enrolled; at: number; base: string } | null = null;
export const _resetEnrollment = () => { held = null; };
/**
 * Exchange the Vercel OIDC token for this product's link credentials. Cached in memory for 6 hours (and dropped by
 * forgetEnrollment() after a 401 bad_key, so a revoked key is replaced on the next call). The secret is never written anywhere.
 */
export async function enrollWithOidc(opts: { base: string; token: string | null | undefined; fetchImpl?: typeof fetch; now?: number }): Promise<Enrolled | null> {
  const now = opts.now ?? Date.now(), base = opts.base.replace(/\/+$/, '');
  if (held && held.base === base && now - held.at < 6 * 3600_000) return held.v;
  if (!opts.token || !/^https:\/\//.test(base)) return null;
  const r = await (opts.fetchImpl ?? fetch)(`${base}/functions/v1/product-link/v1/enroll`, {
    method: 'POST', headers: { authorization: `Bearer ${opts.token}`, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const j = await r.json().catch(() => null) as Partial<Enrolled> | null;
  if (!j || typeof j.productId !== 'string' || typeof j.keyId !== 'string' || typeof j.secret !== 'string') return null;
  held = { v: { productId: j.productId, keyId: j.keyId, secret: j.secret }, at: now, base };
  return held.v;
}
export const forgetEnrollment = () => { held = null; };
