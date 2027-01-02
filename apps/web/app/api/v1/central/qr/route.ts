import { NextResponse, type NextRequest } from 'next/server';
import { appOriginForRequest, PARENT, packSigninTx, pkceChallenge, randomToken, redirectUriFor, SIGNIN_COOKIE, unpackSigninTx } from '@/lib/central/parent-connect';
import { pollParentQr, startParentQr } from '@/lib/central/parent-ceremony';
import { QR_POLL_COOKIE } from '@/lib/central/parent-session';
import { centralAuthOn, errorFor, signinMode } from '@/lib/central/parent-signin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'cache-control': 'no-store' };
const productSecret = () => process.env.PLATFORM_ID_CLIENT_SECRET ?? '';
const shown = (error: string) => (error === 'ceremony' ? 'parent_unsupported' : errorFor(error));

const cookieOpts = (maxAge: number) => ({ httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/api/v1/central', maxAge });

/** Start a parent QR ceremony bound to this host's registered callback (the code is redeemed there). */
const startQr = async (request: NextRequest): Promise<NextResponse> => {
  const appOrigin = appOriginForRequest(request.url);
  if (!appOrigin) return NextResponse.json({ error: 'parent_unavailable' }, { status: 403, headers: noStore });
  const state = randomToken(32);
  const verifier = randomToken(48);
  const nonce = randomToken(24);
  const started = await startParentQr({ origin: PARENT, secret: productSecret(), redirectUri: redirectUriFor(appOrigin), state, nonce, challenge: await pkceChallenge(verifier) });
  if (!started.ok) return NextResponse.json({ error: shown(started.error) }, { status: 403, headers: noStore });
  const res = NextResponse.json({ url: started.value.url, expires_at: started.value.expiresAt }, { headers: noStore });
  res.cookies.set(SIGNIN_COOKIE, packSigninTx(state, verifier, nonce), cookieOpts(600));
  res.cookies.set(QR_POLL_COOKIE, started.value.pollToken, cookieOpts(120));
  return res;
};

/** Poll with the server-held poll token and the same state. The code goes back only to this browser. */
/** The sign-in transaction and poll token this browser holds, or null when either is missing. */
const pollContext = (request: NextRequest): { state: string; pollToken: string } | null => {
  const tx = unpackSigninTx(request.cookies.get(SIGNIN_COOKIE)?.value);
  const pollToken = request.cookies.get(QR_POLL_COOKIE)?.value;
  return tx && pollToken ? { state: tx.state, pollToken } : null;
};

/** Approved with a code: hand it to this browser with its state. Anything else: only the status. */
const pollAnswer = (value: { status: string; code?: string | null }, state: string): NextResponse =>
  value.status === 'approved' && value.code
    ? NextResponse.json({ status: 'approved', code: value.code, state }, { headers: noStore })
    : NextResponse.json({ status: value.status }, { headers: noStore });

const pollQr = async (request: NextRequest): Promise<NextResponse> => {
  const ctx = pollContext(request);
  if (!ctx) return NextResponse.json({ status: 'denied' }, { headers: noStore });
  const polled = await pollParentQr({ origin: PARENT, secret: productSecret(), ...ctx });
  if (!polled.ok) return NextResponse.json({ error: shown(polled.error), status: 'denied' }, { status: 403, headers: noStore });
  return pollAnswer(polled.value, ctx.state);
};

/** Parent QR inside the existing dialog. The client secret stays on the server. Local /api/v1/auth/qr is not called. */
// skipcq: JS-0067 -- Next.js route handler export, not a global
export async function POST(request: NextRequest) {
  if (!centralAuthOn(await signinMode())) return NextResponse.json({ error: 'parent_unavailable' }, { status: 403, headers: noStore });
  const body = await request.json().catch(() => null) as { op?: string } | null;
  if (body?.op === 'start') return startQr(request);
  if (body?.op === 'poll') return pollQr(request);
  return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: noStore });
}
