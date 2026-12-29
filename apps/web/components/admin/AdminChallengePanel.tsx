'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { OpsArea } from '@/components/admin/OpsArea';
import { useEffect, useState } from 'react';
import { ExternalLink, FlaskConical, Loader2, Play, Route, Trash2 } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsGlassBtnClass, opsGlassCardClass } from '@/components/admin/OpsPanel';
import { cn } from '@/lib/cn';
import { AdminChallengeTasksEditor } from '@/components/admin/AdminChallengeTasksEditor';
import { AdminChallengeIntroEditor } from '@/components/admin/AdminChallengeIntroEditor';
import { AdminChallengeEatingWindowEditor } from '@/components/admin/AdminChallengeEatingWindowEditor';
import { AdminChallengeStatsPanel } from '@/components/admin/AdminChallengeStatsPanel';
import { AdminChallengeAuditPanel } from '@/components/admin/AdminChallengeAuditPanel';

type DemoScenario = 'waiting' | 'intro' | 'active' | 'wrap_up' | 'full';

const FULL_EXPERIENCE: { key: DemoScenario; label: string; desc: string } = {
  key: 'full',
  label: 'חוויה מלאה מההתחלה',
  desc: 'המתנה → פתיחה → חלון אכילה → ריאיון → דשבורד (כפתור "התחל עכשיו" במסך ההמתנה)',
};

const SCENARIOS: { key: DemoScenario; label: string; desc: string; day?: number }[] = [
  { key: 'waiting', label: 'המתנה לפני האתגר', desc: 'שעון חול + אלמוג נרגש' },
  { key: 'intro', label: 'פתיחה: שיר ואלמוג', desc: 'מה שרואים ראשון' },
  { key: 'active', label: 'יום 1 פעיל', desc: 'דשבורד משימות', day: 1 },
  { key: 'active', label: 'יום 7 (אמצע)', desc: 'אמצע האתגר', day: 7 },
  { key: 'active', label: 'יום 14 (אחרון)', desc: 'יום הסיום, כל המשימות', day: 14 },
  { key: 'wrap_up', label: 'מסך סיום', desc: 'סיכום + תעודה אחרי 14 יום' },
];

