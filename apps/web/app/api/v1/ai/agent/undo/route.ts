import { NextResponse } from 'next/server';
import { z } from 'zod';
import { limitIp } from '@/lib/module-api/gideon/lib-ceo-stepup-http';
import { readJsonBody } from '@/lib/api/json-request';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { undoAgentAction } from '@/lib/ai/agent/actions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ id: z.string().uuid() });

/** The user undoes one thing Almog did (only their own; claimed atomically so a double tap undoes once). */
export async function POST(request: Request) {
  const limited = await limitIp(request, 'ai-agent-undo', 60);
  if (limited) return limited;
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const p = schema.safeParse(raw.value);
  if (!p.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  const r = await undoAgentAction(createAdminClient(), auth.user.id, p.data.id);
  if (r.ok) return NextResponse.json({ ok: true });
  const status = r.reason === 'not_found' ? 404 : r.reason === 'undo_failed' ? 500 : 409;
  return NextResponse.json({ ok: false, error: r.reason }, { status });
}
