'use client';
/** Shared iOS-style frosted-glass primitives for Ops logs (activity + errors).
 *  Perf: only top-level surfaces (Glass, Sheet) use backdrop-blur; rows inside never do. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, Clock, Cpu, LogIn, Mail, MonitorSmartphone, Search, Send, ShieldAlert, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/cn';

export type Status = 'success' | 'failed' | 'warning' | 'pending' | 'security' | 'info';

export const STATUS: Record<Status, { label: string; dot: string; text: string; stripe: string; glow: string }> = {
  success: { label: 'הצליח', dot: 'bg-ok', text: 'text-ok-ink', stripe: 'bg-ok/70', glow: '' },
  failed: { label: 'נכשל', dot: 'bg-coral-500', text: 'text-coral-800', stripe: 'bg-linear-to-b from-coral-500 to-coral-600', glow: 'shadow-float ring-1 ring-coral-400/30' },
  warning: { label: 'אזהרה', dot: 'bg-accent-500', text: 'text-accent-800', stripe: 'bg-linear-to-b from-accent-400 to-accent-500', glow: 'ring-1 ring-accent-400/30' },
  pending: { label: 'ממתין', dot: 'bg-secondary-500', text: 'text-secondary-800', stripe: 'bg-secondary-400/80', glow: '' },
  security: { label: 'אבטחה', dot: 'bg-iris-500', text: 'text-iris-700', stripe: 'bg-linear-to-b from-iris-500 to-iris-500', glow: 'ring-1 ring-iris-400/30' },
  info: { label: 'מידע', dot: 'bg-ink-400', text: 'text-ink-600', stripe: '', glow: '' },
};

/** Status accent stripe on the inline-start edge. Only rendered for statuses that need attention (or when forced). */
export function Stripe({ status, all }: { status: Status; all?: boolean }) {
  const show = all ? STATUS[status].stripe : (status === 'failed' || status === 'warning' || status === 'security') && STATUS[status].stripe;
  if (!show) return null;
  return <span aria-hidden className={cn('pointer-events-none absolute inset-y-2 start-0 w-[3px] rounded-e-full', STATUS[status].stripe)} />;
}

const ICONS: Record<string, typeof LogIn> = { login: LogIn, email: Mail, telegram: Send, push: Bell, security: ShieldAlert, device: MonitorSmartphone, cron: Clock, ai: Sparkles, other: Cpu };
export function CatIcon({ cat, className }: { cat: string; className?: string }) {
  const I = ICONS[cat] ?? Cpu;
  return <I size={16} strokeWidth={1.75} className={className} aria-hidden />;
}

/** Frosted cream glass: translucent, backdrop blur, inner highlight, soft depth. Optional status glow. */
export const GLASS = 'relative rounded-3xl border border-hairline bg-surface shadow-float';
export function Glass({ children, className, glow }: { children: ReactNode; className?: string; glow?: Status }) {
  return <div className={cn(GLASS, glow && STATUS[glow].glow, className)}>{children}</div>;
}

export function Dot({ status, pulse }: { status: Status; pulse?: boolean }) {
  return <span className={cn('inline-block h-2 w-2 shrink-0 rounded-full', STATUS[status].dot, pulse && 'animate-pulse')} aria-hidden />;
}

export function Pill({ status, children }: { status: Status; children?: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-medium', STATUS[status].text, '')}>
      <Dot status={status} pulse={status === 'pending'} />{children ?? STATUS[status].label}
    </span>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-[13px] font-semibold text-ink-soft">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Metrics({ items }: { items: { label: string; value: ReactNode; status?: Status; sub?: ReactNode }[] }) {
  return (
    <Glass className="grid grid-cols-2 divide-forest-950/[0.06] sm:grid-cols-4 sm:divide-x sm:divide-x-reverse">
      {items.slice(0, 4).map((m, i) => (
        <div key={m.label} className={cn('flex flex-col gap-1 px-4 py-4', i < 2 && 'border-b border-forest-950/[0.06] sm:border-b-0', i % 2 === 0 && 'border-e border-forest-950/[0.06] sm:border-e-0')}>
          <span className="flex items-center gap-1.5 text-[13px] text-ink-soft">{m.status ? <Dot status={m.status} /> : null}{m.label}</span>
          <span className="font-display text-[1.6rem] font-semibold tabular-nums leading-none text-ink-900">{m.value}</span>
          {m.sub ? <span className="text-xs text-ink-soft">{m.sub}</span> : null}
        </div>
      ))}
    </Glass>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" className="inline-flex rounded-2xl bg-surface p-0.5 shadow-float">
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
          className={cn('rounded-xl min-h-10 px-3 py-1.5 text-[13px] font-medium transition', value === k ? 'bg-primary-700 text-on-dark' : 'text-ink-soft hover:text-ink-800')}>{l}</button>
      ))}
    </div>
  );
}

