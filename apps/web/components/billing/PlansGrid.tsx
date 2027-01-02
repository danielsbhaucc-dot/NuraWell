'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button, buttonClass } from '@/components/ui';
import {
  EXTRA_MINUTES,
  FREE_PLAN_LINES,
  LAUNCH_DISCOUNT,
  MOBILE_FEATURED,
  SOLD_PLANS,
  TRIAL,
  maxAnnualSavePercent,
  planPrice,
  purchaseHref,
  trialEnabled,
  type PlanId,
  type PlanInterval,
} from '@/lib/billing/plans';

type WaitState = 'idle' | 'sending' | 'joined' | 'failed';

/**
 * Pricing cards for the sold plans of the unified catalog (lib/billing/catalog.ts); the feature lines are the
 * plan's entitlements. No payment provider is connected: when the parent purchase page is configured a card
 * links to it with `?plan=` (basic|phone); otherwise the button says "בקרוב" and a signed-in member can join
 * the waitlist (POST /api/v1/billing/waitlist). A member with a live subscription gets "manage" instead.
 */
export function PlansGrid({ purchaseBase, hasActiveSubscription = false, signedIn = false }: { purchaseBase: string | null; hasActiveSubscription?: boolean; signedIn?: boolean }) {
  const [interval, setInterval] = useState<PlanInterval>('monthly');
  const [wait, setWait] = useState<Partial<Record<PlanId, WaitState>>>({});
  const maxSave = maxAnnualSavePercent();
  const trialOn = trialEnabled(TRIAL);
  const joinWaitlist = async (plan: PlanId) => {
    setWait((w) => ({ ...w, [plan]: 'sending' }));
    try {
      const res = await fetch('/api/v1/billing/waitlist', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, interval }),
      });
      setWait((w) => ({ ...w, [plan]: res.ok ? 'joined' : 'failed' }));
    } catch {
      setWait((w) => ({ ...w, [plan]: 'failed' }));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {LAUNCH_DISCOUNT.percentOff > 0 ? (
        <p className="self-center rounded-full border border-primary-400/30 bg-primary-400/10 px-4 py-1.5 text-center text-sm font-bold text-primary-200">
          מחיר השקה: {LAUNCH_DISCOUNT.percentOff}% הנחה ל-{LAUNCH_DISCOUNT.months} החודשים הראשונים
        </p>
      ) : null}
      {trialOn ? (
        <p data-testid="trial-line" className="self-center text-center text-sm font-bold text-accent-200">
          {TRIAL.days} ימי ניסיון בחינם, בלי חיוב עד סוף הניסיון
        </p>
      ) : null}
      <div role="radiogroup" aria-label="תדירות חיוב" className="flex gap-1 self-center rounded-full border border-on-dark/10 bg-forest-950/50 p-1 backdrop-blur-xl">
        {(['monthly', 'annual'] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={interval === i}
            onClick={() => setInterval(i)}
            className={`min-h-10 rounded-full px-4 text-sm font-semibold ${interval === i ? 'bg-linear-to-br from-accent-300 to-accent-500 text-forest-950 shadow-btn' : 'text-on-dark-soft hover:text-on-dark'}`}
          >
            {i === 'monthly' ? 'חודשי' : `שנתי · עד ${maxSave}% חיסכון`}
          </button>
        ))}
      </div>

      {interval === 'annual' ? (
        <p data-testid="annual-note" className="self-center text-center text-sm text-on-dark-soft">
          בשלב זה הרכישה היא חודשית בלבד. תשלום שנתי יתווסף בהמשך.
        </p>
      ) : null}
      <div className={`grid grid-cols-1 gap-4 md:items-stretch ${SOLD_PLANS.length === 2 ? 'md:mx-auto md:w-full md:max-w-3xl md:grid-cols-2' : 'md:grid-cols-3'}`}>
        {SOLD_PLANS.map((p) => {
          const pr = planPrice(p, interval);
          const featured = !!p.highlighted;
          const href = purchaseHref(purchaseBase, p.id);
          const cta = buttonClass(featured ? 'amber' : 'secondary', 'md', 'mt-2 h-auto min-h-12 w-full rounded-2xl py-2 text-center whitespace-normal');
          return (
            <section
              key={p.id}
              aria-label={p.name}
              data-plan={p.id}
              className={`relative flex min-w-0 flex-col gap-3 rounded-[28px] p-5 backdrop-blur-xl [overflow-wrap:anywhere] sm:p-6 ${p.id === MOBILE_FEATURED ? 'order-first md:order-none' : ''} ${
                featured ? 'border border-accent-300/55 bg-linear-to-b from-forest-700/80 to-forest-900/85 shadow-[inset_0_1px_0_rgba(207,233,220,0.1),0_40px_80px_-40px_rgba(243,164,59,0.45)] md:-my-3 md:py-8' : 'border border-on-dark/10 bg-forest-900/60 shadow-[inset_0_1px_0_rgba(207,233,220,0.07),0_30px_60px_-40px_rgba(0,0,0,0.8)]'
              }`}
            >
              {p.badge ? (
                <span className="absolute -top-3 start-5 rounded-full bg-linear-to-br from-accent-300 to-accent-500 px-3 py-1 text-xs font-black text-forest-950 shadow-btn">{p.badge}</span>
              ) : null}
              <h2 className="text-xl font-black text-on-dark">{p.name}</h2>
              <p className="text-sm text-on-dark-soft">{p.tagline}</p>
              <div className="flex flex-wrap items-baseline gap-2">
                {pr.launch != null ? (
                  <>
                    <span className="text-4xl font-black text-on-dark">₪{pr.launch}</span>
                    <s className="text-base text-on-dark-soft/80">₪{pr.full}</s>
                    <span className="text-sm text-on-dark-soft">לחודש</span>
                  </>
                ) : pr.per === 'year' && pr.monthlyYearTotal != null ? (
                  <>
                    <span className="text-4xl font-black text-on-dark">₪{pr.full}</span>
                    <s className="text-base text-on-dark-soft/80">₪{pr.monthlyYearTotal}</s>
                    <span className="text-sm text-on-dark-soft">לשנה (≈₪{pr.monthlyEquivalent} לחודש)</span>
                  </>
                ) : (
                  <>
                    <span className="text-4xl font-black text-on-dark">₪{pr.full}</span>
                    <span className="text-sm text-on-dark-soft">לחודש</span>
                  </>
                )}
              </div>
              {pr.launch != null ? (
                <p className="text-xs text-on-dark-soft">
                  ל-{LAUNCH_DISCOUNT.months} החודשים הראשונים, אחר כך ₪{pr.full} לחודש
                </p>
              ) : null}
              {pr.savePercent != null ? (
                <p className="text-xs font-semibold text-primary-300">חיסכון של {pr.savePercent}% לעומת תשלום חודשי</p>
              ) : null}
              <ul className="flex flex-1 flex-col gap-1.5 text-sm text-on-dark">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <span aria-hidden className="text-accent-300">
                      ✓
                    </span>
                    {f}
                  </li>
                ))}
              </ul>
              {hasActiveSubscription ? (
                <Link href="/settings/subscription" className={cta} data-testid="plan-manage">
                  יש לך מנוי פעיל · ניהול המנוי
                </Link>
              ) : href ? (
                <a href={href} className={cta} data-testid="plan-buy">
                  {`בחירה ב${p.name}`}
                </a>
              ) : signedIn ? (
                <>
                  <Button
                    type="button"
                    variant={featured ? 'amber' : 'secondary'}
                    size="md"
                    className="mt-2 h-auto min-h-12 w-full rounded-2xl py-2 text-center whitespace-normal"
                    loading={wait[p.id] === 'sending'}
                    data-testid="plan-waitlist"
                    disabled={wait[p.id] === 'sending' || wait[p.id] === 'joined'}
                    aria-describedby={`wait-${p.id}`}
                    onClick={() => void joinWaitlist(p.id)}
                  >
                    {wait[p.id] === 'joined' ? 'הבקשה נרשמה ✓' : 'בקרוב · לקבל עדכון כשייפתח'}
                  </Button>
                  <p id={`wait-${p.id}`} role="status" aria-live="polite" className="min-h-5 text-center text-xs text-on-dark-soft">
                    {wait[p.id] === 'joined' ? 'נעדכן ברגע שהרכישה תיפתח.' : wait[p.id] === 'failed' ? 'לא הצלחנו לרשום עכשיו. אפשר לנסות שוב.' : 'הרכישה עוד לא פתוחה, בלי חיוב.'}
                  </p>
                </>
              ) : (
                <span aria-disabled="true" className={`${cta} cursor-not-allowed opacity-80`} data-testid="plan-unavailable">
                  בקרוב
                </span>
              )}
            </section>
          );
        })}
      </div>

      <section aria-label="בלי מנוי" data-testid="free-plan" className="mx-auto flex w-full max-w-3xl flex-col gap-2 rounded-3xl border border-on-dark/10 bg-forest-900/60 p-5">
        <h2 className="text-base font-black text-on-dark">בלי מנוי</h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-on-dark-soft">
          {FREE_PLAN_LINES.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </section>

      <p className="text-center text-sm text-on-dark-soft">
        דקות שיחה נוספות: {EXTRA_MINUTES.minutes} דקות ב-₪{EXTRA_MINUTES.priceIls}
        {EXTRA_MINUTES.comingSoon ? ' (בקרוב)' : ''} · המחירים כוללים מע״מ · אלמוג ב-WhatsApp בקרוב · במסלולים בתשלום חלה מדיניות שימוש הוגן בצ׳אט
      </p>
    </div>
  );
}
