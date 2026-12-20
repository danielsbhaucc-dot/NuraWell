import { NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/lib/api/authorize-cron';
import { createAdminClient } from '@/lib/supabase/admin';
import { runAgentCycleBatch } from '@/lib/module-api/agent/lib-ai-agent-brain';

/**
 * 🧠 Almog agent cycle (10:30 / 15:30 / 18:30 Israel, kicked by the onboarding-check-ins tick — lib/notifications/almog-agent-kick.ts). Each tick visits the users whose cycle is oldest; per user
 * the brain decides whether to act (ease a task, schedule a follow-up, add an agreed habit) and whether to reach
 * out first. All touches go through the shared send gate. ?dryRun=1 decides without writing or sending.
 */
export async function handlePost(request: Request) {
  const denied = await authorizeCronRequest(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const dryRunRaw = url.searchParams.get('dryRun') ?? url.searchParams.get('dry_run');
  const dryRun = dryRunRaw === '1' || dryRunRaw === 'true';
  const limitRaw = Number(url.searchParams.get('limit'));
  const result = await runAgentCycleBatch(createAdminClient(), {
    dryRun,
    limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
  });
  console.log('[almog-agent CRON]', JSON.stringify({ ...result, sample: undefined, mode: dryRun ? 'dry_run' : 'live' }));
  return NextResponse.json({ ...result, mode: dryRun ? 'dry_run' : 'live' }, { status: result.ok ? 200 : 500 });
}

export async function handleGet(request: Request) {
  return handlePost(request);
}
