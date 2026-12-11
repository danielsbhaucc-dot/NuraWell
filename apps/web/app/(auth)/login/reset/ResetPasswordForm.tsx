'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { Button } from '@/components/ui';

const MIN = 12;
const noopSubscribe = () => () => undefined;
/** The one-time token arrives in the URL fragment (#t=…), so it never reaches a server log. */
const readToken = () => new URLSearchParams(window.location.hash.slice(1)).get('t') ?? '';

type Done = { kind: 'ok' } | { kind: 'parent'; url: string } | { kind: 'expired' };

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
        setDone({ kind: 'parent', url: body.reset_url });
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
    <Link href="/login" className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-700 underline-offset-4 hover:underline">
      להתחברות
    </Link>
  );

  return (
    <section aria-labelledby="reset-h" className="w-full max-w-md rounded-3xl bg-surface-elevated p-6 shadow-lg ring-1 ring-ink-200">
      <h1 id="reset-h" className="text-2xl font-black text-ink-900">בחירת סיסמה חדשה</h1>
      {done?.kind === 'ok' ? (
        <div role="status" aria-live="polite" className="mt-4 space-y-3 text-ink-700">
          <p>הסיסמה עודכנה. מטעמי אבטחה נותקו כל החיבורים הקודמים, אז צריך להתחבר שוב עם הסיסמה החדשה.</p>
          {back}
        </div>
      ) : done?.kind === 'parent' ? (
        <div role="status" className="mt-4 space-y-3 text-ink-700">
          <p>הכניסה לחשבון הזה נעשית עם החשבון המרכזי, ולכן את הסיסמה מאפסים שם.</p>
          <a href={done.url} className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-700 underline-offset-4 hover:underline">
            לאיפוס בחשבון המרכזי
          </a>
        </div>
      ) : done?.kind === 'expired' || (hydrated && !token) ? (
        <div role="alert" className="mt-4 space-y-3 text-ink-700">
          <p>הקישור כבר לא בתוקף. קישור איפוס הוא חד־פעמי ותקף לשעה.</p>
          <Link href="/login/forgot" className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-700 underline-offset-4 hover:underline">
            לבקשת קישור חדש
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="mt-4 space-y-4" noValidate>
          <div>
            <label htmlFor="reset-password" className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink-700">
              <Lock className="h-4 w-4 text-primary-700" aria-hidden />
              סיסמה חדשה
            </label>
            <div className="relative">
              <input
                id="reset-password"
                type={show ? 'text' : 'password'}
                dir="ltr"
                autoComplete="new-password"
                required
                minLength={MIN}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby="reset-hint"
                className="input-field text-sm ps-12"
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'}
                aria-pressed={show}
                className="absolute inset-y-0 end-0 flex min-w-[44px] items-center justify-center text-ink-600"
              >
                {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </button>
            </div>
            <p id="reset-hint" className="mt-1 text-xs text-ink-600">לפחות {MIN} תווים, עם אותיות וגם ספרה. סיסמה שהופיעה בדליפות מידע לא תתקבל.</p>
          </div>
          <div>
            <label htmlFor="reset-confirm" className="mb-2 block text-sm font-bold text-ink-700">אימות הסיסמה</label>
            <input
              id="reset-confirm"
              type={show ? 'text' : 'password'}
              dir="ltr"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="input-field text-sm"
            />
          </div>
          {error ? <p role="alert" className="text-sm font-semibold text-coral-600">{error}</p> : null}
          <Button type="submit" size="lg" loading={busy} disabled={busy || !token} className="w-full">
            שמירת הסיסמה
          </Button>
        </form>
      )}
    </section>
  );
}