export function AdminChallengePanel() {
  const [loading, setLoading] = useState<string | null>(null);
  const [toggleLoading, setToggleLoading] = useState(false);
  const [lastUrl, setLastUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [challengeEnabled, setChallengeEnabled] = useState<boolean | null>(null);

  const loadCampaign = async () => {
    try {
      const res = await fetch('/api/v1/admin/challenge/campaign', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) {
        setError(hebrewError(data.error, 'לא ניתן לטעון הגדרות אתגר'));
        setChallengeEnabled(false);
        return;
      }
      setChallengeEnabled(data.challenge_enabled ?? false);
    } catch {
      setError('לא ניתן לטעון הגדרות אתגר');
      setChallengeEnabled(false);
    }
  };

  useEffect(() => {
    loadCampaign();
  }, []);

  const toggleChallenge = async () => {
    if (challengeEnabled === null || toggleLoading) return;
    setError(null);
    setToggleLoading(true);
    const next = !challengeEnabled;
    try {
      const res = await fetch('/api/v1/admin/challenge/campaign', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge_enabled: next }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(hebrewError(data.error, 'לא ניתן לעדכן את מצב האתגר'));
        return;
      }
      setChallengeEnabled(data.challenge_enabled ?? next);
    } catch {
      setError('לא ניתן לעדכן את מצב האתגר');
    } finally {
      setToggleLoading(false);
    }
  };

  const startDemo = async (scenario: DemoScenario, day?: number) => {
    const key = `${scenario}-${day ?? 0}`;
    setLoading(key);
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/challenge/demo', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario, simulated_day: day }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(hebrewError(data.error, 'הפעולה נכשלה. אפשר לנסות שוב.'));
        return;
      }
      setLastUrl(data.demo_url);
      window.open(data.demo_url, '_blank', 'noopener,noreferrer');
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setLoading(null);
    }
  };

  const exitDemo = async () => {
    setLoading('exit');
    await fetch('/api/v1/admin/challenge/demo', { method: 'DELETE', credentials: 'include' });
    setLastUrl(null);
    setLoading(null);
  };

  return (
    <div className="space-y-8">
      {error ? (
        <p role="alert" className="rounded-xl bg-coral-100 px-4 py-3 text-sm font-semibold text-coral-800 ring-1 ring-hairline/70">{error}</p>
      ) : null}

      <OpsArea title="מצב האתגר">
      <div className={cn(opsGlassCardClass, 'ops-lead')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink">קמפיין פעיל</h2>
            <p className="text-sm text-ink-soft">כשהוא פעיל, מי שנרשם נכנס לאתגר 14 הימים</p>
          </div>
          {challengeEnabled !== null ? (
            <button
              type="button"
              disabled={toggleLoading}
              onClick={toggleChallenge}
              aria-pressed={challengeEnabled}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl bg-surface px-4 py-2 text-sm font-semibold ring-1 ring-hairline shadow-xs transition hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 disabled:opacity-60 ${
                challengeEnabled ? 'text-ok-ink' : 'text-ink-soft'
              }`}
            >
              {!toggleLoading ? (
                <span className={`size-2 rounded-full ${challengeEnabled ? 'bg-ok' : 'bg-ink-400'}`} aria-hidden />
              ) : null}
              {toggleLoading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  מעדכן…
                </span>
              ) : challengeEnabled ? (
                'אתגר פעיל ✓'
              ) : (
                'אתגר כבוי'
              )}
            </button>
          ) : null}
        </div>
      </div>

      <AdminChallengeStatsPanel />
      </OpsArea>

      <OpsArea title="התוכן שהמשתמשים רואים">
        <AdminChallengeTasksEditor />
        <AdminChallengeIntroEditor />
        <AdminChallengeEatingWindowEditor />
      </OpsArea>

      <OpsArea title="בדיקה ומעקב">

      <div className={opsGlassCardClass}>
        <div className="mb-4 flex items-center gap-2">
          <FlaskConical className="h-5 w-5 text-iris-600" />
          <h2 className="text-lg font-bold text-ink">דמו של האתגר, למנהלים בלבד</h2>
        </div>
        <p className="mb-5 text-sm leading-relaxed text-ink-soft">
          כפתורים אלה יוצרים הרשמה דמו על חשבונך ופותחים את חוויית האתגר בטאב חדש.
          הקישור תקף 15 דקות. <strong>לא יעבוד למשתמשים רגילים</strong>, רק
          למנהל מחובר. צריך להיות מחוברים גם באפליקציה הראשית (לא רק ב-OPS).
        </p>

        <button
          type="button"
          disabled={loading !== null}
          onClick={() => startDemo(FULL_EXPERIENCE.key)}
          className="mb-5 flex w-full flex-col items-start rounded-2xl bg-surface-elevated px-5 py-4 text-start ring-1 ring-hairline shadow-xs transition hover:shadow-float focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-iris-600 disabled:opacity-60"
        >
          <span className="flex items-center gap-2 text-base font-black text-ink">
            {loading === 'full-0' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Route className="h-5 w-5" />
            )}
            {FULL_EXPERIENCE.label}
          </span>
          <span className="mt-2 text-sm text-ink-soft">{FULL_EXPERIENCE.desc}</span>
        </button>

        <p className="mb-1 text-xs font-semibold text-ink-soft">קפיצה ישירה למסך:</p>

        <div className="grid border-t border-hairline/70 sm:grid-cols-2 sm:gap-x-6">
          {SCENARIOS.map((s) => {
            const key = `${s.key}-${s.day ?? 0}`;
            return (
              <button
                key={key}
                type="button"
                disabled={loading !== null}
                onClick={() => startDemo(s.key, s.day)}
                className="group flex min-h-16 flex-col items-start border-b border-hairline/70 px-1 py-3 text-start transition-colors hover:bg-forest-950/3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-iris-600 disabled:opacity-60"
              >
                <span className="flex items-center gap-2 font-bold text-ink [&>svg]:text-iris-700">
                  {loading === key ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  {s.label}
                </span>
                <span className="mt-1 text-xs text-ink-soft">{s.desc}</span>
              </button>
            );
          })}
        </div>

        {lastUrl ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 ps-4">
            <a
              href={lastUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm font-semibold text-primary-800 underline"
            >
              פתיחה מחדש של הדמו
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={exitDemo}
              className={cn(opsGlassBtnClass, 'ms-auto')}
            >
              <Trash2 className="h-3.5 w-3.5" />
              ניקוי דמו
            </button>
          </div>
        ) : null}
      </div>
      <AdminChallengeAuditPanel />
      </OpsArea>
    </div>
  );
}

export function AdminChallengePageHeader() {
  return (
    <OpsPageHeader
      icon={FlaskConical}
      title="ניהול אתגר 14 יום"
      description="המשימות, הפתיחה, הקריינות ודמו מלא."
    />
  );
}
