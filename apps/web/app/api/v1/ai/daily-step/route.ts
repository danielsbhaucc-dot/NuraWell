import { NextResponse } from 'next/server';
import { z } from 'zod';

import { aiRouteGuard } from '@/lib/ai/ai-route-guard';
import { parseDailyStepMemory, rememberAnswer } from '@/lib/ai/daily-step/core';
import { israelDateKeyForAiContext, updateAiContext, type AiUserContext } from '@/lib/ai/memory';
import { readJsonBody } from '@/lib/api/json-request';
import { requireApiSession } from '@/lib/api/route-guards';
import { decProfileResult } from '@/lib/crypto/pii-fields';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'fra1';
export const maxDuration = 10;

const schema = z.object({
  key: z.string().min(1).max(80).regex(/^(?:task:[0-9a-f-]{36}|helped|strategy|start)$/i),
  kind: z.enum(['rescue', 'streak', 'task', 'helped', 'strategy', 'start']),
  // goes into Almog's prompt: one line, no brackets that could imitate a prompt block
  title: z.string().trim().min(1).max(220).transform((t) => t.replace(/[\r\n<>[\]{}]+/g, ' ').replace(/\s+/g, ' ').slice(0, 120)),
  answer: z.enum(['done', 'easier', 'later']),
});

/** Remember the answer to today's step (no LLM). The task itself is completed / eased by the task endpoints. */
export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const guarded = await aiRouteGuard(auth.user, 'daily_step', { windows: [{ limit: 20, windowSeconds: 60 }, { limit: 200, windowSeconds: 86_400 }], spendCap: false });
  if (guarded) return guarded;
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const p = schema.safeParse(raw.value);
  if (!p.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400 });

  try {
    const { data } = await auth.supabase.from('profiles').select('ai_context').eq('id', auth.user.id).maybeSingle().then(decProfileResult(auth.user.id));
    const ctx = (data as { ai_context: AiUserContext | null } | null)?.ai_context ?? null;
    const daily_step = rememberAnswer(parseDailyStepMemory(ctx?.daily_step), { ...p.data, date: israelDateKeyForAiContext() });
    await updateAiContext(auth.supabase, auth.user.id, { daily_step });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[API /v1/ai/daily-step]', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 });
  }
}
