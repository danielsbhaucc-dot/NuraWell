'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui';

/** Sends a reset link. The answer never says whether the address has an account. */
export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/v1/auth/password-reset/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (r.ok) setSent(true);
      else if (r.status === 429) setError('היו כאן הרבה בקשות. אפשר לנסות שוב בעוד רבע שעה.');
      else if (r.status === 400) setError('כדאי לבדוק שכתובת האימייל נכונה.');
      else setError('משהו השתבש. אפשר לנסות שוב בעוד רגע.');
    } catch {
      setError('אין חיבור כרגע. אפשר לנסות שוב בעוד רגע.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="forgot-h">
      <h1 id="forgot-h" className="font-display text-2xl font-extrabold text-ink lg:text-[2rem]">איפוס סיסמה</h1>
      {sent ? (
        <div role="status" aria-live="polite" className="mt-4 space-y-3 text-ink-soft">
          <p>אם יש חשבון עם הכתובת הזאת, שלחנו אליה קישור לבחירת סיסמה חדשה. הקישור חד־פעמי ותקף לשעה.</p>
          <p className="text-sm text-ink-soft">לא הגיע מייל? כדאי לבדוק גם בתיקיית הספאם.</p>
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="mt-4 space-y-4" noValidate>
          <p className="text-ink-soft">נשלח לכתובת האימייל של החשבון קישור לבחירת סיסמה חדשה.</p>
          <div>
            <label htmlFor="forgot-email" className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink-soft">
              אימייל
            </label>
            <input
              id="forgot-email"
              type="email"
              dir="ltr"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field min-h-13 rounded-2xl text-base"
              placeholder="your@email.com"
            />
          </div>
          {error ? <p role="alert" className="text-sm font-semibold text-coral-700">{error}</p> : null}
          <Button type="submit" size="lg" loading={busy} disabled={busy || !email.includes('@')} className="min-h-14 w-full">
            שליחת קישור
          </Button>
        </form>
      )}
      <p className="mt-5">
        <Link href="/login" className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary-800 underline-offset-4 hover:underline">
          חזרה להתחברות
        </Link>
      </p>
    </section>
  );
}
