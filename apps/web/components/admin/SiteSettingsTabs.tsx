'use client';

import { useState } from 'react';
import { ChevronDown, Globe, LogIn, MessageCircle, Sparkles, UserPlus, type LucideIcon } from 'lucide-react';
import { SiteSettingsForm } from '@/components/admin/SiteSettingsForm';
import { AdminRegisterBackgroundPanel } from '@/components/admin/AdminRegisterBackgroundPanel';
import { AdminLoginBackgroundPanel } from '@/components/admin/AdminLoginBackgroundPanel';
import { AdminChatBackgroundPanel } from '@/components/admin/AdminChatBackgroundPanel';
import { AdminComingSoonPanel } from '@/components/admin/AdminComingSoonPanel';
import { opsGlassBtnClass } from '@/components/admin/OpsPanel';
import { cn } from '@/lib/cn';

type TabKey = 'general' | 'coming-soon' | 'register' | 'login' | 'chat';

const TABS: { key: TabKey; label: string; icon: LucideIcon; hint: string }[] = [
  { key: 'general', label: 'כללי', icon: Globe, hint: 'כתובת האפליקציה הציבורית' },
  { key: 'coming-soon', label: 'מסך בקרוב', icon: Sparkles, hint: 'שיר, מילים ותצוגה' },
  { key: 'register', label: 'רקע הרשמה', icon: UserPlus, hint: 'תמונת רקע לדף ההרשמה' },
  { key: 'login', label: 'רקע התחברות', icon: LogIn, hint: 'תמונת רקע לדף ההתחברות' },
  { key: 'chat', label: 'רקע צ׳אט', icon: MessageCircle, hint: 'תמונת רקע ב-HERO של צ׳אט אלמוג' },
];

export function SiteSettingsTabs() {
  const [tab, setTab] = useState<TabKey>('general');
  const [contentOpen, setContentOpen] = useState(true);

  const activeTab = TABS.find((t) => t.key === tab)!;

  return (
    <div className="space-y-3">
      <div
        className="flex gap-1 overflow-x-auto border-b border-hairline px-1"
        role="tablist"
      >
        {TABS.map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(key);
                setContentOpen(true);
              }}
              className={cn(
                'relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-sm font-bold transition-colors after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-600',
                active
                  ? 'text-ink after:bg-secondary-600 [&>svg]:text-secondary-700'
                  : 'text-ink-soft after:bg-transparent hover:text-ink',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float backdrop-blur-md">
        <div className="flex items-center justify-between gap-3 border-b border-hairline/70 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <p className="font-display text-sm font-black text-ink">{activeTab.label}</p>
            <p className="truncate text-xs text-ink-soft">{activeTab.hint}</p>
          </div>
          <button
            type="button"
            onClick={() => setContentOpen((v) => !v)}
            className={cn(opsGlassBtnClass, 'shrink-0')}
            aria-expanded={contentOpen}
          >
            <ChevronDown className={cn('h-4 w-4 transition-transform', contentOpen && '-rotate-180')} />
            {contentOpen ? 'הסתר' : 'הצג'}
          </button>
        </div>

        {contentOpen ? (
          <div className="p-1 sm:p-2">
            {tab === 'general' ? (
              <div className="px-3 py-4 sm:px-4">
                <SiteSettingsForm />
              </div>
            ) : null}
            {tab === 'coming-soon' ? (
              <div data-cs-legacy>
                <AdminComingSoonPanel />
              </div>
            ) : null}
            {tab === 'register' ? <AdminRegisterBackgroundPanel /> : null}
            {tab === 'login' ? <AdminLoginBackgroundPanel /> : null}
            {tab === 'chat' ? <AdminChatBackgroundPanel /> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
