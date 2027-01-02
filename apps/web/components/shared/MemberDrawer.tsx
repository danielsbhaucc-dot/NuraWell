'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Drawer } from 'vaul';
import { ChevronUp, X } from 'lucide-react';
import { useAppOverlayRoot } from '@/lib/dom/use-app-overlay-root';
import { Button } from '../ui/Button';

/** מגירה שעולה מלמטה ונסגרת בגרירה, בלחיצה ברקע או ב-Esc. לפרטים משניים, כדי שהמסך עצמו לא יתארך. */
export function MemberDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  icon,
  toolbar,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  /** שורה קבועה מתחת לכותרת, למשל בחירת תצוגה */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const overlayRoot = useAppOverlayRoot();
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} direction="bottom" autoFocus>
      <Drawer.Portal container={overlayRoot ?? undefined}>
        <Drawer.Overlay data-nura-overlay="1" className="fixed inset-0 z-240 bg-forest-950/50 backdrop-blur-[3px]" />
        <Drawer.Content
          dir="rtl"
          data-nura-overlay="1"
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            // המיקוד חוזר לכפתור שפתח את המגירה
            e.preventDefault();
            opener.current?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(e) => {
            // חלון קטן שנפתח מתוך המגירה נסגר לבד, והמגירה נשארת
            const inner = document.querySelector<HTMLDialogElement>('dialog[open]');
            if (!inner) return;
            e.preventDefault();
            inner.close();
          }}
          className="fixed inset-x-0 bottom-0 z-250 mx-auto flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] outline-hidden"
        >
          <div className="member-hero shrink-0 px-4 pb-4 pt-2.5 text-on-dark">
            <div aria-hidden className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-on-dark/45" />
            <div className="flex items-start gap-3">
              {icon ? (
                <span aria-hidden className="hero-glass flex size-11 shrink-0 items-center justify-center rounded-2xl text-xl">
                  {icon}
                </span>
              ) : null}
              <div className="min-w-0 flex-1 text-start">
                <Drawer.Title className="font-display text-lg font-black leading-snug">{title}</Drawer.Title>
                {subtitle ? <p className="mt-0.5 text-sm font-medium leading-snug">{subtitle}</p> : null}
              </div>
              <Drawer.Close aria-label="סגירה" className="hero-glass flex size-11 shrink-0 items-center justify-center rounded-2xl">
                <X aria-hidden className="size-5" />
              </Drawer.Close>
            </div>
            {toolbar ? <div className="mt-4">{toolbar}</div> : null}
          </div>
          {/* tabIndex: גלילה במקלדת גם כשאין במגירה כפתורים */}
          <div tabIndex={0} role="group" aria-label={title} className="member-sheet min-h-0 flex-1 space-y-4 overflow-y-auto outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-accent overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 text-start">
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/** כפתור שפותח מגירה עם התוכן שלו. */
export function DrawerButton({ label, title, subtitle, icon, children }: { label: string; title: string; subtitle?: string; icon?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="soft" aria-haspopup="dialog" onClick={() => setOpen(true)} className="w-full justify-between! text-sm!">
        {label}
        <ChevronUp aria-hidden className="size-4" />
      </Button>
      <MemberDrawer open={open} onOpenChange={setOpen} title={title} subtitle={subtitle} icon={icon}>
        {children}
      </MemberDrawer>
    </>
  );
}
