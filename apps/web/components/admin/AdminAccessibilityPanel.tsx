'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Wand2 } from 'lucide-react';
import type { AccessibilityAuditSummary } from '@/lib/module-api/a11y/lib-a11y-types';
import { opsGlassBtnClass } from '@/components/admin/OpsPanel';
import { cn } from '@/lib/cn';

export function AdminAccessibilityPanel() {
  const [audit, setAudit] = useState<AccessibilityAuditSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/accessibility/audit', { credentials: 'include' });
      const data = (await res.json()) as AccessibilityAuditSummary & { error?: string };
      if (!res.ok) throw new Error(data.error || 'טעינת ביקורת נכשלה');
      setAudit(data);
    } catch (e) {
      setError(hebrewError(e, 'הפעולה נכשלה. אפשר לנסות שוב.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const generateAndSave = async (assetId: string) => {
    setBusyId(assetId);
    try {
      const res = await fetch('/api/v1/admin/accessibility/generate-alt', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId, save: true }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'יצירת alt נכשלה');
      await loadAudit();
    } catch (e) {
      setError(hebrewError(e, 'הפעולה נכשלה. אפשר לנסות שוב.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-surface ring-1 ring-hairline/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-display text-sm font-black text-ink">תמונות בלי תיאור</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft">
              מי שמשתמש בקורא מסך שומע את התיאור במקום התמונה. אפשר ליצור תיאור בעברית בלחיצה.
            </p>
          </div>
          <button type="button" onClick={() => void loadAudit()} className={opsGlassBtnClass}>
            רענון
          </button>
        </div>

        {loading ? (
          <p className="mt-4 inline-flex items-center gap-2 text-sm text-ink-soft">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            טוען…
          </p>
        ) : null}

        {error ? (
          <p className="mt-4 rounded-xl bg-coral-100 px-3 py-2 text-sm text-coral-800" role="alert">
            {error}
          </p>
        ) : null}

        {audit && !loading ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <StatCard label="סה״כ תמונות" value={audit.totalImages} />
            <StatCard label="בלי תיאור" value={audit.missingAlt} tone="warn" />
            <StatCard label="תיאור ריק" value={audit.emptyAlt} tone="warn" />
          </div>
        ) : null}
      </div>

      {audit && audit.samples.length > 0 ? (
        <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-hairline/70">
          <div className="border-b border-hairline px-4 py-3">
            <p className="text-sm font-black text-ink">מה כדאי לתקן</p>
          </div>
          <ul className="divide-y divide-hairline/60">
            {audit.samples.map((sample) => (
              <li key={sample.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-ink">
                    {sample.title || 'ללא כותרת'}
                  </p>
                  <p className="truncate text-xs text-ink-faint">{sample.folder || 'ללא תיקייה'}</p>
                </div>
                <button
                  type="button"
                  disabled={busyId === sample.id}
                  onClick={() => void generateAndSave(sample.id)}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary-700 px-4 text-sm font-semibold text-on-dark disabled:opacity-50',
                  )}
                >
                  {busyId === sample.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" aria-hidden />
                  )}
                  יצירת תיאור
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="rounded-2xl border border-hairline bg-surface/85 px-4 py-3 text-xs leading-relaxed text-secondary-950">
        <p>כדאי לקרוא כל תיאור לפני שמפרסמים. אפשר לערוך אותו במסך של התמונה עצמה.</p>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: number;
  tone?: 'neutral' | 'warn';
}) {
  return (
    <div
      className={cn(
        'rounded-xl border px-3 py-3',
        tone === 'warn'
          ? 'bg-accent-100'
          : 'border-hairline/70 bg-surface',
      )}
    >
      <p className="text-xs font-bold text-ink-soft">{label}</p>
      <p className="mt-1 text-2xl font-black text-ink">{value}</p>
    </div>
  );
}
