import { NextResponse } from 'next/server';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { contentDraftBody } from '@/lib/module-api/journey/lib-journey-content-draft-body';
import { createAsk } from '@/lib/module-api/journey/lib-journey-content-engine-llm';
import { checkStage, researchStage, writeStage } from '@/lib/module-api/journey/lib-journey-content-produce';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
/** Per request. The time is under maxDuration, so an answer always comes back with what was paid for. */
const BUDGET = { maxUsd: 0.25, maxMs: 260_000 };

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
  const parsed = contentDraftBody.safeParse(raw.value);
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
