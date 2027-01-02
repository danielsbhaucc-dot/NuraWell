import { Card } from '@/components/ui';
import { OpsArea } from '@/components/admin/OpsArea';
import { createAdminClient } from '@/lib/supabase/admin';
import { funnelTotals, type FunnelDay } from '@/lib/monitoring/funnel';

const FUNNEL_DAYS = 30;

/** Signup funnel (migration 000274): anonymous page-view counters + sign-up cohorts, counts only. */
export async function loadFunnel(): Promise<FunnelDay[] | null> {
  const { data, error } = await createAdminClient().rpc('funnel_report', { p_days: FUNNEL_DAYS });
  if (error) {
    console.error('[ops/business] funnel_report', error.message);
    return null;
  }
  return (data ?? []) as FunnelDay[];
}

export function FunnelSection({ rows }: { rows: FunnelDay[] | null }) {
  return (
    <OpsArea title={`משפך הרשמה, ${FUNNEL_DAYS} ימים`}>
    <Card className="flex flex-col gap-3">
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
    </OpsArea>
  );
}
