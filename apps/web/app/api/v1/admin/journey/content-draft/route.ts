import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { readDraft } from '@platform/content-engine';
import { createAsk } from '@/lib/module-api/journey/lib-journey-content-engine-llm';
import { checkStage, researchStage, writeStage } from '@/lib/module-api/journey/lib-journey-content-produce';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
/** Per request. The time is under maxDuration, so an answer always comes back with what was paid for. */
const BUDGET = { maxUsd: 0.25, maxMs: 260_000 };

const text = (max: number) => z.string().trim().min(1).max(max);
const cardSchema = z.object({
  topic: text(200),
  habitKey: text(60),
  sources: z.array(z.object({
    id: text(40), design: z.enum(['review', 'trial', 'official', 'other']), url: z.string().url().max(500),
    title: z.string().max(600).optional(), by: z.string().max(300).optional(), year: z.string().max(4).optional(),
    journal: z.string().max(200).optional(), readAt: z.string().max(10).optional(),
  }).strict()).min(1).max(15),
  claims: z.array(z.object({
    id: text(10), text: text(600), strength: z.enum(['strong', 'moderate', 'weak']), caveat: z.string().max(600).optional(),
    evidence: z.array(z.object({ sourceId: text(40), quote: text(1500) }).strict()).min(1).max(5),
  }).strict()).min(1).max(12),
  askFirst: z.array(z.string().max(200)).max(12),
}).strict();

const draftSchema = z.unknown().transform((x, ctx) => {
  const draft = readDraft(JSON.stringify(x ?? null));
  if (!draft) ctx.addIssue({ code: 'custom', message: 'draft' });
  return draft ?? z.NEVER;
});
const issueSchema = z.object({
  code: z.enum(['card', 'structure', 'uncited', 'unknown_claim', 'promise', 'safety', 'language', 'review', 'quality', 'audit']),
  where: z.string().max(1000), message: z.string().max(1000),
}).strict();
const kind = z.enum(['lesson', 'chapter']).default('lesson');

const bodySchema = z.discriminatedUnion('stage', [
  z.object({ stage: z.literal('research'), topic: text(200), habitKey: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/) }).strict(),
  z.object({ stage: z.literal('write'), card: cardSchema, kind, brief: z.string().max(1000).optional(), previous: z.object({ draft: draftSchema, issues: z.array(issueSchema).max(60) }).strict().optional() }).strict(),
  z.object({ stage: z.literal('check'), card: cardSchema, kind, draft: draftSchema, station: text(500).optional() }).strict(),
]);

/** Researches a topic, writes a draft from an evidence card, or checks a draft. Every answer says what it cost. Saves nothing and publishes nothing. */
export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'content-draft', [
    { limit: 4, windowSeconds: 60 },
    { limit: 20, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = bodySchema.safeParse(raw.value);
  if (!parsed.success) return NextResponse.json({ error: 'בקשה לא תקינה' }, { status: 400 });

  const { ask, spentUsd } = createAsk(BUDGET);
  try {
    const b = parsed.data;
    const out = b.stage === 'research' ? await researchStage({ title: b.topic, habitKey: b.habitKey }, { ask })
      : b.stage === 'write' ? await writeStage(b, { ask })
      : await checkStage(b, { ask });
    return NextResponse.json({ ...out, costUsd: spentUsd() });
  } catch (error) {
    console.error('[content-draft]', error);
    return NextResponse.json({ error: 'היצירה לא הושלמה, ולא נשמר דבר', costUsd: spentUsd() }, { status: 502 });
  }
}
