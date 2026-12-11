import { ensureOpsAdminServer } from '@/lib/auth/ensure-ops-admin-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildBusinessMetrics } from '@/lib/admin/business-metrics';
import { Card } from '@/components/ui';
import { funnelTotals, type FunnelDay } from '@/lib/monitoring/funnel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'מדדים עסקיים' };

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <Card className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-primary-700">{label}</span>
      <span className="text-2xl font-black text-primary-900">{value}</span>
      {hint ? <span className="text-xs text-primary-800/70">{hint}</span> : null}
    </Card>
  );
}

const FUNNEL_DAYS = 30;

/** Signup funnel (migration 000274): anonymous page-view counters + sign-up cohorts, counts only. */
async function loadFunnel(): Promise<FunnelDay[] | null> {
  const { data, error } = await createAdminClient().rpc('funnel_report', { p_days: FUNNEL_DAYS });
  if (error) {
    console.error('[ops/business] funnel_report', error.message);
    return null;
  }
  return (data ?? []) as FunnelDay[];
}

function FunnelSection({ rows }: { rows: FunnelDay[] | null }) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-black text-primary-900">משפך הרשמה · {FUNNEL_DAYS} ימים</h2>
      {rows === null ? (
        <p className="text-sm text-primary-800">המשפך עדיין לא זמין (צריך להחיל את מיגרציה 000274).</p>
      ) : (
        <>
          <table className="w-full text-sm">
            <caption className="sr-only">משפך הרשמה: מספרים ואחוז מעבר מהשלב הקודם</caption>
            <thead>
              <tr className="text-start text-xs text-primary-800">
                <th scope="col" className="py-2 text-start font-semibold">שלב</th>
                <th scope="col" className="py-2 text-start font-semibold">מספר</th>
                <th scope="col" className="py-2 text-start font-semibold">מהשלב הקודם</th>
              </tr>
            </thead>
            <tbody>
              {funnelTotals(rows).map((s) => (
                <tr key={s.key} className="border-t border-ink-200">
                  <th scope="row" className="py-2 text-start font-semibold text-primary-900">{s.label}</th>
                  <td className="py-2 font-black tabular-nums text-primary-900">{s.total.toLocaleString('he-IL')}</td>
                  <td className="py-2 tabular-nums text-primary-800">{s.fromPrev === null ? '—' : `${s.fromPrev}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-primary-800">
            כניסות לדפים נספרות בלי עוגיות ובלי מזהים. משם והלאה הספירה היא לפי יום ההרשמה: מי שנרשמו בתקופה, וכמה מהם התקדמו
            לכל שלב. &quot;חזרו אחרי 7 ימים&quot; נספר רק להרשמות בנות שבוע ומעלה. ללא מנהלים וחשבונות בדיקה.
          </p>
        </>
      )}
    </Card>
  );
}

/** Admin business dashboard — real users only (admin + test accounts excluded). */
export default async function OpsBusinessPage() {
  await ensureOpsAdminServer();
  const [m, funnel] = await Promise.all([buildBusinessMetrics(createAdminClient()), loadFunnel()]);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="px-1 font-display text-[1.75rem] font-black leading-tight tracking-tight text-ink">מדדים עסקיים</h1>
      <p className="text-sm text-primary-800/80">משתמשים אמיתיים בלבד (ללא מנהלים וחשבונות בדיקה) · חלון {m.windowDays} ימים</p>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="משתמשים" value={m.realUsers} hint={`${m.newUsers} חדשים · ${m.onboarded} השלימו קליטה`} />
        <Stat label="פעילים 7 ימים" value={m.active7d} hint={`${m.active30d} פעילים ב-30 ימים`} />
        <Stat label="MRR" value={`₪${m.mrrIls}`} hint={`ARR ₪${m.arrIls}`} />
        <Stat label="מנויים" value={m.subscribersByTier.premium + m.subscribersByTier.pro} hint={`פרימיום ${m.subscribersByTier.premium} · פרו ${m.subscribersByTier.pro} · חינם ${m.subscribersByTier.free}`} />
        <Stat label="בניסיון" value={m.trialing} hint={`${m.trialConversions} המירו לתשלום`} />
        <Stat label="נטישה (30 יום)" value={`${m.churnRatePct}%`} hint={`${m.churned30d} ביטולים`} />
        <Stat label="עלות AI למשתמש" value={`$${m.aiCostUsdPerUser}`} hint={`$${m.aiCostUsdPerActiveUser} למשתמש פעיל · סה״כ $${m.aiCostUsdTotal}`} />
        <Stat label="מעורבות" value={m.engagementStatus.active ?? 0} hint={Object.entries(m.engagementStatus).map(([k, v]) => `${k}: ${v}`).join(' · ')} />
      </section>
      <FunnelSection rows={funnel} />
    </div>
  );
}
