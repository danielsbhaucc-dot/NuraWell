import { NextResponse } from 'next/server';
import { appOriginForRequest, authorizeUrl, onCanonicalOrigin, packSigninTx, pkceChallenge, randomToken, redirectUriFor, SIGNIN_COOKIE, type AuthorizeMode, type SigninIntent } from '@/lib/central/parent-connect';
import { accessClosed, centralAuthOn, signinMode } from '@/lib/central/parent-signin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * R20: start parent-identity authentication for the product's own login or signup.
 * ?probe=1 → { on }. Otherwise top-level GET → parent /authorize (state + PKCE + nonce).
 * Every start replaces the previous transaction. An expired parent request is not resumed and this cookie is not lengthened.
 * ?intent=signup marks a new registration; the callback continues into product onboarding when there is no account yet.
 */
/** Face ID or QR, none for password, and 'unsupported' for anything else (never turned into a password login). */
const readMode = (raw: string | null): AuthorizeMode | undefined | 'unsupported' => {
  if (!raw) return undefined;
  return raw === 'passkey' || raw === 'qr' ? raw : 'unsupported';
};

const readIntent = (raw: string | null): SigninIntent => (raw === 'signup' ? 'signup' : 'login');
const screenFor = (intent: SigninIntent): 'signup' | undefined => (intent === 'signup' ? 'signup' : undefined);

// skipcq: JS-0067 -- Next.js route handler export, not a global
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = await signinMode();
  const on = accessClosed(mode);
  if (url.searchParams.get('probe') === '1') return NextResponse.json({ on }, { headers: { 'cache-control': 'no-store' } });
  if (!centralAuthOn(mode)) return NextResponse.redirect(new URL('/login?e=parent_unavailable', request.url));
  // Host-only cookie: start on an allowlisted host, otherwise restart on the canonical origin before setting it.
  const appOrigin = appOriginForRequest(request.url);
  if (!appOrigin) return NextResponse.redirect(onCanonicalOrigin(request.url));
  const modeParam = readMode(url.searchParams.get('mode'));
  if (modeParam === 'unsupported') return NextResponse.redirect(new URL('/login?e=parent_unsupported', request.url));
  const intent = readIntent(url.searchParams.get('intent'));
  const state = randomToken(32), verifier = randomToken(48), nonce = randomToken(24);
  const res = NextResponse.redirect(authorizeUrl(state, await pkceChallenge(verifier), nonce, {
    mode: modeParam,
    screen: screenFor(intent),
    redirectUri: redirectUriFor(appOrigin),
  }));
  res.cookies.set(SIGNIN_COOKIE, packSigninTx(state, verifier, nonce, intent), { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/v1/central', maxAge: 600 });
  res.headers.set('cache-control', 'no-store');
  return res;
}
