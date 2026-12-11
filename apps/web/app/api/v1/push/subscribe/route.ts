import { z } from 'zod';
import { readJsonBody } from '../../../../../lib/api/json-request';
import { requireApiSession } from '../../../../../lib/api/route-guards';
import { updateAiContext } from '../../../../../lib/ai/memory';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import { revokePushSubscriptions, upsertPushSubscription } from '../../../../../lib/push/subscriptions';
import { isAllowedPushEndpoint } from '../../../../../lib/push/endpoint-allowlist';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const subSchema = z.object({
  endpoint: z.string().url().max(2048).refine(isAllowedPushEndpoint, 'unsupported push service'),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(10),
    auth: z.string().min(10),
  }),
});

export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;

  const parsed = subSchema.safeParse(raw.value);
  if (!parsed.success) {
    return Response.json({ error: 'Invalid subscription' }, { status: 400 });
  }

  /** one row per device (push_subscriptions, 000268) — a second device no longer replaces the first */
  const { error } = await upsertPushSubscription(createAdminClient(), auth.user.id, parsed.data);
  if (error) return Response.json({ error: 'Could not save subscription' }, { status: 500 });

  return Response.json({ ok: true });
}

const unsubSchema = z.object({ endpoint: z.string().url().max(2048).optional() }).passthrough();

export async function DELETE(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;

  /** optional body { endpoint } → only this device; no body → every device of the user */
  let endpoint: string | null = null;
  if (request.headers.get('content-length') && request.headers.get('content-length') !== '0') {
    const raw = await readJsonBody(request);
    if (raw.ok) {
      const parsed = unsubSchema.safeParse(raw.value);
      if (parsed.success && parsed.data.endpoint) endpoint = parsed.data.endpoint;
    }
  }
  await revokePushSubscriptions(createAdminClient(), auth.user.id, endpoint);

  /** legacy single-device copy: cleared on a full unsubscribe so the send fallback cannot revive it */
  if (!endpoint) {
    await updateAiContext(auth.supabase, auth.user.id, {
      web_push: null,
    });
  }

  return Response.json({ ok: true });
}

export async function GET() {
  const publicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() ?? null;
  return Response.json({ configured: Boolean(publicKey), publicKey });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
