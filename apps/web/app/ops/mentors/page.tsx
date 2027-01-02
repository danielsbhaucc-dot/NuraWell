'use client';

import { useState } from 'react';
import { UserCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { MENTOR_IDS, MENTORS, type MentorId } from '@/lib/mentors/registry';
import { AdminMentorAvatarPanel } from '@/components/admin/AdminMentorAvatarPanel';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';

export default function OpsMentorsPage() {
  const [selected, setSelected] = useState<MentorId>('dolev');

  return (
    <div className="space-y-5 sm:space-y-6">
      <OpsPageHeader
        icon={UserCircle}
        title="אלמוג ומנטורים"
        description="תמונות הפרופיל של אלמוג (במסע) ושל דולב (בהרשמה)."
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="בחירת מנטור">
        {MENTOR_IDS.map((id) => {
          const m = MENTORS[id];
          const active = selected === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(id)}
              className={cn('min-h-11 rounded-xl px-4 py-2 text-start text-sm font-bold transition-colors', active ? 'bg-primary-700 text-on-dark' : 'bg-surface text-ink ring-1 ring-hairline/70 hover:bg-surface-elevated')}
            >
              {m.name}
              <span className="block text-xs font-normal opacity-80">{m.title}</span>
            </button>
          );
        })}
      </div>

      <AdminMentorAvatarPanel key={selected} mentorId={selected} />
    </div>
  );
}
