'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { HandHeart } from 'lucide-react';

const SosDialog = dynamic(() => import('./SosDialog').then((m) => m.SosDialog), {
  ssr: false,
});

type SosFocusTask = {
  id: string;
  title: string;
  emoji?: string;
  stepTitle?: string;
  stepId?: string;
  pendingSlots?: string[];
};

type SosButtonProps = {
  focusTasks?: SosFocusTask[];
  firstName?: string;
  onChanged?: () => void;
};

export function SosButton({ focusTasks = [], firstName = '', onChanged }: SosButtonProps) {
  const [open, setOpen] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);
  const pendingCount = focusTasks.length;

  function openDialog() {
    setSessionKey((k) => k + 1);
    setOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        dir="rtl"
        className="glass-surface-home touch-manipulation relative flex w-full items-center gap-3.5 p-4 text-start transition active:scale-[0.99] outline-hidden focus-visible:ring-2 focus-visible:ring-iris-400/35"
        style={{
          borderRadius: '22px',
        }}
      >
        <span
          className="flex h-[52px] w-[52px] flex-shrink-0 items-center justify-center rounded-2xl"
          style={{
            background: 'linear-gradient(145deg, #a78bfa 0%, #8b5cf6 55%, #7c3aed 100%)',
            boxShadow: '0 6px 18px rgba(124, 58, 237, 0.28), inset 0 1px 0 rgba(246,242,233,0.25)',
          }}
        >
          <HandHeart className="h-6 w-6 text-on-dark" strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-black text-ink-800">רגע, קשה לי עכשיו</span>
          <span className="mt-0.5 block text-sm font-semibold leading-snug text-ink-soft">
            {pendingCount > 0
              ? pendingCount === 1 ? 'אלמוג כאן. יש משימה אחת פתוחה על הראש' : `אלמוג כאן. ${pendingCount} משימות פתוחות על הראש`
              : 'אלמוג כאן לרגע קצר, לפני שהרגע בורח.'}
          </span>
        </span>
      </button>

      {open ? (
        <SosDialog
          key={sessionKey}
          onClose={() => setOpen(false)}
          focusTasks={focusTasks}
          onChanged={onChanged}
          firstName={firstName}
        />
      ) : null}
    </>
  );
}
