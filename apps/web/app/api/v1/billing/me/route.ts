import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/api/route-guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveUserPlan } from '@/lib/billing/entitlements';
import { catalogPlan } from '@/lib/billing/catalog';
import { billingEnforceMode } from '@/lib/billing/tiers';

export const runtime = 'nodejs';

/** The signed-in user's plan and its entitlements, from the unified catalog. No payment provider is connected yet. */
export async function GET(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;
  try {
    const plan = await resolveUserPlan(createAdminClient(), auth.user.id, { appMetadata: auth.user.app_metadata ?? null });
    return NextResponse.json(
      { plan: plan.planId, plan_name: catalogPlan(plan.planId).nameHe, source: plan.source, exempt: plan.exempt, entitlements: plan.entitlements, enforce: billingEnforceMode() },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch {
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}
