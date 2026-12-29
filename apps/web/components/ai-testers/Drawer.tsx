'use client';

import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui';

/** True on a wide screen (lg and up). Server render and first paint assume a phone. */
export function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia('(min-width: 1024px)');
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia('(min-width: 1024px)').matches,
    () => false,
  );
}

/**
 * Bottom drawer in glass (phone): a native <dialog>, so focus trap and Esc come from the browser. Its own scroll,
 * a sticky title bar with a close button, and a grab handle.
 */
export function Drawer({
  open,
  onClose,
  title,
  leading,
  children,
}: {
  open: boolean;
  /** Must only close: the browser also fires `close` after `open` turned false, so a toggle here would reopen it. */
  onClose: () => void;
  title: string;
  leading?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 mt-auto max-h-[90dvh] w-full max-w-none overflow-hidden rounded-t-[28px] bg-cream-400 p-0 text-ink ring-1 ring-ink-300 backdrop-blur-xl backdrop:bg-forest-950/60 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <div className="shrink-0 space-y-2 border-b border-glow/30 bg-linear-to-l from-primary-800 to-primary-600 px-4 pt-2 pb-3 text-on-dark">
          <span aria-hidden className="mx-auto block h-1.5 w-12 rounded-full bg-on-dark/40" />
          <div className="flex items-center gap-3">
            {leading}
            <h2 id={titleId} className="min-w-0 flex-1 truncate text-lg font-extrabold text-on-dark">
              {title}
            </h2>
            <Button size="sm" variant="dark" onClick={onClose} aria-label="סגירה">
              <X size={18} />
            </Button>
          </div>
        </div>
        <div className="overflow-y-auto overscroll-contain px-4 pb-6">{children}</div>
      </div>
    </dialog>
  );
}
