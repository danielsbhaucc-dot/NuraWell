'use client';

import { AFTER_LOGIN_KEY } from '@/lib/auth/passkey-nudge';
import { useState, useEffect, useSyncExternalStore, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fingerprint, KeyRound, QrCode } from 'lucide-react';
import { Button, PasswordInput } from '@/components/ui';
import { AuthShell } from '@/components/onboarding/AuthShell';
import { StepUpDialog } from '@/components/admin/StepUpDialog';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { AnimatedDialog } from '../../../components/shared/AnimatedDialog';
import { createClient } from '../../../lib/supabase/client';
import { useToast, ToastContainer } from '../../../components/shared/Toast';
import { APP_HOME_PATH } from '../../../lib/navigation/app-home-path';
import { isPasswordLeaked } from '../../../lib/auth/password-leak-client';
import { connectionText } from '../../../lib/auth/connection-text';

export const dynamic = 'force-dynamic';

const { errors: signinErrors, noMembership, methodUnavailable } = connectionText;

/**
 * מאמת ש-redirect הוא נתיב יחסי בטוח של האתר. חוסם open-redirect לאתרים זרים
 * (כולל `https://evil.com`, `//evil.com`, `javascript:`, `data:`).
 * בריג' ל-domain ה-Ops הוא cross-origin — מטופל אך ורק ב-middleware (server side)
 * דרך `isOpsLoginRedirectUrl`; הלקוח לא ינווט ישירות למקור אחר.
 */
function sanitizeRedirectPath(raw: string | null | undefined): string {
  if (!raw) return APP_HOME_PATH;
  if (!raw.startsWith('/')) return APP_HOME_PATH;
  if (raw.startsWith('//')) return APP_HOME_PATH;
  if (raw.startsWith('/\\')) return APP_HOME_PATH;
  return raw;
}

/** Hostname never changes during the page's life — nothing to subscribe to. */
const noopSubscribe = () => () => undefined;
function isOpsHostClient(): boolean {
  const opsHost = process.env.NEXT_PUBLIC_OPS_HOSTNAME?.trim().toLowerCase();
  return Boolean(opsHost) && window.location.hostname.toLowerCase() === opsHost;
}

