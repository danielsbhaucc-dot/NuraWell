import { cn } from '../ui/cn';
import { PageBackButton } from './PageBackButton';

/** מעטפת אחידה למסכי החבר/ה: אותו רקע, אותם שוליים ואותם מרווחים כמו בעמוד הבית. */
export function MemberPage({ children, className = 'space-y-6' }: { children: React.ReactNode; className?: string }) {
  return (
    <div dir="rtl" className="member-sheet -mt-16 px-4 pb-10 pt-20">
      <div className={cn('mx-auto w-full max-w-lg', className)}>{children}</div>
    </div>
  );
}

/** כותרת אחידה למסך בלי הירו משלו: כפתור חזרה, כותרת ראשית אחת ומשפט הסבר. */
export function MemberPageHeader({
  title,
  subtitle,
  icon,
  back,
  corner,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  back?: { href: string; label: string; ariaLabel?: string };
  /** כפתור קטן בפינה הנגדית לכותרת */
  corner?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="member-hero relative overflow-hidden rounded-[28px] p-5 text-start text-on-dark">
      {back ? (
        <div className="mb-4">
          <PageBackButton {...back} />
        </div>
      ) : null}
      <div className="flex items-start gap-3">
        {icon ? (
          <span aria-hidden className="hero-glass flex size-12 shrink-0 items-center justify-center rounded-2xl">
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-black leading-tight">{title}</h1>
          {subtitle ? <p className="mt-1.5 text-sm font-medium leading-relaxed">{subtitle}</p> : null}
        </div>
        {corner}
      </div>
      {children}
    </header>
  );
}
