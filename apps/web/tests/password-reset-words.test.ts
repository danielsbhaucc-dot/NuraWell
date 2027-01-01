/** The exact mail a person gets after "forgot password", in all four switch positions. Recorded before the code moved. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Mail = { to: string; subject: string; html: string; text: string; purpose: string };
const sent = vi.hoisted(() => ({ mails: [] as unknown[], jobs: [] as Promise<unknown>[] }));

vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: (job: () => Promise<unknown>) => { sent.jobs.push(Promise.resolve(job())); } }));
vi.mock('@/lib/supabase/admin', async () => (await import('./support/signin-world')).adminModule());
vi.mock('@/lib/api/rate-limit', () => ({ consumeRateLimit: () => Promise.resolve({ ok: true }) }));
vi.mock('@/lib/email/resend', () => ({ sendResendEmail: (mail: unknown) => { sent.mails.push(mail); return Promise.resolve({ ok: true }); } }));
vi.mock('@/lib/public-app-url', () => ({ publicAppBaseNoSlashFromServer: () => Promise.resolve('https://nurawell.ai') }));

import { HOST, MODES, resetWorld } from './support/signin-world';
import { resetSigninModeCache } from '@/lib/central/parent-signin';
import { PARENT } from '@/lib/central/parent-connect';
import { requestPasswordReset } from '@/lib/auth/password-reset';

const OUTSIDE = `${PARENT}/account/reset/`;
const page = (body: string) =>
  `<!doctype html><html dir="rtl" lang="he"><body dir="rtl" style="font-family:Arial,sans-serif;text-align:right;line-height:1.7;color:#1f2937">${body}<p style="color:#4b5563;font-size:13px">אם לא ביקשת את זה, אפשר להתעלם מההודעה. הסיסמה הנוכחית נשארת בתוקף.</p></body></html>`;
const outside = (to: string): Mail => ({
  to,
  subject: 'איפוס סיסמה ל-NuraWell',
  html: page(`<p>שלום,</p><p>הכניסה ל-NuraWell נעשית עם החשבון המרכזי, ולכן את הסיסמה מאפסים שם:</p><p><a href="${OUTSIDE}">${OUTSIDE}</a></p>`),
  text: `הכניסה ל-NuraWell נעשית עם החשבון המרכזי. לאיפוס הסיסמה:\n${OUTSIDE}`,
  purpose: 'password_reset_parent',
});
const own = (to: string, link: string): Mail => ({
  to,
  subject: 'איפוס סיסמה ל-NuraWell',
  html: page(`<p>שלום,</p><p>קיבלנו בקשה לאפס את הסיסמה לחשבון ה-NuraWell שלך. לבחירת סיסמה חדשה אפשר לפתוח את הקישור. הוא חד־פעמי ותקף לשעה:</p><p><a href="${link}">בחירת סיסמה חדשה</a></p>`),
  text: `לבחירת סיסמה חדשה (קישור חד־פעמי, תקף לשעה):\n${link}`,
  purpose: 'password_reset',
});

beforeEach(() => { for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

it.each(MODES)('the mail says the same, word for word (%s)', async (mode) => {
  for (const who of ['plain', 'flagged'] as const) {
    resetWorld({ mode });
    resetSigninModeCache();
    sent.mails = [];
    const email = `${who}@example.test`;
    const answer = await requestPasswordReset(new NextRequest(`${HOST}/api/v1/auth/password-reset/request`, { method: 'POST', headers: { origin: HOST, 'content-type': 'application/json' }, body: JSON.stringify({ email }) }));
    await Promise.all(sent.jobs.splice(0));
    expect(await answer.json()).toEqual({ ok: true });
    const isOutside = mode === 'all' || (mode === 'test' && who === 'flagged');
    expect(sent.mails).toEqual([isOutside ? outside(email) : own(email, `https://nurawell.ai/login/reset#t=recovery-for-u-${who}`)]);
  }
}, 15_000);
