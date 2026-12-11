import 'server-only';
import { createHash } from 'node:crypto';
import { after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { consumeRateLimit } from '@/lib/api/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { clientIp, json, readBody, sleepUntil } from '@/lib/auth/http';
import { checkPasswordPolicy, PASSWORD_ERRORS } from '@/lib/auth/password-policy';
import { sendResendEmail } from '@/lib/module-api/notifications/lib-email-resend';
import { publicAppBaseNoSlashFromServer } from '@/lib/public-app-url';
import { PARENT } from '@/lib/central/parent-connect';
import { sessionProofRequired, signinMode } from '@/lib/central/parent-signin';

/**
 * "Forgot password" for NuraWell's own (Supabase) passwords.
 *
 * Who owns the password: while the parent identity enforces sign-in for an account (signin = all, or test with
 * app_metadata.pl_enforce_test), the parent is the source of truth and has its own reset flow
 * (`${PARENT}/account/reset/`). Those accounts get a mail pointing there and the local confirm step refuses them.
 * Everyone else resets here:
 *   request → recovery token from auth.admin.generateLink (Supabase sends nothing itself) → our own Hebrew mail via
 *   Resend with `/login/reset#t=<token>` (fragment: the token never reaches server logs or Referer)
 *   confirm → password policy (length, letters+digits, HIBP) → verifyOtp(recovery) → set password →
 *   global sign-out (every session of the account ends) → notice mail.
 * The request answer is identical (and sent before any lookup, via after()) whether or not the address exists.
 */

const GENERIC_OK = { ok: true };
const REQUEST_MIN_MS = 600;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,63}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,200}$/;
export const PARENT_RESET_URL = `${PARENT}/account/reset/`;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const failClosed = { ok: false as const, limit: 0, remaining: 0, resetAt: Date.now() + 60_000 };

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  try {
    return origin === new URL(req.url).origin;
  } catch {
    return false;
  }
}

// Email clients ignore CSS classes, so the mail uses inline colours (dark grey on the client's own background).
const shell = (body: string) =>
  // design-lint-allow: transactional email HTML needs inline colours
  `<!doctype html><html dir="rtl" lang="he"><body dir="rtl" style="font-family:Arial,sans-serif;text-align:right;line-height:1.7;color:#1f2937">${body}<p style="color:#4b5563;font-size:13px">אם לא ביקשת את זה, אפשר להתעלם מההודעה. הסיסמה הנוכחית נשארת בתוקף.</p></body></html>`;

async function deliverResetMail(email: string): Promise<void> {
  const db = createAdminClient();
  const { data: uid } = await db.rpc('auth_user_id_by_email', { p_email: email });
  if (typeof uid !== 'string') return;
  const { data } = await db.auth.admin.getUserById(uid);
  const user = data?.user;
  if (!user?.email || !user.email_confirmed_at || user.app_metadata?.synthetic === true) return;

  if (sessionProofRequired(await signinMode(), user.app_metadata)) {
    await sendResendEmail({
      to: user.email,
      subject: 'איפוס סיסמה ל-NuraWell',
      html: shell(`<p>שלום,</p><p>הכניסה ל-NuraWell נעשית עם החשבון המרכזי, ולכן את הסיסמה מאפסים שם:</p><p><a href="${PARENT_RESET_URL}">${PARENT_RESET_URL}</a></p>`),
      text: `הכניסה ל-NuraWell נעשית עם החשבון המרכזי. לאיפוס הסיסמה:\n${PARENT_RESET_URL}`,
      purpose: 'password_reset_parent',
    });
    return;
  }

  const { data: link, error } = await db.auth.admin.generateLink({ type: 'recovery', email: user.email });
  const token = link?.properties?.hashed_token;
  if (error || !token) {
    console.error('[password-reset] generateLink', error?.message ?? 'no token');
    return;
  }
  const base = await publicAppBaseNoSlashFromServer(db as never);
  const url = `${base}/login/reset#t=${encodeURIComponent(token)}`;
  await sendResendEmail({
    to: user.email,
    subject: 'איפוס סיסמה ל-NuraWell',
    html: shell(`<p>שלום,</p><p>קיבלנו בקשה לאפס את הסיסמה לחשבון ה-NuraWell שלך. לבחירת סיסמה חדשה אפשר לפתוח את הקישור. הוא חד־פעמי ותקף לשעה:</p><p><a href="${url}">בחירת סיסמה חדשה</a></p>`),
    text: `לבחירת סיסמה חדשה (קישור חד־פעמי, תקף לשעה):\n${url}`,
    purpose: 'password_reset',
  });
}