export function SearchBar({ value, onChange, placeholder, onFilters, activeCount, trailing }: { value: string; onChange: (v: string) => void; placeholder: string; onFilters?: () => void; activeCount?: number; trailing?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex h-11 flex-1 items-center gap-2 rounded-2xl border border-hairline bg-surface px-3 shadow-float focus-within:border-primary-700 focus-within:ring-2 focus-within:ring-primary-700/30">
        <Search size={16} className="text-ink-soft" aria-hidden />
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="w-full bg-transparent text-sm text-ink-800 outline-none placeholder:text-ink-soft" />
        {value ? <button type="button" onClick={() => onChange('')} aria-label="ניקוי חיפוש" className="text-ink-soft"><X size={14} /></button> : null}
      </label>
      {onFilters ? (
        <button type="button" onClick={onFilters} className="relative flex h-11 items-center gap-1.5 rounded-2xl border border-hairline bg-surface px-3 shadow-float text-[13px] font-medium text-ink-700">
          <SlidersHorizontal size={15} />סינון
          {activeCount ? <span className="grid h-4 min-w-4 place-items-center rounded-full bg-ink-900 px-1 text-xs text-on-dark">{activeCount}</span> : null}
        </button>
      ) : null}
      {trailing}
    </div>
  );
}

/** Bottom sheet on mobile, anchored popover on desktop. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) ref.current?.focus(); const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-start sm:pt-28" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="סגירה" className="absolute inset-0 bg-ink-900/25" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative w-full max-w-md rounded-t-3xl border border-hairline bg-surface p-5 shadow-lift outline-none sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-forest-950/10 sm:hidden" />
        <div className="mb-4 flex items-center justify-between"><h3 className="text-[15px] font-semibold text-ink-900">{title}</h3><button type="button" onClick={onClose} aria-label="סגירה" className="text-ink-soft"><X size={18} /></button></div>
        <div className="flex flex-col gap-5">{children}</div>
      </div>
    </div>
  );
}

export function OptionGroup<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string, Status?][]; onChange: (v: T) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-[13px] font-medium text-ink-soft">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([k, l, s]) => (
          <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
            className={cn('inline-flex items-center gap-1.5 rounded-full border min-h-10 px-3 py-1.5 text-[13px] transition', value === k ? 'border-primary-700 bg-primary-700 text-on-dark' : 'border-hairline bg-surface text-ink-700 hover:border-forest-950/15')}>
            {s ? <Dot status={s} /> : null}{l}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** One compact line summarizing active filters + clear. */
export function ActiveFilters({ parts, onClear }: { parts: string[]; onClear: () => void }) {
  if (!parts.length) return null;
  return (
    <div className="flex items-center gap-2 px-1 text-[13px] text-ink-soft">
      <span className="truncate">מסונן: {parts.join(' · ')}</span>
      <button type="button" onClick={onClear} className="shrink-0 font-medium text-ink-800 underline underline-offset-4">ניקוי</button>
    </div>
  );
}

export function Spark({ data, status = 'info' }: { data: number[]; status?: Status }) {
  const max = Math.max(1, ...data);
  return (
    <div className="flex h-5 items-end gap-[2px]" aria-label="מגמה, 7 ימים" dir="ltr">
      {data.map((v, i) => <span key={i} className={cn('w-1 rounded-[1px]', v ? STATUS[status].dot : 'bg-forest-950/10')} style={{ height: `${Math.max(15, (v / max) * 100)}%`, opacity: v ? 0.75 : 1 }} />)}
    </div>
  );
}

export function Empty({ title, sub }: { title: string; sub?: string }) {
  return <div className="px-4 py-14 text-center"><div className="text-[15px] font-medium text-ink-700">{title}</div>{sub ? <div className="mt-1 text-[13px] text-ink-soft">{sub}</div> : null}</div>;
}

export function Skeleton() {
  return <Glass className="divide-y divide-forest-950/[0.05]">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-3 px-4 py-4"><div className="h-2 w-2 rounded-full bg-forest-950/10" /><div className="h-3 flex-1 animate-pulse rounded bg-forest-950/[0.06]" /><div className="h-3 w-12 animate-pulse rounded bg-forest-950/[0.06]" /></div>)}</Glass>;
}

export function useDisclosure() { const [open, set] = useState(false); return { open, show: () => set(true), hide: () => set(false) }; }

export const fmtIl = (iso: string) => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return 'עכשיו';
  if (s < 3600) return `${Math.round(s / 60)} דק׳`;
  if (s < 86400) return `${Math.round(s / 3600)} שע׳`;
  return `${Math.round(s / 86400)} ימים`;
}
