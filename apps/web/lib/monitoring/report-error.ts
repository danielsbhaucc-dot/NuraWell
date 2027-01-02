/**
 * Lightweight, dependency-free error/event reporting scaffold.
 *
 * Wire a provider by setting ONE of these server-side env vars:
 *   - MONITORING_WEBHOOK_URL  → POSTs a JSON payload (Slack/Discord/generic webhook)
 *   - SENTRY_DSN              → also POSTs a scrubbed event to Sentry's envelope endpoint (no SDK; the free tier
 *                               is enough). warning/error/fatal only; user ids hashed, tag keys allowlisted.
 *
 * When neither is set this is a no-op (safe to call from anywhere). It never
 * throws and never blocks the caller — reporting failures are swallowed.
 */

import { after } from 'next/server';
import { scrubTelemetry } from '@/lib/security/scrub-sensitive';
import { withFieldDecryption } from '@/lib/security/field-fetch';

// error_events.message/stack/tags are sealed (field-registry); the raw REST POST must go through the sealing fetch
const sealedFetch = withFieldDecryption(fetch);

export type Severity = 'info' | 'warning' | 'error' | 'fatal';

export interface ReportContext {
  /** Where the event originated, e.g. 'api/v1/ai/chat'. */
  source?: string;
  /** Authenticated user id, if any (never include PII like email/phone). */
  userId?: string;
  /** Arbitrary non-sensitive tags for filtering/alerting. */
  tags?: Record<string, string>;
}

export interface MonitoringPayload {
  service: 'nurawell-web';
  environment: string;
  severity: Severity;
  message: string;
  source?: string;
  userId?: string;
  tags?: Record<string, string>;
  stack?: string;
  timestamp: string;
}

function toMessage(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return { message: error.message, stack: error.stack };
  }
  if (typeof error === 'string') {
    return { message: error };
  }
  try {
    return { message: JSON.stringify(error) };
  } catch {
    return { message: 'Unknown non-serializable error' };
  }
}

/** Free default sink: public.error_events (service role, REST — works in node and edge). Never throws. */
async function storeInSupabase(payload: MonitoringPayload): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key || process.env.NODE_ENV === 'test') return;
  if (payload.severity === 'info') return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    await sealedFetch(`${url}/rest/v1/error_events`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({
        environment: payload.environment,
        severity: payload.severity,
        source: payload.source ?? null,
        route: payload.tags?.route ?? null,
        message: payload.message.slice(0, 1000),
        stack: payload.stack?.slice(0, 4000) ?? null,
        user_id: payload.userId && /^[0-9a-f-]{36}$/i.test(payload.userId) ? payload.userId : null,
        tags: payload.tags ?? {},
      }),
      signal: controller.signal,
    });
  } catch {
    /* best-effort */
  } finally {
    clearTimeout(timeout);
  }
}

/** Sentry DSN → envelope endpoint + public key. https://<key>@<host>/<project> (an optional path prefix is kept). */
export function parseSentryDsn(dsn: string | undefined): { url: string; key: string } | null {
  if (!dsn) return null;
  try {
    const u = new URL(dsn.trim());
    const parts = u.pathname.split('/').filter(Boolean);
    const project = parts.pop();
    if (u.protocol !== 'https:' || !u.username || !project || !/^\d+$/.test(project)) return null;
    const prefix = parts.length ? `/${parts.join('/')}` : '';
    return { url: `https://${u.host}${prefix}/api/${project}/envelope/`, key: u.username };
  } catch {
    return null;
  }
}

/** Only these tag keys leave for Sentry (values already scrubbed); anything else could carry user content. */
const SENTRY_TAG_KEYS = new Set(['route', 'method', 'kind', 'job', 'provider', 'code', 'status']);

