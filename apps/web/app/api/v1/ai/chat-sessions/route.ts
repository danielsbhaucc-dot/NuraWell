import { userWriteRateLimit } from '@/lib/api/rate-limit';
import { NextResponse } from 'next/server';
import { createChatSession } from '@/lib/ai/chat-sessions/ensure-session';
import { listChatSessionsForUser } from '@/lib/ai/chat-sessions/list-sessions';
import { requireApiSession } from '@/lib/api/route-guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** רשימת שיחות — Intercom-style inbox */
export async function GET(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;

  try {
    const sessions = await listChatSessionsForUser(auth.supabase, auth.user.id);
    return NextResponse.json({ sessions });
  } catch (err) {
    console.error('[chat-sessions GET]', err);
    return NextResponse.json({ error: 'list_failed' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  const limited = await userWriteRateLimit(auth.user.id, 'chat-sessions-create', [{ limit: 10, windowSeconds: 60 }, { limit: 100, windowSeconds: 86_400 }]);
  if (limited) return limited;

  const session = await createChatSession(auth.supabase, auth.user.id);
  return NextResponse.json({
    id: session.id,
    status: session.status,
    title: session.title,
    summary: session.summary,
  });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
