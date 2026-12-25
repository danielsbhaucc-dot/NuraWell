'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { HandHeart } from 'lucide-react';
import { Pressable } from '@/components/ui';
import type { OnboardingGender } from '@/lib/module-api/auth-signup/lib-onboarding-types';
import type { SosFocusTask, SosMemorySnippet } from '../../lib/ai/guardian/sos-memory';

const SosDialog = dynamic(() => import('./SosDialog').then((m) => m.SosDialog), { ssr: false });

export function SosButton({ focusTasks = [], firstName = '', gender = '', memory = [], onChanged }: {
  focusTasks?: SosFocusTask[];
  firstName?: string;
  gender?: OnboardingGender | '';
  memory?: SosMemorySnippet[];
  /** a task was completed or added from inside the dialog */
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // each opening is a fresh conversation; the dialog never resets itself while the page behind it refreshes
  const [session, setSession] = useState(0);
  const helped = memory.some((m) => m.outcome === 'helped' || m.outcome === 'resolved');

  return (
    <>
      <Pressable
        dir="rtl"
        onClick={() => { setSession((s) => s + 1); setOpen(true); }}
        className="hs-card flex w-full items-center gap-3 p-4 text-start"
      >
        <span className="grid size-11 shrink-0 place-items-center text-(--hs-coral)"><HandHeart className="size-7" strokeWidth={1.9} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-base font-extrabold">רגע, קשה לי</span>
          <span className="mt-0.5 block text-sm leading-snug text-ink-soft">{helped ? 'אני זוכר מה עזר לך בפעם הקודמת' : 'מילה או לחיצה, ויש צעד שמתאים לרגע'}</span>
        </span>
      </Pressable>
      {open ? <SosDialog key={session} onClose={() => setOpen(false)} focusTasks={focusTasks} firstName={firstName} gender={gender} onChanged={onChanged} /> : null}
    </>
  );
}
