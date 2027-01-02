import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Client as WorkflowClient } from '@upstash/workflow';
import { readJsonBody } from '../../../../../lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '../../../../../lib/api/rate-limit';
import { requireApiSession } from '../../../../../lib/api/route-guards';
import { almogFollowupPayloadSchema } from '../../../../../lib/workflows/almog-followup-payload';
import { workflowPublicBaseUrl } from '../../../../../lib/workflows/resolve-workflow-public-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const startBodySchema = z.object({
  taskId: z.string().min(1).max(200),
  delayString: z
    .string()
    .min(2)
    .regex(/^\d+[smhd]$/)
    .optional(),
});

/**
 * מתזמן workflow מעקב אחרי משימה (אחרי "מקובל עליי").
 * קוראים מהדפדפן רק אחרי התחברות — ה-QSTASH_TOKEN נשאר בשרת.
 */
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;

  /** every call schedules a QStash workflow + a later LLM turn → cap it */
  const rl = await consumeMultiRateLimits(auth.user.id, 'almog-followup-start', [
    { limit: 5, windowSeconds: 60 },
    { limit: 30, windowSeconds: 86400 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;

  const parsed = startBodySchema.safeParse(raw.value);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid body', details: parsed.error.flatten() }, { status: 400 });
  }

  const token = process.env.QSTASH_TOKEN?.trim();
  if (!token) {
    return NextResponse.json(
      { error: 'חסר QSTASH_TOKEN — ראה הסבר בהודעת הסיכום / תיעוד Upstash Workflow' },
      { status: 500 }
    );
  }

  const defaultDelay = (process.env.ALMOG_TASK_FOLLOWUP_DELAY ?? '24h').trim();
  let delayString = (parsed.data.delayString ?? defaultDelay).trim();

  const allowShort =
    process.env.NODE_ENV !== 'production' || process.env.ALMOG_FOLLOWUP_ALLOW_SHORT_DELAY === '1';

  if (!allowShort && /^\d+s$/.test(delayString)) {
    return NextResponse.json(
      { error: 'בפרודקשן השהייה בשניות חסומה. השתמש ב-m/h/d או הגדר ALMOG_FOLLOWUP_ALLOW_SHORT_DELAY=1 לבדיקות' },
      { status: 400 }
    );
  }

  /** clamp to 1h–7d in production (an unbounded delay keeps workflows parked for months) */
  if (!allowShort) {
    const m = /^(\d+)([smhd])$/.exec(delayString);
    const unit = { s: 1, m: 60, h: 3600, d: 86400 } as const;
    const secs = m ? Number(m[1]) * unit[m[2] as keyof typeof unit] : NaN;
    if (!Number.isFinite(secs) || secs < 3600 || secs > 7 * 86400) delayString = '24h';
  }

  const payload = almogFollowupPayloadSchema.parse({
    userId: auth.user.id,
    taskId: parsed.data.taskId,
    delayString,
  });

  const baseUrl = process.env.QSTASH_URL?.trim();
  const client = new WorkflowClient({
    token,
    ...(baseUrl ? { baseUrl } : {}),
  });

  const workflowUrl = `${workflowPublicBaseUrl()}/api/workflows/almog-followup`;

  /** one follow-up per user × task × day: double clicks / client retries don't schedule twice */
  const runId = `followup-${auth.user.id}-${parsed.data.taskId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)}-${new Date().toISOString().slice(0, 10)}`;
  let workflowRunId = runId;
  try {
    ({ workflowRunId } = await client.trigger({
      url: workflowUrl,
      body: JSON.stringify(payload),
      retries: 2,
      label: 'almog-task-followup',
      workflowRunId: runId,
    }));
  } catch (e) {
    if (!/already exists|duplicate|409/i.test(e instanceof Error ? e.message : String(e))) throw e;
  }

  return NextResponse.json({
    ok: true,
    workflowRunId,
    workflowUrl,
    delayString: payload.delayString,
  });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
