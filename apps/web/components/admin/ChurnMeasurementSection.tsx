import { Card } from '@/components/ui';
import { OpsArea } from '@/components/admin/OpsArea';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  CHURN_REPORT_DAYS,
  churnTouchLabel,
  pct,
  parseChurnReport,
  type ChurnReport,
} from '@/lib/admin/churn-measurement';

/** churn_measurement (migration 000279): counts only, real users only. */
export async function loadChurnReport(): Promise<ChurnReport | null> {
  const { data, error } = await createAdminClient().rpc('churn_measurement', { p_days: CHURN_REPORT_DAYS });
  if (error) {
    console.error('[ops/business] churn_measurement', error.message);
    return null;
  }
  return parseChurnReport(data);
}

const STATUS_HE: Record<string, string> = {
  active: 'פעילים',
  slipping: 'מתחילים להתרחק',
  at_risk: 'בסיכון',
  dormant: 'רדומים',
  churned: 'נטשו',
  unknown: 'עוד לא חושב',
};

const REASON_HE: Record<string, string> = {
  too_busy: 'אין זמן',
  too_hard: 'קשה מדי',
  no_results: 'אין תוצאות',
  personal: 'סיבה אישית',
  other: 'אחר',
};

export function ChurnMeasurementSection({ report }: { report: ChurnReport | null }) {
  return (
    <OpsArea title={`חזרה מנטישה, ${CHURN_REPORT_DAYS} ימים`}>
    <Card className="flex flex-col gap-3">
      {report === null ? (
        <p className="text-sm text-primary-800">המדידה לא זמינה כרגע. ייתכן שעדיין חסר עדכון למסד הנתונים.</p>
      ) : (
        <>
          <p className="text-sm text-primary-900">
            <span className="font-black tabular-nums">{report.reactivation.reactivated}</span> מתוך{' '}
            <span className="font-black tabular-nums">{report.reactivation.went_inactive}</span> משתמשים שהתרחקו חזרו להיות פעילים (
            {pct(report.reactivation.reactivated_7d, report.reactivation.went_inactive)} תוך 7 ימים).
          </p>

          <table className="w-full text-sm">
            <caption className="sr-only">כל סוג פנייה: כמה נשלחו, וכמה מהמשתמשים חזרו לפעילות אמיתית אחריה</caption>
            <thead>
              <tr className="text-start text-xs text-primary-800">
                <th scope="col" className="py-2 text-start font-semibold">פנייה</th>
                <th scope="col" className="py-2 ps-3 text-start font-semibold">נשלחו</th>
                <th scope="col" className="py-2 ps-3 text-start font-semibold">חזרו תוך 3 ימים</th>
                <th scope="col" className="py-2 ps-3 text-start font-semibold">חזרו תוך 7 ימים</th>
              </tr>
            </thead>
            <tbody>
              {report.by_touch.length === 0 ? (
                <tr className="border-t border-ink-200">
                  <td colSpan={4} className="py-2 text-primary-800">עוד לא נשלחו פניות חזרה בתקופה.</td>
                </tr>
              ) : (
                report.by_touch.map((t) => (
                  <tr key={t.touch} className="border-t border-ink-200">
                    <th scope="row" className="py-2 text-start font-semibold text-primary-900">{churnTouchLabel(t.touch)}</th>
                    <td className="py-2 ps-3 font-black tabular-nums text-primary-900">{t.sent}</td>
                    <td className="py-2 ps-3 tabular-nums text-primary-800">{pct(t.returned_3d, t.matured_3d)}</td>
                    <td className="py-2 ps-3 tabular-nums text-primary-800">{pct(t.returned_7d, t.matured_7d)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <details className="text-sm text-primary-900">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">סקר עזיבה ומצב נוכחי</summary>
            <p className="py-1">
              סקר עזיבה: נשלח {report.survey.sent}, נענה {report.survey.answered} ({pct(report.survey.answered, report.survey.sent)})
              {Object.keys(report.survey.by_reason).length
                ? ` · ${Object.entries(report.survey.by_reason)
                    .map(([k, v]) => `${REASON_HE[k] ?? k}: ${v}`)
                    .join(' · ')}`
                : ''}
            </p>
            <p className="py-1">
              עכשיו:{' '}
              {Object.entries(report.status_now)
                .map(([k, v]) => `${STATUS_HE[k] ?? k} ${v}`)
                .join(' · ')}
            </p>
          </details>

          <p className="text-xs text-primary-800">
            &quot;חזרו&quot; = כתבו לאלמוג או סימנו משימה אחרי הפנייה. האחוז נספר רק לפניות שעבר עליהן החלון כולו (3 או 7 ימים), ולכן
            פניות מהימים האחרונים עוד לא נכנסות. ללא מנהלים וחשבונות בדיקה. זו קורלציה, לא הוכחה שהפנייה החזירה את המשתמש.
          </p>
        </>
      )}
    </Card>
    </OpsArea>
  );
}
