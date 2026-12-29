'use client';

import type { ReactNode } from 'react';
import { NuraWellLogo } from '@/components/shared/NuraWellLogo';
import { useAlmogAvatarUrl } from '@/lib/client/useAlmogAvatarUrl';
import { ALMOG_AVATAR_FALLBACK } from '@/lib/module-api/agent/lib-ai-almog-avatar';
import { LegalLinksRow } from '@/lib/module-api/legal/components-legal-LegalLinksRow';
import { LoginScene } from './LoginScene';

type Props = {
  /** What Almog says in the hero: a short line, and a smaller one under it. */
  hello: string;
  line: string;
  /** Off for the Ops login: staff are not greeted by the members' mentor. */
  member?: boolean;
  children: ReactNode;
};

/** One frame for sign-in, "forgot password" and "new password": the hero and the light page of the member home. */
export function AuthShell({ hello, line, member = true, children }: Props) {
  const { avatarUrl } = useAlmogAvatarUrl();
  return (
    <main id="main-content" dir="rtl" className="login-split">
      <div className="login-hero">
        <LoginScene />
        <NuraWellLogo size="lg" tone="dark" className="login-logo" />
        <div className="login-hello">
          {member ? (
            <span className="login-avatar">
              {/* eslint-disable-next-line @next/next/no-img-element -- runtime CDN URL with a local fallback */}
              <img
                src={avatarUrl}
                alt="אלמוג, המנטור שלך"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                }}
              />
            </span>
          ) : null}
          <div className="hero-glass login-bubble">
            <p className="login-bubble-title">{hello}</p>
            <p className="login-bubble-line">{line}</p>
          </div>
        </div>
      </div>
      <div className="member-sheet login-sheet">
        <div className="login-form">{children}</div>
        {member ? <LegalLinksRow className="login-legal" /> : null}
      </div>
    </main>
  );
}
