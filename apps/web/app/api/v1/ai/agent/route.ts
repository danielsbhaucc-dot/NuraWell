import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { listAgentActions } from '@/lib/ai/agent/action-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 🤖 Almog as an agent — the user's view.
 *   GET → { actions } (what Almog did for me, newest first; undo data is never sent to the client).
 * Almog is always a full agent — there is no level to choose (Daniel, 2026-12-20); each action can be undone.
 */
export async function GET(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const admin = createAdminClient();
  const actions = await listAgentActions(admin, auth.user.id, 30);
  return NextResponse.json({
    actions: actions.map((a) => ({
      id: a.id,
      kind: a.kind,
      origin: a.origin,
      status: a.status,
      summary: a.summary,
      reason: a.reason,
      canUndo: a.reversible && a.status === 'done',
      createdAt: a.created_at,
    })),
  });
}
