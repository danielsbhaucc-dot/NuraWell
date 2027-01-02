import type { LucideIcon } from 'lucide-react';

/** מספר אחד עם שם קצר, בשורה אחת כדי לא לתפוס גובה. */
export function StatTile({ icon: Icon, iconBg, iconColor, value, label }: { icon: LucideIcon; iconBg: string; iconColor: string; value: React.ReactNode; label: string }) {
  return (
    <div className="progress-glass-stat flex h-full items-center gap-3 rounded-[22px] p-3 text-start">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-2xl" style={{ background: iconBg }}>
        <Icon className="size-5" strokeWidth={2.2} style={{ color: iconColor }} />
      </span>
      <span className="min-w-0">
        <span className="block text-xl font-black leading-none text-ink tabular-nums">{value}</span>
        <span className="mt-1 block text-xs font-semibold leading-tight text-ink-soft">{label}</span>
      </span>
    </div>
  );
}
