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
    <section dir="rtl" aria-label="המנוי שלי" className="mx-auto mb-28 mt-2 flex w-full max-w-xl items-center justify-between gap-3 rounded-3xl border border-[#d3cec6] bg-[#faf7ef] px-5 py-4">
      <div className="flex flex-col">
        <span className="text-xs font-bold text-[#15803d]">המנוי שלי</span>
        <span className="text-lg font-black text-[#14532d]">{name}</span>
      </div>
      <Link href="/pricing" className="min-h-11 rounded-full bg-[#ece8e0] px-4 py-2.5 text-sm font-bold text-[#14532d]">כל המסלולים</Link>
    </section>
  );
}
