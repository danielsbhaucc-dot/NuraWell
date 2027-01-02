'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Button, PasswordInput } from '@/components/ui';
import { connectionText } from '@/lib/auth/connection-text';

const MIN = 12;
const { externalReset } = connectionText;
const noopSubscribe = () => () => undefined;
/** The one-time token arrives in the URL fragment (#t=…), so it never reaches a server log. */
const readToken = () => new URLSearchParams(window.location.hash.slice(1)).get('t') ?? '';

type Done = { kind: 'ok' } | { kind: 'external'; url: string } | { kind: 'expired' };

/** This password belongs to an outside account, so it is reset there. */
const ExternalReset = ({ url }: { url: string }) => externalReset && (
  <div role="status" className="mt-4 space-y-3 text-ink-soft">
    <p>{externalReset.text}</p>
    <a href={url} className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-800 underline-offset-4 hover:underline">
      {externalReset.linkText}
    </a>
  </div>
);

// skipcq: JS-0067 -- ES module export, not a global
export function ResetPasswordForm() {
  const token = useSyncExternalStore(noopSubscribe, readToken, () => '');
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN) return setError(`הסיסמה צריכה להיות באורך ${MIN} תווים לפחות.`);
    if (password !== confirm) return setError('שתי הסיסמאות לא זהות.');
    setBusy(true);
    try {
      const r = await fetch('/api/v1/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const body = (await r.json().catch(() => ({}))) as { error?: string; message?: string; reset_url?: string; token_used?: boolean };
      if (r.ok) {
        window.history.replaceState(null, '', window.location.pathname);
        setDone({ kind: 'ok' });
      } else if (body.error === 'parent_owned' && body.reset_url) {
        setDone({ kind: 'external', url: body.reset_url });
      } else if (body.error === 'token_invalid' || body.token_used) {
        setDone({ kind: 'expired' });
      } else if (body.error === 'password' && body.message) {
        setError(body.message);
      } else if (r.status === 429) {
        setError('היו כאן הרבה ניסיונות. אפשר לנסות שוב בעוד רבע שעה.');
      } else {
        setError('משהו השתבש. אפשר לנסות שוב בעוד רגע.');
      }
    } catch {
      setError('אין חיבור כרגע. אפשר לנסות שוב בעוד רגע.');
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link href="/login" className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-800 underline-offset-4 hover:underline">
      להתחברות
    </Link>
  );

  return (
    <section aria-labelledby="reset-h">
      <h1 id="reset-h" className="font-display text-2xl font-extrabold text-ink lg:text-[2rem]">בחירת סיסמה חדשה</h1>
      {done?.kind === 'ok' ? (
        <div role="status" aria-live="polite" className="mt-4 space-y-3 text-ink-soft">
          <p>הסיסמה עודכנה. מטעמי אבטחה נותקו כל החיבורים הקודמים, אז צריך להתחבר שוב עם הסיסמה החדשה.</p>
          {back}
        </div>
      ) : done?.kind === 'external' ? (
        <ExternalReset url={done.url} />
      ) : done?.kind === 'expired' || (hydrated && !token) ? (
        <div role="alert" className="mt-4 space-y-3 text-ink-soft">
          <p>הקישור כבר לא בתוקף. קישור איפוס הוא חד־פעמי ותקף לשעה.</p>
          <Link href="/login/forgot" className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-800 underline-offset-4 hover:underline">
            לבקשת קישור חדש
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="mt-4 space-y-4" noValidate>
          <div>
            <label htmlFor="reset-password" className="mb-2 block text-sm font-semibold text-ink-soft">
              סיסמה חדשה
            </label>
            <PasswordInput
              id="reset-password"
              visible={show}
              toggleClassName="text-ink-soft hover:text-ink"
              onVisibleChange={setShow}
              autoComplete="new-password"
              required
              minLength={MIN}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby="reset-hint"
              className="input-field min-h-13 rounded-2xl text-base"
            />
            <p id="reset-hint" className="mt-1 text-xs text-ink-soft">לפחות {MIN} תווים, עם אותיות וגם ספרה. סיסמה שהופיעה בדליפות מידע לא תתקבל.</p>
          </div>
          <div>
            <label htmlFor="reset-confirm" className="mb-2 block text-sm font-semibold text-ink-soft">אימות הסיסמה</label>
            <PasswordInput
              id="reset-confirm"
              visible={show}
              toggleClassName="text-ink-soft hover:text-ink"
              onVisibleChange={setShow}
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="input-field min-h-13 rounded-2xl text-base"
            />
          </div>
          {error ? <p role="alert" className="text-sm font-semibold text-coral-700">{error}</p> : null}
          <Button type="submit" size="lg" loading={busy} disabled={busy || !token} className="min-h-14 w-full">
            שמירת הסיסמה
          </Button>
        </form>
      )}
    </section>
  );
}
