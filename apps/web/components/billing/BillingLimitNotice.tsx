import Link from 'next/link';
import { buttonClass } from '@/components/ui';
import { parsePlanLimit, type PlanLimitBody } from '@/lib/billing/plan-limit';

/**
 * Friendly notice when the chat answers 402 `plan_limit` (daily messages or monthly AI cap reached), with an
 * upgrade button to /pricing. Pass the chat error as-is (Error whose message is the response body, the parsed
 * JSON, or a string): renders nothing for any other error, so the caller can keep its generic error UI.
 *
 *   <BillingLimitNotice error={error} />   // and show the generic error only when !isPlanLimitError(error)
 */
export function BillingLimitNotice({ error, className = '' }: { error: unknown; className?: string }) {
  const info: PlanLimitBody | null = parsePlanLimit(error);
  if (!info) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="billing-limit-notice"
      data-reason={info.reason}
      dir="rtl"
      className={`flex flex-col gap-3 rounded-[22px] border border-accent-300/40 bg-forest-900/85 px-4 py-3.5 text-start ${className}`}
    >
      <p className="text-sm font-bold text-accent-200">{info.reason === 'daily_limit' ? 'נגמרו ההודעות להיום' : 'הגענו לתקרת השימוש החודשית'}</p>
      <p className="text-[13px] leading-relaxed text-on-dark">{info.message}</p>
      <Link href={info.upgrade_url} className={buttonClass('amber', 'md', 'min-h-11 w-full rounded-2xl text-center')} data-testid="billing-limit-upgrade">
        לצפייה במסלולים
      </Link>
    </div>
  );
}

/** True when the chat error is a 402 plan_limit (so the generic error message should not also show). */
export function isPlanLimitError(error: unknown): boolean {
  return parsePlanLimit(error) != null;
}
