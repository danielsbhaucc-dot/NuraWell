import { limitIp } from '@/lib/module-api/gideon/lib-ceo-stepup-http';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { addHabitToPlan } from '@/lib/ai/agent/actions';
import { resolveTaskProposal } from '@/lib/ai/chat-ui/task-proposals';

export const runtime = 'nodejs';

const schema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('habit'),
    title: z.string().trim().min(4).max(120),
    replaces: z.string().trim().max(160).nullable().optional(),
    sessionId: z.string().uuid().optional(),
    proposalId: z.string().uuid().optional(),
  }),
  z.object({ kind: z.literal('goal'), text: z.string().trim().min(4).max(160) }),
]);

/**
 * The user CONFIRMED (button in chat) something agreed with Almog → write it to the single sources:
 *  • habit / replacement habit → almog_assignments via the deduped commitments writer (DB trigger mirrors to the plan),
 *    skipped when the plan already has a near-identical task (same 0.72 rule as #115 / 000108).
 *    Shared with the autonomous agent: lib/ai/agent/actions.ts → addHabitToPlan.
 *  • goal → profiles.main_goal (shown at the top of "התוכנית שלך").
 * Level changes reuse /api/v1/tasks/level (ladder rules + task_events).
 */
// skipcq: JS-0067, JS-R1005 -- ES module export (Next.js route handler), not a global
export async function POST(request: Request) {
  const limited = await limitIp(request, 'ai-chat-agreements', 60);
  if (limited) return limited;
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const p = schema.safeParse(raw.value);
  if (!p.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  const admin = createAdminClient();
  const userId = auth.user.id;

  if (p.data.kind === 'goal') {
    const { error } = await admin.from('profiles').update({ main_goal: p.data.text }).eq('id', userId);
    if (error) return NextResponse.json({ ok: false, error: 'update_failed' }, { status: 500 });
    return NextResponse.json({ ok: true, kind: 'goal' });
  }

  const { title, replaces, proposalId } = p.data;
  const res = await addHabitToPlan(admin, {
    userId,
    title,
    reason: replaces ? `במקום "${replaces}" — סיכמנו על זה בצ׳אט` : 'סיכמנו על זה בצ׳אט',
    sessionId: p.data.sessionId ?? null,
    sentinel: 'chat_card_confirm',
  });
  if (!res.ok) return NextResponse.json({ ok: false, error: 'write_failed' }, { status: 500 });
  // closed only once the task is really in (a failed write used to lose the proposal)
  if (proposalId) await resolveTaskProposal(admin, userId, proposalId, 'confirmed').catch(() => undefined);
  if (res.duplicate) {
    return NextResponse.json({ ok: true, kind: 'habit', duplicate: true, ...(res.existingTitle ? { existingTitle: res.existingTitle } : {}) });
  }
  return NextResponse.json({ ok: true, kind: 'habit', duplicate: false, inPlan: res.inPlan });
}
