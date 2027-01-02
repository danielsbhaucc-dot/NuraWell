import { NextResponse } from 'next/server';
import { autoCloseStaleSessionsBatch } from '@/lib/ai/chat-sessions/auto-close-stale-sessions';
import { authorizeCronRequest } from '@/lib/api/authorize-cron';
import { maybeReturnCronIdleSkip } from '@/lib/api/cron-idle-guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { notifyDevForwardsDone, notifyModelUpdates } from '@/lib/module-api/gideon/lib-ceo-dev-forward-notify';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/ai/cron/auto-close-chat-sessions
 * סוגר סשנים נטושים (ברירת מחדל 2 שעות ללא תגובה אחרי אלמוג) ומריץ חילוץ זיכרון.
 */
export async function POST(request: Request) {
  const authError = await authorizeCronRequest(request);
  if (authError) return authError;

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY missing' }, { status: 503 });
  }

  const admin = createAdminClient();
  // Gideon: tell Daniel when Ori finished a forwarded item (hourly cadence; normal send layer → Shabbat gate applies)
  await notifyDevForwardsDone(admin).catch(() => 0);
  await notifyModelUpdates(admin).catch(() => 0);
  const idleSkip = await maybeReturnCronIdleSkip(request, admin, 'auto-close-chat-sessions');
  if (idleSkip) return idleSkip;

  const url = new URL(request.url);
  const limitRaw = url.searchParams.get('limit');
  const limit = limitRaw ? Math.min(200, Math.max(1, Number(limitRaw))) : 40;

  try {
    const result = await autoCloseStaleSessionsBatch(admin, { limit });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: 'auto_close_chat_sessions_failed',
        detail: e instanceof Error ? e.message : String(e),
      },
      { status: 500 }
    );
  }
}

export function GET() {
  return NextResponse.json({ error: 'POST only' }, { status: 405, headers: { Allow: 'POST' } });
}
