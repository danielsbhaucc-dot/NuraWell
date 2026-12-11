import { enrollWithOidc, forgetEnrollment } from '@core/product-link';
import { vercelOidcTokenSync } from '@/lib/security/kms-envelope';

type Env = Record<string, string | undefined>;
export type LinkCreds = { base: string; keyId: string; secret: string };

/**
 * The product-link credentials of this deployment. Automatic first: the Vercel OIDC token of this deployment is exchanged
 * at central (product-link /v1/enroll) for the key id and its derived secret, held in memory only. Fallback: the
 * PRODUCT_LINK_KEY_ID / PRODUCT_LINK_SECRET env vars (older setups, local dev without OIDC). Missing both ⇒ null. Never throws.
 */
export async function linkCreds(env: Env = process.env, fetchImpl?: typeof fetch): Promise<LinkCreds | null> {
  const base = (env.CENTRAL_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!base.startsWith('https://')) return null;
  try {
    const e = await enrollWithOidc({ base, token: vercelOidcTokenSync(env as NodeJS.ProcessEnv), fetchImpl });
    if (e) return { base, keyId: e.keyId, secret: e.secret };
  } catch { /* fall back to env */ }
  const keyId = env.PRODUCT_LINK_KEY_ID ?? '', secret = env.PRODUCT_LINK_SECRET ?? '';
  return keyId && secret ? { base, keyId, secret } : null;
}

/** Call after central answers 401 (key revoked or rotated): the next linkCreds() enrolls again and gets the new key. */
export const dropLinkCreds = () => forgetEnrollment();
