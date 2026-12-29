'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from './Button';
import { cn } from './cn';

/** The way so far, the stop where it broke, and the way that is still there. Drawn from the top edge of the page. */
function BrokenPath() {
  return (
    <svg aria-hidden viewBox="0 0 320 300" className="mx-auto h-auto w-full max-w-md" fill="none" strokeLinecap="round" strokeWidth="4">
      <path d="M214 0C214 40 262 44 262 84S150 124 132 160" className="stroke-on-dark-cream" />
      <path d="M112 208C100 244 190 236 206 300" className="stroke-on-dark-cream/40" strokeDasharray="2 12" />
      <circle cx="262" cy="84" r="20" className="fill-on-dark-cream" />
      <path d="m253 84 6 7 12-13" className="stroke-header-from" />
      <circle cx="122" cy="184" r="40" className="fill-accent-300/15 motion-safe:animate-pulse" />
      <circle cx="122" cy="184" r="24" className="fill-header-from stroke-accent-300" />
      <path d="M122 174v11M122 194h.01" className="stroke-accent-300" />
    </svg>
  );
}

/** A whole page that failed to load: fills the page, says what happened, and gives two ways on. For a list or a panel inside a page use ErrorState. */
export function ErrorPage({
  title = 'העמוד לא נטען',
  description = 'זו תקלה אצלנו. מה שכבר שמרת לא נמחק. אפשר לנסות שוב עכשיו, ואם זה חוזר, לנסות עוד כמה דקות.',
  onRetry,
  homeHref = '/',
  insideMemberShell = false,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  homeHref?: string;
  /** Under the member header and above the bottom bar: cancels the space the shell keeps for them, so the colour reaches both. */
  insideMemberShell?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // The failure may have been on the server: ask it for the page again, do not only redraw the old answer.
  const retry = () => start(() => { router.refresh(); onRetry?.(); });

  return (
    <div dir="rtl" className={cn('@container flex min-h-dvh flex-col bg-header-from text-on-dark-cream', insideMemberShell && '-mb-44 -mt-16 pb-24 pt-16')}>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col @3xl:flex-row-reverse @3xl:gap-12 @3xl:px-8">
        <div className="@3xl:flex-1"><BrokenPath /></div>
        <section role="alert" className="px-6 pb-8 pt-2 @3xl:flex-1 @3xl:self-center @3xl:p-0">
          <h1 className="font-display text-2xl font-semibold leading-tight">{title}</h1>
          <p className="mt-3 max-w-md text-base leading-relaxed">{description}</p>
          <div className="mt-8 flex max-w-md flex-wrap gap-3">
            {onRetry ? <Button variant="amber" size="lg" loading={pending} onClick={retry} className="flex-auto font-semibold">לנסות שוב</Button> : null}
            {/* a full page load on purpose: it also clears a broken or outdated client */}
            <a href={homeHref} className="inline-flex min-h-12 flex-auto items-center justify-center rounded-2xl border border-on-dark-cream/50 px-6 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-dark-cream">לדף הבית</a>
          </div>
        </section>
      </div>
    </div>
  );
}
