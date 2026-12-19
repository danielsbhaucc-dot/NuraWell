/** Shapes and labels for churn_measurement (migration 000279). Pure, no I/O. */

export const CHURN_REPORT_DAYS = 60;

export type ChurnTouchRow = {
  touch: string;
  sent: number;
  matured_3d: number;
  returned_3d: number;
  matured_7d: number;
  returned_7d: number;
};

export type ChurnReport = {
  days: number;
  by_touch: ChurnTouchRow[];
  reactivation: { went_inactive: number; reactivated: number; reactivated_7d: number; by_status: Record<string, { went: number; back: number }> };
  survey: { sent: number; answered: number; by_reason: Record<string, number> };
  status_now: Record<string, number>;
};

const TOUCH_HE: Record<string, string> = {
  'move:open_door': 'דלת פתוחה (יום 3)',
  'move:mini_task': 'משימה קטנה (יום 4)',
  'move:fresh_start': 'התחלה חדשה (יום 5)',
  'move:identity': 'זהות (יום 7)',
  'move:withdrawing': 'נסיגה (יום 8)',
  'move:quiet_presence': 'נוכחות שקטה (ימים 9–13)',
  'move:breakup': 'פרידה (יום 10)',
  'move:breakup_survey': 'פרידה + סקר עזיבה (יום 10)',
  'move:welcome_back': 'ברוך שובך',
  'passive:soft': 'פנייה שקטה (14+)',
  'passive:value': 'טיפ (14+)',
  'passive:trigger': 'אירוע מיוחד (14+)',
};

export function churnTouchLabel(code: string): string {
  return TOUCH_HE[code] ?? code;
}

/** "40%" or "—" when nothing has matured yet */
export function pct(part: number, whole: number): string {
  if (!whole || whole <= 0) return '—';
  return `${Math.round((part / whole) * 100)}%`;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function parseChurnReport(raw: unknown): ChurnReport {
  const r = obj(raw);
  const re = obj(r.reactivation);
  const sv = obj(r.survey);
  return {
    days: num(r.days),
    by_touch: (Array.isArray(r.by_touch) ? r.by_touch : []).map((x) => {
      const row = obj(x);
      return {
        touch: String(row.touch ?? ''),
        sent: num(row.sent),
        matured_3d: num(row.matured_3d),
        returned_3d: num(row.returned_3d),
        matured_7d: num(row.matured_7d),
        returned_7d: num(row.returned_7d),
      };
    }),
    reactivation: {
      went_inactive: num(re.went_inactive),
      reactivated: num(re.reactivated),
      reactivated_7d: num(re.reactivated_7d),
      by_status: Object.fromEntries(
        Object.entries(obj(re.by_status)).map(([k, v]) => [k, { went: num(obj(v).went), back: num(obj(v).back) }])
      ),
    },
    survey: {
      sent: num(sv.sent),
      answered: num(sv.answered),
      by_reason: Object.fromEntries(Object.entries(obj(sv.by_reason)).map(([k, v]) => [k, num(v)])),
    },
    status_now: Object.fromEntries(Object.entries(obj(r.status_now)).map(([k, v]) => [k, num(v)])),
  };
}
