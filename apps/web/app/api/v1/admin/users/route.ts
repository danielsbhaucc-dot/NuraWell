import { NextResponse } from 'next/server';
import { decide } from '@platform/iam';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadActor } from '@/lib/platform/authorize';
import { CATALOG, DEFAULT_PRODUCT } from '@/lib/platform/catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A minimal directory, not a PII endpoint. Personal details are viewed only through the audited per-subject route. */
export async function GET(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const url = new URL(request.url);
  const q = url.searchParams.get('q')?.trim().toLowerCase() ?? '';
  if (q.length > 36 || (q && !/^[0-9a-f-]+$/i.test(q))) {
    return NextResponse.json({ users: [], total: 0, canDelete: false }, { headers: NO_STORE });
  }
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '40', 10) || 40));
  const admin = createAdminClient();
  let query = admin.from('profiles').select('id, role, onboarding_completed, created_at');
  if (UUID.test(q)) query = query.eq('id', q);
  const { data: profiles, error } = await query.order('created_at', { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: 'read_failed' }, { status: 500, headers: NO_STORE });

  type DirectoryRow = { id: string; role: string; onboarding_completed: boolean | null; created_at: string };
  const rows = ((profiles ?? []) as DirectoryRow[]).filter(p => !q || p.id.toLowerCase().includes(q));
  // Project the allowlist even if the client/DB returns additional fields by mistake.
  const users = rows.slice(0, limit).map(p => ({ id: p.id, role: p.role, onboarding_completed: p.onboarding_completed, created_at: p.created_at }));
  const actor = await loadActor(admin, auth.user.id);
  const canDelete = decide(CATALOG, actor, DEFAULT_PRODUCT, 'owner.actions', { steppedUp: true }).allow;
  return NextResponse.json({ users, total: rows.length, canDelete }, { headers: NO_STORE });
}

export const maxDuration = 30;
