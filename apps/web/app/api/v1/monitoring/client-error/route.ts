import { NextResponse } from 'next/server';
import { consumeRateLimit } from '@/lib/api/rate-limit';
import { reportError } from '@/lib/monitoring/report-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Client error boundary reporter (app/error.tsx → sendBeacon). Accepts only a short message, the Next error digest
 * and the path (no query), from this origin, rate limited per IP. reportError scrubs and forwards
 * (error_events + Sentry when SENTRY_DSN is set). Never echoes anything back.
 */
export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return new NextResponse(null, { status: 403, headers: NO_STORE });
  const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown').trim();
  const rl = await consumeRateLimit({ key: ip, namespace: 'client-error', limit: 20, windowSeconds: 600 }).catch(() => ({ ok: false }));
  if (!rl.ok) return new NextResponse(null, { status: 204, headers: NO_STORE });
  const text = await request.text().catch(() => '');
  if (!text || text.length > 4000) return new NextResponse(null, { status: 204, headers: NO_STORE });
  let body: { message?: unknown; digest?: unknown; path?: unknown } = {};
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }
  const message = typeof body.message === 'string' ? body.message.slice(0, 300) : 'client error';
  const digest = typeof body.digest === 'string' && /^[\w-]{1,64}$/.test(body.digest) ? body.digest : '';
  const path = typeof body.path === 'string' && body.path.startsWith('/') ? body.path.split(/[?#]/)[0]!.slice(0, 200) : '';
  await reportError(new Error(message), { source: 'client/error-boundary', tags: { route: path, kind: 'client', ...(digest ? { code: digest } : {}) } });
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}
