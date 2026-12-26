'use client';

/**
 * GenerateSummaryButton — כפתור "צור סיכום עכשיו" לרמה מסוימת.
 *
 * זה client component שמדבר עם POST /api/summaries/generate.
 * אימות עובר אוטומטית דרך עוגיות ה-session (createSupabaseForApiRoute קורא
 * אותן ב-route). אין צורך לשלוח Authorization header ידנית.
 *
 * UX:
 *   • Idle    → צבע tone לפי הסוג + label "+ צור סיכום <יומי/שבועי/...>"
 *   • Loading → spinner + "מכין סיכום…" (8-30s כי ה-LLM עובד)
 *   • Done    → toast הצלחה + onGenerated callback (לרענון נתונים)
 *   • Error   → toast שגיאה + הכפתור חוזר ל-Idle.
 *
 * Cascade hint: לחיצה על "צור סיכום שנתי" כשאין מתחת כלום עשויה לקחת
 * הרבה זמן (LLM פר רמה תחתונה). UI מציג רק spinner — אין eta מדויק.
 */

import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SummaryType } from '@/lib/module-api/notifications/lib-notifications-summaries-period-keys';
import { TYPE_COLORS, formatPeriodShortHe } from './SummaryCard';

const TYPE_LABEL_HE: Record<SummaryType, string> = {
  daily: 'יומי',
  weekly: 'שבועי',
  monthly: 'חודשי',
  quarterly: 'רבעוני',
  semi_annual: 'חצי-שנתי',
  annual: 'שנתי',
};

interface GenerateSummaryButtonProps {
  userId: string;
  type: SummaryType;
  periodKey: string;
  /** בתוך כרטיס מקופל: משטח שקוע במקום כרטיס, כדי שלא תהיה קופסה באותו צבע בתוך קופסה. */
  nested?: boolean;
  /** Called when the API responds OK. Used by parent to show a toast + refresh. */
  onSuccess?: (insight: string) => void;
  /** Called when the API responds with an error. */
  onError?: (message: string) => void;
}

export function GenerateSummaryButton({
  userId,
  type,
  periodKey,
  nested = false,
  onSuccess,
  onError,
}: GenerateSummaryButtonProps) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const colors = TYPE_COLORS[type];
  const Icon = colors.icon;
  const period = formatPeriodShortHe(type, periodKey);

  async function handleClick() {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch('/api/summaries/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, type, periodKey }),
        // session cookie מתווסף אוטומטית ע"י הדפדפן.
        credentials: 'same-origin',
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        summary?: { ai_insight?: string };
      };

      if (!res.ok || json.ok !== true) {
        const msg = json.error ?? `שגיאה (${res.status})`;
        onError?.(msg);
        return;
      }

      onSuccess?.(json.summary?.ai_insight ?? '');
      // רענון Server Component כדי שהסיכום החדש יופיע ברשימה.
      router.refresh();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'תקלת רשת');
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      aria-busy={loading}
      aria-label={`הכנת סיכום ${TYPE_LABEL_HE[type]}, ${period}`}
      className={`flex w-full flex-col gap-4 rounded-[22px] text-start transition active:scale-[0.98]
        disabled:cursor-progress disabled:opacity-70 ${nested ? 'member-well p-3' : 'member-card p-4'}`}
    >
      <span className="flex items-center gap-3">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-2xl text-on-dark ${colors.accent}`} aria-hidden>
          <Icon className="size-5" strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block whitespace-nowrap font-display text-base font-black leading-tight text-primary-950">{TYPE_LABEL_HE[type]}</span>
          <span className="mt-1 block text-xs font-semibold leading-tight text-ink-soft">{period}</span>
        </span>
      </span>

      <span
        className={`flex min-h-11 items-center justify-center gap-2 rounded-2xl text-sm font-bold ${colors.text} ${nested ? 'member-card' : 'member-well'}`}
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden />
            מכין סיכום…
          </>
        ) : (
          'הכנת סיכום'
        )}
      </span>
    </button>
  );
}
