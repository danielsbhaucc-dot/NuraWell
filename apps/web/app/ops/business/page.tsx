import { ChartNoAxesCombined } from 'lucide-react';
import { OpsArea } from '@/components/admin/OpsArea';
import { ensureOpsAdminServer } from '@/lib/auth/ensure-ops-admin-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildBusinessMetrics } from '@/lib/admin/business-metrics';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsGlassCardClass } from '@/components/admin/OpsPanel';
import { cn } from '@/lib/cn';
import { FunnelSection, loadFunnel } from '@/components/admin/SignupFunnelSection';
import { ChurnMeasurementSection, loadChurnReport } from '@/components/admin/ChurnMeasurementSection';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'מדדים עסקיים' };

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-surface p-4">
      <dt className="text-[13px] font-semibold text-ink-soft">{label}</dt>
      <dd className="text-2xl font-extrabold tabular-nums text-ink">{value}</dd>
      {hint ? <dd className="text-[13px] leading-snug text-ink-soft">{hint}</dd> : null}
    </div>
  );
}

const ENGAGEMENT_LABEL: Record<string, string> = { active: 'פעילים', slipping: 'מתחילים להתרחק', at_risk: 'בסיכון', dormant: 'רדומים', churned: 'עזבו', unknown: 'לא ידוע' };

/** Admin business dashboard — real users only (admin + test accounts excluded). */
export default async function OpsBusinessPage() {
  await ensureOpsAdminServer();
  const [m, funnel, churn] = await Promise.all([buildBusinessMetrics(createAdminClient()), loadFunnel(), loadChurnReport()]);
  return (
    <div className="space-y-8">
      <OpsPageHeader icon={ChartNoAxesCombined} title="מדדים עסקיים" description={`משתמשים אמיתיים בלבד, ${m.windowDays} הימים האחרונים.`} />
      <OpsArea title="התמונה הכללית">
      <dl className={cn(opsGlassCardClass, 'grid grid-cols-2 gap-px bg-hairline/70 p-0 sm:p-0 md:grid-cols-4')}>
        <Stat label="משתמשים" value={m.realUsers} hint={`${m.newUsers} חדשים, ${m.onboarded} השלימו קליטה`} />
        <Stat label="פעילים 7 ימים" value={m.active7d} hint={`${m.active30d} פעילים ב-30 ימים`} />
        <Stat label="הכנסה חודשית" value={`₪${m.mrrIls}`} hint={`₪${m.arrIls} בשנה`} />
        <Stat label="מנויים" value={m.subscribersByTier.premium + m.subscribersByTier.pro} hint={`פרימיום ${m.subscribersByTier.premium}, פרו ${m.subscribersByTier.pro}, חינם ${m.subscribersByTier.free}`} />
        <Stat label="בניסיון" value={m.trialing} hint={`${m.trialConversions} המירו לתשלום`} />
        <Stat label="נטישה (30 יום)" value={`${m.churnRatePct}%`} hint={`${m.churned30d} ביטולים`} />
        <Stat label="עלות AI למשתמש" value={`$${m.aiCostUsdPerUser}`} hint={`$${m.aiCostUsdPerActiveUser} למשתמש פעיל, סה״כ $${m.aiCostUsdTotal}`} />
        <Stat label="מעורבות" value={m.engagementStatus.active ?? 0} hint={Object.entries(m.engagementStatus).map(([k, v]) => `${ENGAGEMENT_LABEL[k] ?? k}: ${v}`).join(', ')} />
      </dl>
      </OpsArea>
      <FunnelSection rows={funnel} />
      <ChurnMeasurementSection report={churn} />
    </div>
  );
}
