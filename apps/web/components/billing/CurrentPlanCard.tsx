import Link from 'next/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveUserPlan, type ResolveOpts } from '@/lib/billing/entitlements';
import { catalogPlan } from '@/lib/billing/catalog';
import { getPlan } from '@/lib/billing/plans';

/**
 * Account settings: the user's plan + link to all plans. The plan comes from the same resolver as
 * /api/v1/billing/me (active subscription first, then the profile's plan), so the card and the chat limit agree.
 */
export async function CurrentPlanCard({ userId, appMetadata }: { userId: string; appMetadata?: ResolveOpts['appMetadata'] }) {
  let name: string;
  try {
    const plan = await resolveUserPlan(createAdminClient(), userId, { appMetadata: appMetadata ?? null });
    name = catalogPlan(plan.planId).nameHe;
  } catch {
    name = getPlan(null).name;
  }
  return (
    <section dir="rtl" aria-label="המנוי שלי" className="crystal-surface flex w-full items-center justify-between gap-3 rounded-[22px] p-4">
      <div className="flex flex-col">
        <span className="text-xs font-bold text-ink-soft">המנוי שלי</span>
        <span className="font-display text-base font-black text-ink">{name}</span>
      </div>
      <Link href="/pricing" className="member-well inline-flex min-h-11 items-center rounded-full px-4 text-sm font-bold text-secondary-900">כל המסלולים</Link>
    </section>
  );
}
