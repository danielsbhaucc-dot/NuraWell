import { NextResponse } from 'next/server';
import { internalApiError } from '@/lib/api/error-response';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '40', 10)));

  const { data, error } = await auth.supabase
    .from('challenge_admin_audit_log')
    .select('id, admin_user_id, action, entity_type, entity_id, summary, payload, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    return internalApiError(error);
  }

  return NextResponse.json({ entries: data ?? [] });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
