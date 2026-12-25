import { partOfDayInIsrael } from '@/lib/module-api/agent/lib-ai-momentum-psychology';

/** Same wallpaper and card shapes as home, so the page fills in instead of switching colours. */
export default function HomeLoading() {
  return (
    <div className="home-scene -mt-16 min-h-dvh pt-16" data-daypart={partOfDayInIsrael()} aria-busy="true" aria-label="טוען את הבית">
      <div className="flex min-h-16 items-center justify-between gap-4 px-5 pt-5">
        <span className="h-7 w-44 animate-pulse rounded-full bg-ink-100 motion-reduce:animate-none" />
        <span className="size-16 shrink-0 animate-pulse rounded-full bg-ink-100 motion-reduce:animate-none" />
      </div>
      <div className="mx-auto max-w-lg space-y-3 px-4 pb-8 pt-5">
        {['h-20', 'h-60', 'h-20', 'h-20', 'h-36'].map((h, i) => (
          <div key={i} className={`hs-card animate-pulse motion-reduce:animate-none ${h}`} />
        ))}
      </div>
    </div>
  );
}
