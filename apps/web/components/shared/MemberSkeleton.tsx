import { cn } from '../ui/cn';
import { MemberPage } from './MemberPage';

function Bar({ className }: { className?: string }) {
  return <div className={cn('h-3 rounded-full bg-primary-900/12', className)} />;
}

/** שלד של כרטיסים בזמן טעינה: אותה צורה ואותו גובה בערך, כדי שהמסך לא יקפוץ. */
export function CardsSkeleton({ count = 3, label = 'טוען' }: { count?: number; label?: string }) {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden className="member-card flex animate-pulse items-start gap-3 rounded-[22px] p-4 motion-reduce:animate-none">
          <div className="size-11 shrink-0 rounded-2xl bg-primary-900/12" />
          <div className="flex-1 space-y-3 pt-1">
            <Bar className="h-4 w-2/3" />
            <Bar className="w-full" />
            <Bar className="w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** שלד של מסך שלם: כותרת, לשוניות וכרטיסים, כמו במסכים עצמם. */
export function MemberPageSkeleton() {
  return (
    <MemberPage>
      <div aria-hidden className="member-hero flex items-start gap-3 rounded-[28px] p-5">
        <div className="hero-glass size-12 shrink-0 rounded-2xl" />
        <div className="flex-1 animate-pulse space-y-3 pt-1 motion-reduce:animate-none">
          <div className="h-6 w-1/2 rounded-full bg-on-dark/25" />
          <div className="h-3 w-full rounded-full bg-on-dark/20" />
          <div className="h-3 w-2/3 rounded-full bg-on-dark/20" />
        </div>
      </div>
      <div aria-hidden className="member-well h-14 rounded-[22px]" />
      <CardsSkeleton label="טוען את המסך" />
    </MemberPage>
  );
}