/** POST /api/v1/auth/password-reset/request { email } — always the same 200 answer. */
export async function requestPasswordReset(req: Request): Promise<Response> {
  const started = Date.now();
  if (!sameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ip = await consumeRateLimit({ key: clientIp(req), namespace: 'pw-reset-ip', limit: 5, windowSeconds: 900 }).catch(() => failClosed);
  if (!ip.ok) return json({ error: 'rate_limited' }, 429);
  const body = await readBody(req, 1_000);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email)) return json({ error: 'email' }, 400);
  // Per-address cap: over it, nothing is sent, but the answer does not change (no hint the address exists).
  const per = await consumeRateLimit({ key: sha(email), namespace: 'pw-reset-acct', limit: 3, windowSeconds: 3600 }).catch(() => failClosed);
  if (per.ok) {
    after(() => deliverResetMail(email).catch((e: unknown) => console.error('[password-reset] deliver', e instanceof Error ? e.message : e)));
  }
  await sleepUntil(started, REQUEST_MIN_MS);
  return json(GENERIC_OK);
}

/** POST /api/v1/auth/password-reset/confirm { token, password } */
export async function confirmPasswordReset(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ip = await consumeRateLimit({ key: clientIp(req), namespace: 'pw-reset-confirm-ip', limit: 10, windowSeconds: 900 }).catch(() => failClosed);
  if (!ip.ok) return json({ error: 'rate_limited' }, 429);
  const body = await readBody(req, 2_000);
  const token = typeof body?.token === 'string' ? body.token : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!TOKEN_RE.test(token)) return json({ error: 'token_invalid' }, 400);

  // Policy first (the token is single-use; a weak password must not burn it).
  const policy = await checkPasswordPolicy(password, { source: 'password-reset' });
  if (!policy.ok) return json({ error: 'password', message: policy.error }, 400);

  const verifier = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await verifier.auth.verifyOtp({ type: 'recovery', token_hash: token });
  const user = data?.user;
  const session = data?.session;
  if (error || !user || !session?.access_token) return json({ error: 'token_invalid' }, 400);

  const admin = createAdminClient();
  const endRecoverySession = () =>
    admin.auth.admin.signOut(session.access_token, 'global').then(
      ({ error: e }) => { if (e) console.error('[password-reset] sign out', e.message); },
      (e: unknown) => console.error('[password-reset] sign out', e instanceof Error ? e.message : e),
    );

  if (sessionProofRequired(await signinMode(), user.app_metadata)) {
    await endRecoverySession();
    return json({ error: 'parent_owned', reset_url: PARENT_RESET_URL }, 409);
  }
  const email = (user.email ?? '').trim().toLowerCase();
  if (email && [email, email.split('@')[0]].includes(password.trim().toLowerCase())) {
    await endRecoverySession();
    return json({ error: 'password', message: PASSWORD_ERRORS.equalsEmail, token_used: true }, 400);
  }

  const { error: updErr } = await admin.auth.admin.updateUserById(user.id, { password });
  if (updErr) {
    console.error('[password-reset] update', updErr.message);
    await endRecoverySession();
    return json({ error: 'unavailable' }, 503);
  }
  // Every session of the account ends (including any an attacker may hold); the user signs in again.
  await endRecoverySession();
  console.info('[password-reset]', { changed: true });
  if (user.email) {
    const to = user.email;
    after(() =>
      sendResendEmail({
        to,
        subject: 'הסיסמה ל-NuraWell שונתה',
        html: shell('<p>שלום,</p><p>הסיסמה לחשבון ה-NuraWell שלך שונתה עכשיו, וכל החיבורים הקודמים נותקו.</p><p>אם לא ביקשת את השינוי הזה, כדאי לאפס את הסיסמה שוב מיד ולכתוב לנו.</p>'),
        text: 'הסיסמה לחשבון ה-NuraWell שלך שונתה עכשיו, וכל החיבורים הקודמים נותקו.',
        purpose: 'password_changed_notice',
      }).then(() => undefined, () => undefined),
    );
  }
  return json({ ok: true });
}
