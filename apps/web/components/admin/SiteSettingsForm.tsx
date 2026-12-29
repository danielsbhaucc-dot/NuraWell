'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { useEffect, useState } from 'react';
import { Globe, Loader2, Sparkles } from 'lucide-react';
import { PUBLIC_APP_URL_DEFAULT } from '@/lib/public-app-url';

const PRESET_PROD = 'https://nurawell.ai';

const REMINDER_TEXT = `NuraWell — תזכורת (שלב מעבר):
כשהדומיין והאתר יציבים, עדכן ב-Vercel את NEXT_PUBLIC_APP_URL, ושקול להחזיר ב"הגדרות אתר" לכתובת Vercel או למחוק override זמני מהמסד.
אפשר למחוק הודעה זו אחרי ביצוע.`;

export function SiteSettingsForm() {
  const [url, setUrl] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/v1/admin/site-settings');
        const j = await res.json();
        if (!cancelled && res.ok && typeof j.public_app_url === 'string') {
          setUrl(j.public_app_url);
          setUpdatedAt(typeof j.updated_at === 'string' ? j.updated_at : null);
        }
      } catch {
        if (!cancelled) setError('טעינה נכשלה');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [preview, setPreview] = useState<{ live: boolean } | null>(null);

  /** Step 1: dry-run — shows what would change and whether the domain is live. Nothing is saved. */
  const previewProdPreset = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/v1/admin/site-settings?dry_run=1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ public_app_url: PRESET_PROD }),
      });
      const j = await res.json();
      if (!res.ok) setError(hebrewError(j.error, 'בדיקה נכשלה'));
      else setPreview({ live: Boolean(j.live) });
    } catch {
      setError('בדיקה נכשלה');
    } finally {
      setBusy(false);
    }
  };

  /** Step 2: explicit confirmation; the server re-checks the domain is live and refuses otherwise. */
  const applyProdPreset = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/v1/admin/site-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ public_app_url: PRESET_PROD }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(hebrewError(j.error, 'שמירה נכשלה'));
        return;
      }
      if (typeof j.public_app_url === 'string') setUrl(j.public_app_url);
      if (typeof j.updated_at === 'string') setUpdatedAt(j.updated_at);
      setPreview(null);
      try {
        await navigator.clipboard.writeText(REMINDER_TEXT);
        setMessage('כתובת האתר במסד עודכנה. תזכורת להמשך המעבר הועתקה ללוח.');
      } catch {
        setMessage(`כתובת האתר במסד עודכנה ל־${PRESET_PROD}.`);
      }
    } catch {
      setError('שמירה נכשלה');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-ink-soft">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
        טוען…
      </div>
    );
  }

  return (
    <div className="divide-y divide-hairline/70">
      <section className="pb-6">
        <p className="flex items-center gap-2 text-sm font-bold text-ink">
          <Globe className="h-4 w-4 text-primary-700" aria-hidden />
          כתובת האתר הציבורי
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          ברירת המחדל בקוד היא <strong className="font-semibold">{PUBLIC_APP_URL_DEFAULT}</strong>. ערך נשמר במסד ומעדכן
          הפניות מדומיין Ops (לוגין וכו׳).
        </p>
        <p
          dir="ltr"
          className="mt-3 rounded-xl bg-surface-sunken/80 px-4 py-3 text-start text-sm text-ink ring-1 ring-hairline/70"
        >
          {url || '—'}
        </p>
        {updatedAt && (
          <p className="mt-2 text-xs text-ink-soft">עדכון אחרון: {new Date(updatedAt).toLocaleString('he-IL')}</p>
        )}
      </section>

      <section className="py-6">
        <p className="flex items-center gap-2 text-sm font-bold text-ink">
          <span className="h-4 w-1 rounded-full bg-accent-600" aria-hidden />
          שלב מעבר: הפניה ל־NuraWell</p>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          לחיצה אחת מעדכנת את כתובת ההפניות ל־<strong className="font-semibold">{PRESET_PROD}</strong> ומעתיקה תזכורת לניקוי
          ההגדרה כשתסיים עם השלב.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void previewProdPreset()}
          className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent-800 px-6 py-3 font-bold text-on-dark shadow-btn transition hover:bg-accent-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" aria-hidden />}
          בדוק מה ישתנה
        </button>
        {preview && (
          <div className="mt-4 border-s-4 border-s-accent-600 ps-4 text-sm text-ink" role="status">
            <p className="font-bold">תצוגה מקדימה, שום דבר עוד לא נשמר</p>
            <ul className="mt-2 list-disc space-y-1 pe-1 ps-5">
              <li>ישתנה: כתובת האתר במסד ({url || '—'} ← {PRESET_PROD}).</li>
              <li>לא ישתנה: הגדרת Vercel (NEXT_PUBLIC_APP_URL), כתובות Supabase, ה-DNS והדומיין ב-Vercel. אלה נעשים בנפרד.</li>
              <li>
                {preview.live ? `${PRESET_PROD} עונה.` : `${PRESET_PROD} לא עונה עדיין, לכן השמירה תיחסם כדי לא לשבור קישורים.`}
              </li>
            </ul>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busy || !preview.live}
                onClick={() => void applyProdPreset()}
                className="min-h-11 rounded-xl bg-primary-700 px-4 font-bold text-on-dark disabled:opacity-40"
              >
                אישור ושמירה
              </button>
              <button type="button" onClick={() => setPreview(null)} className="min-h-11 rounded-xl bg-surface px-4 font-bold text-ink ring-1 ring-hairline">
                ביטול
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="pt-6 text-sm text-ink-soft">
        <p className="font-semibold text-ink">טקסט התזכורת (להעתקה ידנית)</p>
        <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-sunken/80 p-3 text-xs leading-relaxed text-ink ring-1 ring-hairline/70">
          {REMINDER_TEXT}
        </pre>
      </section>

      {message && <p className="pt-4 text-sm font-medium text-primary-800" role="status">{message}</p>}
      {error && <p className="pt-4 text-sm font-medium text-coral-800" role="alert">{error}</p>}
    </div>
  );
}
