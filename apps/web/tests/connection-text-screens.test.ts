// @vitest-environment jsdom
/** The menu and the profile take the outside account link from the connection, and leave it out when there is none. */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { act, createElement, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const account = vi.hoisted(() => ({ now: undefined as unknown }));
vi.mock('@/lib/auth/connection-text', async (original) => {
  const { connectionText } = await original<typeof import('@/lib/auth/connection-text')>();
  return { connectionText: { ...connectionText, get account() { return account.now === undefined ? connectionText.account : account.now; } } };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }), usePathname: () => '/profile', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/auth/sign-out-client', () => ({ signOutClient: () => Promise.resolve({ ok: true }) }));
vi.mock('@/lib/module-api/notifications/components-notifications-NotificationsBellButton', () => ({ NotificationsBellButton: () => null }));
vi.mock('@/lib/client/useProfileAvatarUrl', () => ({ useProfileAvatarUrl: () => ({ avatarUrl: null, refresh: () => undefined, applyUploadedUrl: () => undefined }) }));

import { MobileHeader } from '@/components/shared/MobileHeader';
import { ResetPasswordForm } from '@/app/(auth)/login/reset/ResetPasswordForm';
import { ProfilePageClient } from '@/components/profile/ProfilePageClient';
import { internalConnectionText } from '@/lib/central/auth-connection-text';

const link = internalConnectionText.account;
if (!link) throw new Error('the internal connection has an outside account page');

/** The open mobile menu. */
const openMenu = async (): Promise<string> => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  await act(() => root.render(createElement(MobileHeader, { user: { id: 'u' } as ComponentProps<typeof MobileHeader>['user'], profileFullName: 'בדיקה' })));
  const button = box.querySelector<HTMLButtonElement>('[aria-controls="mobile-main-menu"]');
  if (!button) throw new Error('the menu button is missing');
  await act(() => button.click());
  const html = document.body.innerHTML;
  await act(() => root.unmount());
  box.remove();
  return html;
};

const profile = () =>
  renderToStaticMarkup(createElement(ProfilePageClient, { profile: null, email: 'a@example.test', totalCompleted: 0, enrolledCount: 0, rhythm: { meal_times: [] }, planCard: null } as unknown as ComponentProps<typeof ProfilePageClient>));

describe('outside account link', () => {
  afterEach(() => { account.now = undefined; });

  it('menu: today\'s link and label', async () => {
    const html = await openMenu();
    expect(html).toContain(`href="${link.href}"`);
    expect(html).toContain(link.label);
  });

  it('profile: today\'s link, label and hint', () => {
    const html = profile();
    for (const part of [`href="${link.href}"`, link.label, link.hint]) expect(html).toContain(part);
  });

  it('a connection without an outside account: the rest of the screen stays, without the link', async () => {
    account.now = null;
    for (const [html, stays] of [[await openMenu(), '/guides'], [profile(), '/settings/almog']] as const) {
      expect(html).toContain(stays);
      expect(html).not.toContain(link.href);
      expect(html).not.toContain(link.label);
    }
  });
});

/** The new-password screen after the server answers that this password belongs outside. */
const resetAnsweredOutside = async (): Promise<string> => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.location.hash = '#t=synthetic-token-0000';
  vi.stubGlobal('fetch', async () => Response.json({ error: 'parent_owned', reset_url: 'https://outside.example/reset/' }, { status: 409 }));
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  await act(() => root.render(createElement(ResetPasswordForm)));
  for (const field of box.querySelectorAll('input')) {
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, 'Synthetic-pass-1');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  await act(async () => { box.querySelector('form')?.requestSubmit(); await new Promise((r) => setTimeout(r, 20)); });
  const html = box.innerHTML;
  await act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
  window.location.hash = '';
  return html;
};

describe('new password for an account whose password belongs outside', () => {
  it('today\'s words and the link the server gave', async () => {
    expect(await resetAnsweredOutside()).toMatchInlineSnapshot(`"<section aria-labelledby="reset-h"><h1 id="reset-h" class="font-display text-2xl font-extrabold text-ink lg:text-[2rem]">בחירת סיסמה חדשה</h1><div role="status" class="mt-4 space-y-3 text-ink-soft"><p>הכניסה לחשבון הזה נעשית עם החשבון המרכזי, ולכן את הסיסמה מאפסים שם.</p><a href="https://outside.example/reset/" class="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-800 underline-offset-4 hover:underline">לאיפוס בחשבון המרכזי</a></div></section>"`);
  });
});

it('password, reset and deletion code asks the connection, not the outside identity', () => {
  for (const file of ['lib/auth/password-reset.ts', 'app/api/v1/account/password/route.ts', 'app/api/v1/account/delete/route.ts'])
    expect(readFileSync(file, 'utf8'), file).not.toMatch(/lib\/central\//);
});

it('no screen reads the words of one connection directly', () => {
  const files = execFileSync('git', ['ls-files', 'app', 'components'], { encoding: 'utf8' }).split('\n').filter((f) => /\.tsx?$/.test(f));
  const direct = files.filter((f) => /central\/(parent-links|parent-signin-text|auth-connection)/.test(readFileSync(f, 'utf8')));
  expect(direct).toEqual([]);
});
