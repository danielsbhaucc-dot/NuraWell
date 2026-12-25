import Link from 'next/link';
import { ChevronDown } from 'lucide-react';

import type { SosMemorySnippet, SosRecentEvent } from '../../lib/ai/guardian/sos-memory';

export type SosContextPayload = { memory: SosMemorySnippet[]; recent_events: SosRecentEvent[] };

/**
 * "What works for you" on /home: only steps this person marked as helpful. Data arrives with the page (RSC).
 * Unanswered moments are not listed here, SosCheckIn asks about them.
 */
export function SosMemoryCard({ initial }: { initial?: SosContextPayload | null }) {
  const helped = (initial?.memory ?? []).filter((m) => m.outcome === 'helped' || m.outcome === 'resolved').slice(0, 4);
  if (!helped.length) return null;

  return (
    <details dir="rtl" className="hs-card group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
        <span className="font-display text-base font-extrabold">מה עוזר לך ברגע קשה</span>
        <ChevronDown className="size-5 shrink-0 text-ink-faint transition group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <ul className="divide-y divide-hairline px-5">
        {helped.map((m) => (
          <li key={`${m.strategy}-${m.created_at}`} className="py-3">
            <p className="text-base leading-snug">{m.strategy}</p>
            {m.task_title ? <p className="mt-0.5 text-sm text-ink-soft">{m.task_title}</p> : null}
          </li>
        ))}
      </ul>
      <Link href="/settings/sos-moments" className="mx-5 flex min-h-12 items-center border-t border-hairline text-sm font-bold text-(--hs-teal)">כל הרגעים</Link>
    </details>
  );
}
