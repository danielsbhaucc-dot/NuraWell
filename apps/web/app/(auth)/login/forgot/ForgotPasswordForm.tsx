'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Mail } from 'lucide-react';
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
    <section aria-labelledby="forgot-h" className="w-full max-w-md rounded-3xl bg-surface-elevated p-6 shadow-lg ring-1 ring-ink-200">
      <h1 id="forgot-h" className="text-2xl font-black text-ink-900">איפוס סיסמה</h1>
      {sent ? (
        <div role="status" aria-live="polite" className="mt-4 space-y-3 text-ink-700">
          <p>אם יש חשבון עם הכתובת הזאת, שלחנו אליה קישור לבחירת סיסמה חדשה. הקישור חד־פעמי ותקף לשעה.</p>
          <p className="text-sm text-ink-600">לא הגיע מייל? כדאי לבדוק גם בתיקיית הספאם.</p>
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="mt-4 space-y-4" noValidate>
          <p className="text-ink-700">נשלח לכתובת האימייל של החשבון קישור לבחירת סיסמה חדשה.</p>
          <div>
            <label htmlFor="forgot-email" className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink-700">
              <Mail className="h-4 w-4 text-primary-800" aria-hidden />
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
              className="input-field text-sm"
              placeholder="your@email.com"
            />
          </div>
          {error ? <p role="alert" className="text-sm font-semibold text-coral-600">{error}</p> : null}
          <Button type="submit" size="lg" loading={busy} disabled={busy || !email.includes('@')} className="w-full">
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
