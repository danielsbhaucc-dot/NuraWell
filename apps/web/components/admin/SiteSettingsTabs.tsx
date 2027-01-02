'use client';

import { useState } from 'react';
import { Globe, LogIn, MessageCircle, Sparkles, UserPlus, type LucideIcon } from 'lucide-react';
import { SiteSettingsForm } from '@/components/admin/SiteSettingsForm';
import { AdminRegisterBackgroundPanel } from '@/components/admin/AdminRegisterBackgroundPanel';
import { AdminLoginBackgroundPanel } from '@/components/admin/AdminLoginBackgroundPanel';
import { AdminChatBackgroundPanel } from '@/components/admin/AdminChatBackgroundPanel';
import { AdminComingSoonPanel } from '@/components/admin/AdminComingSoonPanel';
import { cn } from '@/lib/cn';

type TabKey = 'general' | 'coming-soon' | 'register' | 'login' | 'chat';

const TABS: { key: TabKey; label: string; icon: LucideIcon }[] = [
  { key: 'general', label: 'כללי', icon: Globe },
  { key: 'coming-soon', label: 'מסך בקרוב', icon: Sparkles },
  { key: 'register', label: 'רקע הרשמה', icon: UserPlus },
  { key: 'login', label: 'רקע התחברות', icon: LogIn },
  { key: 'chat', label: 'רקע צ׳אט', icon: MessageCircle },
];

export function SiteSettingsTabs() {
  const [tab, setTab] = useState<TabKey>('general');

  return (
    <div className="space-y-5">
      <div className="ops-segments" role="tablist" aria-label="הגדרות אתר">
        {TABS.map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              id={`site-tab-${key}`}
              aria-controls="site-tab-panel"
              onClick={(e) => {
                setTab(key);
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' });
              }}
              className={cn('ops-segment', active && 'ops-here')}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          );
        })}
      </div>

      <div id="site-tab-panel" role="tabpanel" aria-labelledby={`site-tab-${tab}`}>
        {tab === 'general' ? <SiteSettingsForm /> : null}
        {tab === 'coming-soon' ? (
          <div data-cs-legacy>
            <AdminComingSoonPanel />
          </div>
        ) : null}
        {tab === 'register' ? <AdminRegisterBackgroundPanel /> : null}
        {tab === 'login' ? <AdminLoginBackgroundPanel /> : null}
        {tab === 'chat' ? <AdminChatBackgroundPanel /> : null}
      </div>
    </div>
  );
}
