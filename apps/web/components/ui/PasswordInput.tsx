'use client';

import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from './cn';

export type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'dir'> & {
  /** Controlled visibility, for screens where two fields open together. */
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
  /** Colour of the eye button (depends on the surface). */
  toggleClassName?: string;
  wrapperClassName?: string;
};

/**
 * The one password field. A password is left-to-right text, so the eye sits at its far (right) end and the
 * field reserves 48px for it: the characters can never run under the button, on RTL pages too.
 */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput(
  { visible, onVisibleChange, className, toggleClassName, wrapperClassName, disabled, ...rest },
  ref
) {
  const [own, setOwn] = useState(false);
  const shown = visible ?? own;
  const toggle = () => {
    setOwn(!shown);
    onVisibleChange?.(!shown);
  };

  return (
    <span dir="ltr" className={cn('relative block', wrapperClassName)}>
      <input
        ref={ref}
        type={shown ? 'text' : 'password'}
        dir="ltr"
        disabled={disabled}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        data-password-input=""
        {...rest}
        className={className}
        style={{ ...rest.style, paddingRight: '3rem' }}
      />
      <button
        type="button"
        // Keep the caret (and the phone keyboard) where it is.
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        disabled={disabled}
        aria-label="הצגת הסיסמה"
        aria-pressed={shown}
        className={cn(
          'absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-xl transition-colors',
          'focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current',
          toggleClassName ?? 'text-ink-faint hover:text-ink'
        )}
      >
        {shown ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
      </button>
    </span>
  );
});