// Pre-existing JSX-heavy login screen; branches are render ternaries, splitting is out of scope for S5.
const LoginFormContent = () => { // skipcq: JS-R1005
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = sanitizeRedirectPath(searchParams?.get('redirect'));
  const toast = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupEmail, setBackupEmail] = useState('');
  const [backupCode, setBackupCode] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  /** Ops host serves its own admin login (same-origin cookies); hide public-app links there. */
  const isOpsHost = useSyncExternalStore(noopSubscribe, isOpsHostClient, () => false);
  const reason = searchParams?.get('reason');
  /** Parent identity, only when the server switch is on. The screen stays the product login either way. */
  const parentError = searchParams?.get('e');
  const [centralArmed, setCentralArmed] = useState(false);
  useEffect(() => {
    const ctl = new AbortController();
    fetch('/api/v1/central/signin?probe=1', { signal: ctl.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { on: false })).then((d: { on?: boolean }) => setCentralArmed(d.on === true)).catch(() => setCentralArmed(false));
    return () => ctl.abort();
  }, []);

  useEffect(() => {
    if (reason === 'ops_idle') toast.info('נותקת אחרי זמן ללא פעילות', 'התחבר שוב כדי להמשיך');
    else if (reason === 'no_access') toast.error('אין הרשאה', 'החשבון הזה לא מורשה לגשת לכאן');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reason]);

  useEffect(() => {
    document.documentElement.classList.add('login-auth-lock');
    document.body.classList.add('login-auth-lock');
    return () => {
      document.documentElement.classList.remove('login-auth-lock');
      document.body.classList.remove('login-auth-lock');
    };
  }, []);

  /** S5: leaked-password check after a successful sign-in (k-anonymity, server side). Never blocks the login. */
  const warnIfLeaked = async (pw: string): Promise<boolean> => {
    const leaked = await isPasswordLeaked(pw);
    if (leaked) toast.warning('הסיסמה שלך הופיעה בדליפות מידע', 'היא עלולה להיות קלה לניחוש. מומלץ להחליף אותה בהקדם ולהוסיף מפתח גישה.');
    return leaked;
  };

  /** After a successful sign-in: ops host does a full navigation (proxy re-checks admin); app host routes client-side. */
  const finishLogin = (leaked: boolean) => {
    if (isOpsHost) {
      window.location.assign(redirect === APP_HOME_PATH ? '/' : redirect);
      return;
    }
    try {
      sessionStorage.setItem(AFTER_LOGIN_KEY, String(Date.now()));
    } catch {
      /* storage unavailable (private mode): non-critical */
    }
    toast.success('התחברת בהצלחה!', 'מעבירים אותך לקורסים...');
    setTimeout(() => {
      router.push(redirect);
      router.refresh();
    }, leaked ? 4000 : 800);
  };

  /** 'done' = signed in (navigating), 'stop' = message shown, 'native' = keep today's password login. */
  const centralPasswordLogin = async (mail: string, pass: string): Promise<'done' | 'stop' | 'native'> => {
    const r = await fetch('/api/v1/central/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: mail, password: pass }) }).catch(() => null);
    const d = (await r?.json().catch(() => ({}))) as { ok?: boolean; next?: string; fallback?: string; error?: string } | undefined;
    if (r?.ok && d?.fallback === 'native') return 'native';
    if (r?.ok && d?.ok) {
      try { sessionStorage.setItem(AFTER_LOGIN_KEY, String(Date.now())); } catch { /* non-critical */ }
      toast.success('התחברת בהצלחה!', 'מעבירים אותך לקורסים...');
      window.location.assign(isOpsHost && redirect === APP_HOME_PATH ? '/' : redirect);
      return 'done';
    }
    if (d?.error === 'credentials') toast.error('התחברות נכשלה', 'אימייל או סיסמה שגויים');
    else if (d?.error === 'rate_limited' || d?.error === 'locked') toast.error('יותר מדי ניסיונות', 'אפשר לנסות שוב בעוד כמה דקות');
    else if (d?.error && signinErrors[d.error]) window.location.assign(`/login?e=${encodeURIComponent(d.error)}`);
    else toast.error('שגיאה', 'משהו השתבש, נסו שוב');
    return 'stop';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes('@')) {
      toast.error('אימייל לא תקין', 'יש להזין כתובת אימייל עם @');
      return;
    }
    setIsLoading(true);

    try {
      if (centralArmed) {
        // Same screen, central account: the server checks the credentials with the parent identity (existing
        // NuraWell accounts are linked on first sign-in) and returns either a session or a reason.
        const central = await centralPasswordLogin(email, password);
        if (central === 'done') return;
        if (central === 'stop') return;
      }
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithPassword({ email, password });

      void fetch('/api/v1/auth/login-event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: !authError }), keepalive: true }).catch(() => undefined);
      if (authError) {
        toast.error('התחברות נכשלה', 'אימייל או סיסמה שגויים');
        return;
      }

      const leaked = await warnIfLeaked(password);

      finishLogin(leaked);
    } catch (e) {
      console.error('[login] unexpected', e);
      toast.error(
        'שגיאה',
        process.env.NODE_ENV === 'development'
          ? 'משהו השתבש — בדקו שקיים apps/web/.env.local עם Supabase (ראו .env.example)'
          : 'משהו השתבש, נסו שוב'
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setPasskeySupported(browserSupportsWebAuthn());
  }, []);

  const afterSignIn = () => {
    // full navigation so the proxy re-checks the session (and, for admins, device approval)
    window.location.assign(isOpsHost && redirect === APP_HOME_PATH ? '/' : redirect);
  };

  const handlePasskey = async () => {
    if (centralArmed) {
      window.location.assign('/api/v1/central/signin?mode=passkey');
      return;
    }
    setPasskeyBusy(true);
    try {
      const o = await fetch('/api/v1/auth/passkey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step: 'options' }) });
      const od = (await o.json().catch(() => ({}))) as { options?: unknown; error?: string };
      if (od.error === 'parent_method_unsupported') {
        toast.error('השיטה הזו לא זמינה', methodUnavailable);
        return;
      }
      if (!o.ok || !od.options) {
        toast.error('הכניסה לא הצליחה', od.error ?? 'אפשר לנסות שוב');
        return;
      }
      let response;
      try {
        response = await startAuthentication({ optionsJSON: od.options as never });
      } catch {
        toast.info('הכניסה בוטלה', 'אפשר לנסות שוב או להיכנס עם סיסמה');
        return;
      }
      const v = await fetch('/api/v1/auth/passkey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step: 'verify', response }) });
      const vd = (await v.json().catch(() => ({}))) as { error?: string };
      if (!v.ok) {
        toast.error('הכניסה לא הצליחה', vd.error ?? 'אפשר לנסות שוב');
        return;
      }
      toast.success('התחברת בהצלחה!');
      afterSignIn();
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBackupBusy(true);
    setBackupError(null);
    try {
      const r = await fetch('/api/v1/auth/backup-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: backupEmail, code: backupCode }) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setBackupError(d.error ?? 'הכניסה לא הצליחה');
        return;
      }
      setBackupOpen(false);
      toast.success('התחברת בהצלחה!', 'כדאי ליצור קודי גיבוי חדשים בהגדרות');
      afterSignIn();
    } catch {
      setBackupError('משהו השתבש, אפשר לנסות שוב');
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <>
      <ToastContainer toasts={toast.toasts} onDismiss={toast.dismiss} />
      <AnimatedDialog
        open={backupOpen}
        onClose={() => !backupBusy && setBackupOpen(false)}
        variant="sheet"
        aria-labelledby="backup-login-h"
        backdropClassName="absolute inset-0 bg-ink-900/45"
        panelClassName="crystal-surface max-w-md rounded-2xl p-5 shadow-2xl sm:rounded-2xl"
      >
        <form onSubmit={handleBackup} dir="rtl" className="space-y-3" noValidate>
          <h3 id="backup-login-h" className="flex items-center gap-2 text-lg font-black text-ink-900">
            <KeyRound className="w-5 h-5 text-accent-600" aria-hidden />
            כניסה עם קוד גיבוי
          </h3>
          <p className="text-sm text-ink-600 leading-relaxed">כל קוד עובד פעם אחת בלבד. אחרי הכניסה כדאי ליצור קודים חדשים.</p>
          <input type="email" dir="ltr" autoComplete="username" value={backupEmail} onChange={(e) => setBackupEmail(e.target.value)} placeholder="your@email.com" aria-label="כתובת אימייל" className="input-field text-sm" />
          <input dir="ltr" autoComplete="one-time-code" value={backupCode} onChange={(e) => setBackupCode(e.target.value.toUpperCase())} placeholder="XXXXX-XXXXX" maxLength={16} aria-label="קוד גיבוי" className="input-field text-sm font-mono tracking-widest text-center" />
          {backupError ? <p role="alert" className="text-sm font-semibold text-coral-600">{backupError}</p> : null}
          <button type="submit" disabled={backupBusy || !backupEmail || backupCode.replace(/[^A-Za-z0-9]/g, '').length !== 10} className="w-full min-h-[48px] rounded-xl font-bold text-on-dark bg-(image:--brand-fill) disabled:opacity-50 flex items-center justify-center gap-2">
            {backupBusy ? <div className="w-5 h-5 border-2 border-on-dark/30 border-t-on-dark rounded-full animate-spin" /> : null}
            כניסה
          </button>
        </form>
      </AnimatedDialog>
      <AuthShell
        member={!isOpsHost}
        hello={isOpsHost ? 'ניהול NuraWell' : 'טוב שחזרת'}
        line={isOpsHost ? 'הכניסה לצוות בלבד.' : 'ממשיכים מאיפה שעצרנו.'}
      >
        <h1 className="font-display text-2xl font-extrabold text-ink lg:text-[2rem]">כניסה לחשבון</h1>

        {noMembership && parentError === noMembership.code ? (
          <p role="alert" data-testid="login-parent-error" className="mt-4 rounded-2xl bg-accent-500/15 px-4 py-3 text-sm font-medium leading-relaxed text-ink ring-1 ring-accent-600/40">
            {noMembership.text}
            <a href={noMembership.href} className="mt-1 block font-bold underline underline-offset-2">{noMembership.linkText}</a>
          </p>
        ) : parentError && signinErrors[parentError] ? (
          <p role="alert" data-testid="login-parent-error" className="mt-4 rounded-2xl bg-accent-500/15 px-4 py-3 text-sm font-medium leading-relaxed text-ink ring-1 ring-accent-600/40">
            {signinErrors[parentError]}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="login-email" className="mb-2 block text-sm font-semibold text-ink-soft">
              אימייל
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              dir="ltr"
              className="input-field min-h-13 rounded-2xl text-base"
              placeholder="your@email.com"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <label htmlFor="login-password" className="text-sm font-semibold text-ink-soft">
                סיסמה
              </label>
              {!isOpsHost ? (
                <Link
                  href="/login/forgot"
                  className="-my-3 inline-flex min-h-11 items-center text-sm font-semibold text-primary-800 underline-offset-4 hover:underline"
                >
                  שכחתי סיסמה
                </Link>
              ) : null}
            </div>
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="input-field min-h-13 rounded-2xl text-base"
              toggleClassName="text-ink-soft hover:text-ink"
            />
          </div>

          <Button type="submit" size="lg" loading={isLoading} className="min-h-14 w-full">
            כניסה
          </Button>
        </form>

        <div className="mt-5">
          <p className="login-or">או בלי סיסמה</p>
          <div className={passkeySupported ? 'grid grid-cols-2 gap-3 max-[340px]:grid-cols-1' : 'grid'}>
            {passkeySupported ? (
              <Button
                variant="secondary"
                onClick={() => handlePasskey()}
                aria-label="זיהוי ביומטרי: כניסה עם Face ID או טביעת אצבע"
                loading={passkeyBusy}
                type="button"
                className="login-alt"
              >
                {passkeyBusy ? null : <Fingerprint className="size-5 shrink-0" aria-hidden />}
                זיהוי ביומטרי
              </Button>
            ) : null}
            <Button
              variant="secondary"
              type="button"
              onClick={() => setQrOpen(true)}
              data-testid="login-qr"
              aria-label="קוד מהטלפון: כניסה בסריקת קוד"
              className="login-alt"
            >
              <QrCode className="size-5 shrink-0" aria-hidden />
              קוד מהטלפון
            </Button>
          </div>
          <StepUpDialog open={qrOpen} variant="login" central={centralArmed} purpose="auth.login" reason="סורקים ומאשרים בטלפון" onClose={() => setQrOpen(false)}
            onVerified={() => { setQrOpen(false); toast.success('התחברת בהצלחה!'); afterSignIn(); }} />
          {isOpsHost ? (
          <button
            type="button"
            onClick={() => {
              setBackupEmail(email);
              setBackupError(null);
              setBackupOpen(true);
            }}
            className="mt-2 min-h-11 w-full text-sm font-medium text-ink-soft underline-offset-4 hover:underline"
          >
            קוד גיבוי
          </button>
          ) : null}
        </div>

        {!isOpsHost ? (
          <p className="mt-3 text-center text-[15px] text-ink-soft">
            עוד אין חשבון?{' '}
            <Link href="/register" className="inline-flex min-h-11 items-center font-bold text-primary-800 underline-offset-4 hover:underline">
              הרשמה
            </Link>
          </p>
        ) : null}
      </AuthShell>
    </>
  );
};

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main
          id="main-content"
          className="onboarding-shell-dark flex h-dvh max-h-dvh items-center justify-center overflow-hidden"
        >
          <div className="relative size-8 animate-spin rounded-full border-2 border-on-dark/30 border-t-on-dark" />
        </main>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
