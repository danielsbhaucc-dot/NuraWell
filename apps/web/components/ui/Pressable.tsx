import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

/** Unstyled press target for whole cards / rows / rings (≥44px): shape and colour come from the caller. */
export const Pressable = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function Pressable({ className, type = 'button', ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'min-h-11 min-w-11 touch-manipulation transition-[transform,background-color,opacity] duration-200 ease-(--ease-spring) active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current disabled:opacity-60',
        className
      )}
      {...rest}
    />
  );
});
