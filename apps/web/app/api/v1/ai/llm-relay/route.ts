import { RELAY_HEADER } from '@/lib/ai/openrouter-relay';
import { timingSafeEqualStr } from '@/lib/api/timing-safe-equal';

/** Internal relay: see lib/ai/openrouter-relay.ts. Pinned to iad1, next to OpenRouter / OpenAI. */
export const runtime = 'nodejs';
export const preferredRegion = 'iad1';
export const dynamic = 'force-dynamic';

const ALLOWED_FORWARD = new Set(['x-grok-conv-id', 'http-referer', 'x-title', 'x-openrouter-cache']);
const MAX_BODY_BYTES = 4 * 1024 * 1024;
// Per-isolate fixed window: a leaked relay secret still cannot burn unbounded spend.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 600;
let windowStart = 0;
let windowCount = 0;
function relayRateOk(now = Date.now()): boolean {
  if (now - windowStart >= WINDOW_MS) { windowStart = now; windowCount = 0; }
  windowCount += 1;
  return windowCount <= MAX_PER_WINDOW;
}

export async function POST(req: Request) {
  // Dedicated secret only. No CRON_SECRET fallback: the cron secret is shared with
  // schedulers and must not also unlock a free OpenRouter relay on the server key.
  // If LLM_RELAY_SECRET is unset the relay is off and callers use the direct path.
  const secret = process.env.LLM_RELAY_SECRET?.trim();
  if (!secret || !timingSafeEqualStr(req.headers.get(RELAY_HEADER) ?? '', secret)) {
    return new Response('not found', { status: 404 });
  }
  // warm-up: open TLS to OpenRouter from this iad1 isolate (tiny authenticated GET, no generation)
  if (req.headers.get('x-nw-warm') === '1') {
    await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY?.trim() ?? ''}` } }).then((r) => r.body?.cancel()).catch(() => {});
    return new Response(null, { status: 204, headers: { 'x-nw-relayed': '1', 'Cache-Control': 'no-store' } });
  }
  const forward: Record<string, string> = {};
  try {
    const parsed = JSON.parse(req.headers.get('x-nw-forward') ?? '{}') as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && ALLOWED_FORWARD.has(k.toLowerCase())) forward[k] = v;
    }
  } catch {
    /* no extra headers */
  }
  if (!relayRateOk()) return new Response('rate limited', { status: 429, headers: { 'Cache-Control': 'no-store' } });
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return new Response('body too large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
  }
  const body = await req.text();
  if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) {
    return new Response('body too large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
  }
  const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY?.trim() ?? ''}`,
      ...forward,
    },
    body,
    signal: req.signal,
  });
  const headers = new Headers({ 'x-nw-relayed': '1', 'Cache-Control': 'no-store' });
  const ct = upstream.headers.get('content-type');
  if (ct) headers.set('content-type', ct);
  return new Response(upstream.body, { status: upstream.status, headers });
}