async function hashUserId(id: string): Promise<string> {
  const salt = process.env.SENTRY_USER_SALT ?? 'nurawell-sentry-v1';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${id}`));
  return Array.from(new Uint8Array(buf).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** V8 stack text → Sentry frames (oldest first). File/line only, no locals. */
function stackFrames(stack: string | undefined): Array<Record<string, unknown>> | undefined {
  if (!stack) return undefined;
  const frames = stack
    .split('\n')
    .map((l) => /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(l))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .slice(0, 40)
    .map((m) => ({ function: m[1] ?? '?', filename: m[2], lineno: Number(m[3]), colno: Number(m[4]), in_app: !(m[2] ?? '').includes('node_modules') }))
    .reverse();
  return frames.length ? frames : undefined;
}

/** One Sentry envelope (header, item header, event). Input is already scrubbed by deliver(). */
export async function buildSentryEnvelope(payload: MonitoringPayload, dsn: string): Promise<string> {
  const eventId = crypto.randomUUID().replace(/-/g, '');
  const tags: Record<string, string> = { service: payload.service };
  for (const [k, v] of Object.entries(payload.tags ?? {})) if (SENTRY_TAG_KEYS.has(k)) tags[k] = String(v).slice(0, 200);
  if (payload.source) tags.source = payload.source.slice(0, 200);
  const message = payload.message.slice(0, 500);
  const frames = stackFrames(payload.stack);
  const event = {
    event_id: eventId,
    timestamp: payload.timestamp,
    platform: 'javascript',
    level: payload.severity,
    environment: payload.environment,
    release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || undefined,
    tags,
    // no email, name, IP or raw id: a salted hash only groups the events of one account
    user: payload.userId ? { id: await hashUserId(payload.userId) } : undefined,
    exception: { values: [{ type: 'Error', value: message, stacktrace: frames ? { frames } : undefined }] },
  };
  const body = JSON.stringify(event);
  const header = JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn });
  const item = JSON.stringify({ type: 'event', length: new TextEncoder().encode(body).length });
  return `${header}\n${item}\n${body}\n`;
}

async function sendToSentry(payload: MonitoringPayload): Promise<void> {
  const dsn = process.env.SENTRY_DSN?.trim();
  const target = parseSentryDsn(dsn);
  if (!target || !dsn || payload.severity === 'info' || process.env.NODE_ENV === 'test') return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    await fetch(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=nurawell-lite/1.0`,
      },
      body: await buildSentryEnvelope(payload, dsn),
      signal: controller.signal,
    });
  } catch {
    /* best-effort */
  } finally {
    clearTimeout(timeout);
  }
}

/** Fire-and-forget: after the response when inside a request scope, otherwise started immediately. */
function inBackground(task: () => Promise<void>): void {
  const run = () => task().catch(() => undefined);
  try {
    after(run);
  } catch {
    void run();
  }
}

async function deliver(raw: MonitoringPayload): Promise<void> {
  // Every sink below sees only scrubbed text (no emails/phones/keys/JWTs/ciphertext/DB row echoes).
  const payload: MonitoringPayload = {
    ...raw,
    message: scrubTelemetry(raw.message),
    stack: raw.stack ? scrubTelemetry(raw.stack) : undefined,
    tags: raw.tags ? Object.fromEntries(Object.entries(raw.tags).map(([k, v]) => [k, scrubTelemetry(v)])) : undefined,
  };
  await storeInSupabase(payload);
  if (process.env.SENTRY_DSN) inBackground(() => sendToSentry(payload));
  const webhook = process.env.MONITORING_WEBHOOK_URL?.trim();
  if (webhook) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch {
      // Best-effort: never let monitoring break the request path.
    } finally {
      clearTimeout(timeout);
    }
    return;
  }

  // No provider configured: log to stderr so platform log drains still catch it.
  if (payload.severity === 'error' || payload.severity === 'fatal') {
    // eslint-disable-next-line no-console
    console.error(`[monitor:${payload.severity}] ${payload.source ?? ''} ${payload.message}`);
  }
}

/** Report a caught error. Fire-and-forget friendly. */
export async function reportError(
  error: unknown,
  context: ReportContext = {},
  severity: Severity = 'error',
): Promise<void> {
  const { message, stack } = toMessage(error);
  await deliver({
    service: 'nurawell-web',
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
    severity,
    message,
    source: context.source,
    userId: context.userId,
    tags: context.tags,
    stack,
    timestamp: new Date().toISOString(),
  });
}

/** Report a non-error event (e.g. a security-relevant action). */
export async function reportEvent(
  message: string,
  context: ReportContext = {},
  severity: Severity = 'info',
): Promise<void> {
  await deliver({
    service: 'nurawell-web',
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
    severity,
    message,
    source: context.source,
    userId: context.userId,
    tags: context.tags,
    timestamp: new Date().toISOString(),
  });
}
