import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

type Variant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger' | 'dark' | 'amber' | 'grey' | 'ai' | 'info' | 'warn' | 'remove';
type Size = 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  // Canonical CTA (JourneyNextStepCard / LadderActions): emerald→teal gradient, pearl text, lifted shadow.
  primary: 'bg-linear-to-br from-primary-800 to-primary-700 text-on-dark shadow-btn hover:brightness-110 focus-visible:ring-brand-accent',
  // Glass secondary — replaces every white/cream "outline" button.
  secondary: 'bg-surface/85 backdrop-blur-md text-primary-800 ring-1 ring-hairline shadow-float hover:bg-surface-elevated focus-visible:ring-brand-accent',
  // An action that AI performs (writes, fills, creates). Violet means AI across the admin panel.
  ai: 'bg-iris-700 text-on-dark shadow-btn hover:brightness-110 focus-visible:ring-iris-600',
  // Tints that say what a side action does: connects or refreshes (teal), pauses or hides (amber), ends or deletes (red).
  info: 'bg-secondary-700/12 text-secondary-900 ring-1 ring-secondary-700/40 hover:bg-secondary-700/20 focus-visible:ring-secondary-700',
  warn: 'bg-accent-300/40 text-accent-900 ring-1 ring-accent-700/45 hover:bg-accent-300/60 focus-visible:ring-accent-700',
  remove: 'bg-coral-600/10 text-coral-800 ring-1 ring-coral-600/40 hover:bg-coral-600/18 focus-visible:ring-coral-700',
  // Tinted pill used inside cards (ladder actions).
  soft: 'bg-primary-500/10 text-primary-800 ring-1 ring-primary-500/20 hover:bg-primary-500/15 focus-visible:ring-brand-accent',
  // Warm grey secondary for grey/cream screens (no mint tint).
  grey: 'bg-cream-300 text-primary-900 ring-1 ring-ink-400/70 hover:bg-cream-400 focus-visible:ring-brand-accent',
  ghost: 'bg-transparent text-primary-800 hover:bg-primary-500/10 focus-visible:ring-brand-accent',
  danger: 'bg-linear-to-br from-energy-800 to-energy-700 text-on-dark shadow-btn hover:brightness-110 focus-visible:ring-energy-700',
  // Warm amber — premium CTA on dark public pages (pricing, landing-style surfaces).
  amber: 'bg-linear-to-br from-accent-300 to-accent-500 text-forest-950 shadow-btn ring-1 ring-accent-200/50 hover:brightness-105 focus-visible:ring-accent-300',
  // Deep forest — admin chrome, auth, hero bands.
  dark: 'bg-linear-to-br from-forest-800 to-forest-600 text-on-dark shadow-btn ring-1 ring-glow/20 hover:ring-glow/40 focus-visible:ring-glow',
};
const sizes: Record<Size, string> = {
  sm: 'min-h-9 px-3 text-sm',
  md: 'min-h-11 px-4 text-base',
  lg: 'min-h-12 px-6 text-lg',
};

/** Button look for a link (<a>/<Link>) that must read as a button. */
export function buttonClass(variant: Variant = 'primary', size: Size = 'md', className?: string): string {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-2xl font-bold transition-[transform,filter,background-color,box-shadow] duration-200 ease-(--ease-spring) active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
    'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
    variants[variant],
    sizes[size],
    className
  );
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, className, disabled, children, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-2xl font-bold transition-[transform,filter,background-color,box-shadow] duration-200 ease-(--ease-spring) active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
        'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent disabled:cursor-not-allowed disabled:opacity-60',
        variants[variant],
        sizes[size],
        className
      )}
      {...rest}
    >
      {loading ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden /> : null}
      {children}
    </button>
  );
});
