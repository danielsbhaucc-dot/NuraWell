'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Bell, BellOff, CheckCircle2, Loader2, MessageCircle, Scale, Send, Shield } from 'lucide-react';
import type { AlmogCoachingStyle } from '@/lib/module-api/agent/lib-ai-almog-coaching-style';
import { cn } from '../../lib/cn';
import { AlmogAgentPanel } from './AlmogAgentPanel';
import { MemberPage, MemberPageHeader } from '@/components/shared/MemberPage';
import { LeafDivider } from '@/components/shared/SectionTitle';
import { SectionTabs } from '@/components/shared/SectionTabs';
import { FoldCard } from '@/components/shared/FoldCard';

const COACHING_OPTIONS: { id: AlmogCoachingStyle; label: string; hint: string }[] = [
  { id: 'warm_friend', label: 'חבר קרוב', hint: 'חם, סקרני, בלי אשמה' },
  { id: 'gentle', label: 'עדין', hint: 'איטי, מרגיע, בלי לחץ' },
  { id: 'direct', label: 'ישיר', hint: 'תכליתי, קצר, עם אנרגיה' },
];

type Props = {
  initialAvoidPush: boolean;
  initialWeightReminders: boolean;
  initialCoachingStyle: AlmogCoachingStyle;
  initialWorkArrivalTime: string;
  initialGuardianOptedIn: boolean;
};

type RecentNotif = {
  id: string;
  type: string;
  title: string;
  archived_at: string | null;
  is_read: boolean;
  created_at: string;
};

type TestNotifResult =
  | {
      kind: 'ok';
      body: string;
      slot: string;
      usedFallback: boolean;
      pendingTasksCount: number;
      eligibleHabitsCount: number;
      insertedId: string | null;
      insertedArchivedAt: string | null;
      recentCount: number;
      recent: RecentNotif[];
      targetUserId: string;
    }
  | { kind: 'blocked'; reason: string; hint?: string }
  | { kind: 'error'; message: string };

function SettingSwitch({
  checked,
  onToggle,
  label,
  onClass,
  disabled = false,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  onClass: string;
  disabled?: boolean;
}) {
  return (
    // design-lint-allow: role=switch, there is no switch primitive in components/ui
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="flex min-h-11 shrink-0 items-center disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className={cn('relative h-8 w-14 rounded-full transition-colors', checked ? onClass : 'bg-ink-400')}>
        <span
          className={cn(
            'absolute top-1 h-6 w-6 rounded-full bg-background-card shadow-md transition-[inset-inline-start]',
            checked ? 'inset-s-1' : 'inset-e-1'
          )}
        />
      </span>
    </button>
  );
}

export function AlmogNudgeSettingsClient({
  initialAvoidPush,
  initialWeightReminders,
  initialCoachingStyle,
  initialWorkArrivalTime,
  initialGuardianOptedIn,
}: Props) {
  const router = useRouter();
  const [avoidPush, setAvoidPush] = useState(initialAvoidPush);
  const [weightReminders, setWeightReminders] = useState(initialWeightReminders);
  const [coachingStyle, setCoachingStyle] = useState<AlmogCoachingStyle>(initialCoachingStyle);
  const [workArrivalTime, setWorkArrivalTime] = useState(initialWorkArrivalTime);
  const [guardianOptedIn, setGuardianOptedIn] = useState(initialGuardianOptedIn);
  const [guardianSaving, setGuardianSaving] = useState(false);
  const [guardianError, setGuardianError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestNotifResult | null>(null);

  useEffect(() => {
    setAvoidPush(initialAvoidPush);
    setWeightReminders(initialWeightReminders);
    setCoachingStyle(initialCoachingStyle);
    setWorkArrivalTime(initialWorkArrivalTime);
  }, [
    initialAvoidPush,
    initialWeightReminders,
    initialCoachingStyle,
    initialWorkArrivalTime,
  ]);

  const dirty =
    avoidPush !== initialAvoidPush ||
    weightReminders !== initialWeightReminders ||
    coachingStyle !== initialCoachingStyle ||
    workArrivalTime !== initialWorkArrivalTime;

  async function saveGuardianOptIn(next: boolean) {
    setGuardianSaving(true);
    setGuardianError(null);
    const prev = guardianOptedIn;
    setGuardianOptedIn(next);
    try {
      const res = await fetch('/api/v1/profile/guardian-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opted_in: next }),
      });
      if (!res.ok) throw new Error('save_failed');
      router.refresh();
    } catch {
      setGuardianOptedIn(prev);
      setGuardianError('לא הצלחנו לשמור, תנסה שוב.');
    } finally {
      setGuardianSaving(false);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/profile/nudge-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          avoid_push: avoidPush,
          weight_reminders: weightReminders,
          coaching_style: coachingStyle,
          work_arrival_time: workArrivalTime.trim() ? workArrivalTime.trim() : null,
        }),
      });
      if (!res.ok) throw new Error('save_failed');
      setSavedAt(Date.now());
      router.refresh();
    } catch {
      setError('לא הצלחנו לשמור, תנסה שוב בעוד רגע.');
    } finally {
      setSaving(false);
    }
  }

  async function sendTestNotification() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/v1/ai/cron/habit-checkpoints/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        details?: string;
        notification_body?: string;
        slot?: string;
        used_fallback_habit?: boolean;
        pending_tasks_count?: number;
        eligible_habits_count?: number;
        target_user_id?: string;
        inserted_notification?: { id?: string; archived_at?: string | null };
        recent_notifications_count?: number;
        recent_notifications?: RecentNotif[];
        reason?: string;
        hint_he?: string;
      };
      if (!res.ok || data.ok === false) {
        if (data.error === 'blocked_by_gate') {
          setTestResult({
            kind: 'blocked',
            reason: data.reason ?? 'unknown',
            hint: data.hint_he,
          });
        } else {
          const fullMessage = [
            `HTTP ${res.status}`,
            data.error,
            data.details,
            data.hint_he,
          ]
            .filter(Boolean)
            .join(' · ');
          setTestResult({
            kind: 'error',
            message: fullMessage || 'לא הצלחנו לשלוח התראת בדיקה.',
          });
        }
        return;
      }
      setTestResult({
        kind: 'ok',
        body: data.notification_body ?? '',
        slot: data.slot ?? '',
        usedFallback: Boolean(data.used_fallback_habit),
        pendingTasksCount: Number(data.pending_tasks_count ?? 0),
        eligibleHabitsCount: Number(data.eligible_habits_count ?? 0),
        insertedId: data.inserted_notification?.id ?? null,
        insertedArchivedAt: data.inserted_notification?.archived_at ?? null,
        recentCount: Number(data.recent_notifications_count ?? 0),
        recent: Array.isArray(data.recent_notifications) ? data.recent_notifications : [],
        targetUserId: data.target_user_id ?? '',
      });
    } catch (e) {
      setTestResult({
        kind: 'error',
        message: e instanceof Error ? e.message : 'שגיאת רשת',
      });
    } finally {
      setTesting(false);
    }
  }

  // אותו כפתור שמירה בשתי הלשוניות שיש בהן מה לשנות
  const saveBar = (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.15 }}
      className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <button
        type="button"
        disabled={saving || !dirty}
        onClick={() => void save()}
        className="inline-flex items-center justify-center gap-2 rounded-2xl bg-linear-to-l from-primary-700 to-secondary-700 px-6 py-3.5 text-base font-bold text-on-dark shadow-lg shadow-primary-600/25 transition hover:brightness-105 disabled:opacity-45"
      >
        <Bell className="h-5 w-5" aria-hidden />
        {saving ? 'שומרים…' : 'שמירת העדפות'}
      </button>
      {savedAt && !dirty ? (
        <p className="text-center text-sm font-medium text-primary-800 sm:text-start">נשמר בהצלחה</p>
      ) : null}
      {error ? (
        <p className="text-center text-sm font-medium text-coral-600 sm:text-start" role="alert">
          {error}
        </p>
      ) : null}
    </motion.div>
  );

  return (
    <MemberPage>
        <MemberPageHeader
          title="התראות מאלמוג"
          subtitle="עדכונים קצרים מאלמוג מחוץ לצ׳אט: כשמפספסים יום במסע, כשיש רצף ימים או כשחסר עדכון משקל. כאן בוחרים כמה ואיך."
          icon={<Bell className="h-6 w-6" />}
          back={{ href: '/profile', label: 'לפרופיל', ariaLabel: 'חזרה לפרופיל' }}
        />

        <SectionTabs
          label="אזורי ההתראות"
          tabs={[
            {
              id: 'messages',
              label: 'הודעות',
              panel: (
                <>
        <section>
        <h2 className="sr-only">אילו הודעות לקבל</h2>
          <div className="crystal-surface divide-y divide-primary-950/10 rounded-[22px]">
          <div className={cn('p-4')}>
            <div className="flex items-start gap-3">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary-500/20 text-primary-900">
                <BellOff className="size-5" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-black text-ink">פחות הודעות מעודדות</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  בלי תזכורות חיצוניות: חגיגות רצף, חזרה למסע וניצחונות קטנים. הצ׳אט עם אלמוג נשאר זמין תמיד.
                </p>
              </div>
              <SettingSwitch checked={avoidPush} onToggle={() => setAvoidPush((v) => !v)} label="להפחית תזכורות מאלמוג" onClass="bg-primary-500" />
            </div>
          </div>
          <div className={cn('p-4', avoidPush && 'opacity-75')}>
            <div className="flex items-start gap-3">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-secondary-500/20 text-secondary-900">
                <Scale className="size-5" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-black text-ink">תזכורות לעדכון משקל</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  תזכורת עדינה אחרי כמה ימים בלי דיווח, רק אם זה רלוונטי למסע שלך.
                </p>
              </div>
              <SettingSwitch checked={weightReminders} onToggle={() => setWeightReminders((v) => !v)} disabled={avoidPush} label="לאפשר תזכורות משקל" onClass="bg-secondary-500" />
            </div>
            {avoidPush ? (
              <p className="mt-2 text-xs text-ink-soft">
                כש&quot;פחות הודעות&quot; דלוק, כל סוגי ההתראות האלה כבויות, כולל משקל.
              </p>
            ) : null}
          </div>
          <div className={cn('p-4')}>
            <div className="flex items-start gap-3">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary-500/20 text-primary-900">
                <Shield className="size-5" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-black text-ink">רגע לפני: מגע עדין מראש</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  אלמוג יכול לשלוח הודעה קטנה <strong>לפני</strong> זמנים שקשה לך, לא במקום SOS, אלא כדי לעזור לעצור רגע לפני ש&quot;בורחים&quot;. רק אם אתה מאשר, ובלי יותר מ-3 בשבוע.
                </p>
              </div>
              <SettingSwitch checked={guardianOptedIn} onToggle={() => void saveGuardianOptIn(!guardianOptedIn)} disabled={guardianSaving} label="לאפשר מגע רגע לפני" onClass="bg-primary-500" />
            </div>
            {guardianSaving ? <p className="mt-2 text-xs text-ink-soft">שומר…</p> : null}
            {guardianError ? (
              <p className="mt-2 text-xs font-medium text-coral-700" role="alert">
                {guardianError}
              </p>
            ) : null}
            <p className="mt-2 text-xs leading-relaxed text-ink-soft">
              SOS (&quot;רגע… קשה לי&quot;) תמיד זמין, גם כשהמגע היזום כבוי. אפשר גם להפעיל אחרי SOS ראשון מהפופאפ.
            </p>
          </div>
          </div>
        </section>

        {saveBar}

        <LeafDivider />

        <section aria-label="בדיקת התראות">
          <FoldCard icon={<Send className="size-4" />} title="שליחת התראת בדיקה" meta="לוודא שההודעות מגיעות לפעמון">
          <p className="text-sm leading-relaxed text-ink-soft">
            לחיצה שולחת מיד התראה אמיתית מאלמוג לפעמון שלך, בלי להמתין לתזמון.
          </p>
          <button
            type="button"
            disabled={testing}
            onClick={() => void sendTestNotification()}
            className={cn(
              'inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-black text-on-dark transition',
              testing
                ? 'bg-primary-700/70 cursor-wait'
                : 'bg-linear-to-l from-primary-700 to-secondary-700 hover:brightness-105 shadow-lg shadow-primary-600/25 active:scale-[0.98]'
            )}
          >
            {testing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                שולחים…
              </>
            ) : (
              <>
                <Send className="h-4 w-4" aria-hidden />
                שלחו לי התראת בדיקה עכשיו
              </>
            )}
          </button>

          {avoidPush ? (
            <p className="text-xs text-accent-800 bg-accent-400/20 rounded-xl px-3 py-2">
              שימו לב: ההעדפה &quot;פחות הודעות מעודדות&quot; דלוקה, ולכן ה-CRON האוטומטי
              מדלג עליכם. הבדיקה הידנית כאן עוקפת את ההעדפה כדי לוודא שהזרימה עובדת.
            </p>
          ) : null}

          {testResult?.kind === 'ok' ? (
            <div className="rounded-2xl border-2 border-primary-400 bg-background-card px-4 py-3 text-start space-y-2">
              <p className="text-xs font-black text-primary-800">
                ✓ ההתראה נשלחה ({testResult.slot}
                {testResult.usedFallback ? ' · פלייסהולדר' : ''})
              </p>
              <p className="text-xs font-semibold text-ink-faint">
                {testResult.pendingTasksCount > 0
                  ? `${testResult.pendingTasksCount} משימות פתוחות`
                  : 'אין משימות פתוחות'}
                {' · '}
                {testResult.eligibleHabitsCount > 0
                  ? `${testResult.eligibleHabitsCount} הרגלים`
                  : 'אין הרגלים תואמים'}
              </p>
              <p className="text-sm leading-relaxed text-ink whitespace-pre-wrap pt-1 border-t border-primary-100 pt-2">
                {testResult.body}
              </p>

              <div className="mt-3 pt-3 border-t border-primary-100 space-y-1.5">
                <p className="text-xs font-black text-ink-soft">
                  בדיקה: מה ב-DB עכשיו (admin, עוקף RLS):
                </p>
                <p className="text-xs text-ink-soft font-mono break-all">
                  inserted_id: {testResult.insertedId ?? '(לא הוחזר)'}
                </p>
                {testResult.insertedArchivedAt ? (
                  <p className="text-xs font-bold text-coral-600">
                    ⚠️ ההתראה נוצרה עם archived_at, לא תופיע בפעמון!
                  </p>
                ) : null}
                <p className="text-xs text-ink-soft">
                  סך התראות אחרונות שלך ב-DB: <strong>{testResult.recentCount}</strong>
                </p>
                {testResult.recent.length > 0 ? (
                  <ul className="text-xs text-ink-soft space-y-0.5">
                    {testResult.recent.map((r) => (
                      <li key={r.id} className="font-mono flex gap-1">
                        <span className={r.archived_at ? 'text-coral-500' : 'text-primary-800'}>
                          {r.archived_at ? '🗄️' : '📬'}
                        </span>
                        <span className="truncate">
                          {new Date(r.created_at).toLocaleTimeString('he-IL', {
                            timeZone: 'Asia/Jerusalem',
                          })}
                          {' · '}
                          {r.type}
                          {' · '}
                          {r.is_read ? 'נקרא' : 'חדש'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs font-bold text-coral-600">
                    ⚠️ אין שום התראה ב-DB עבור המשתמש שלך! משהו מוחק אותן.
                  </p>
                )}
                <p className="text-xs text-ink-faint pt-1">
                  user_id: <span className="font-mono">{testResult.targetUserId}</span>
                </p>
              </div>

              <p className="text-xs text-primary-800 pt-2 font-bold">
                פתחו את הפעמון עכשיו. ההתראה האחרונה אמורה להופיע שם.
              </p>
            </div>
          ) : null}

          {testResult?.kind === 'blocked' ? (
            <div className="rounded-2xl border border-accent-300 bg-accent-500/20 px-4 py-3 text-start">
              <p className="text-xs font-bold text-accent-800">
                נחסם על-ידי gate ({testResult.reason})
              </p>
              {testResult.hint ? (
                <p className="mt-1.5 text-sm leading-relaxed text-accent-900">
                  {testResult.hint}
                </p>
              ) : null}
            </div>
          ) : null}

          {testResult?.kind === 'error' ? (
            <div className="rounded-2xl border border-coral-300 bg-coral-50/90 px-4 py-3 text-start">
              <p className="text-sm font-bold text-coral-700" role="alert">
                ✗ {testResult.message}
              </p>
              <p className="text-xs text-coral-600 mt-1">
                בדקו את הקונסול ב-DevTools (Network) לפרטים נוספים.
              </p>
            </div>
          ) : null}
          </FoldCard>
        </section>

        <p className="text-xs leading-relaxed text-ink-faint px-1">
          שינויים נכנסים לתוקף בתזמון הריצה היומית של המערכת ובהתאם לפעילות האחרונה שלך.
          אין להתראות האלה השפעה על שיעורים, מסע או צ׳אט ישיר עם אלמוג.
        </p>
                </>
              ),
            },
            {
              id: 'tone',
              label: 'סגנון השיחה',
              panel: (
                <>
        <section>
        <h2 className="sr-only">סגנון השיחה</h2>
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.04 }}
          className="crystal-surface rounded-[22px] p-4 space-y-4"
        >
          <div className="flex gap-3">
            <motion.div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-dark"
              style={{
                background: 'linear-gradient(145deg, #7c3aed, #a855f7)',
                boxShadow: '0 6px 18px rgba(124,58,237,0.35)',
              }}
            >
              <MessageCircle className="h-5 w-5" aria-hidden />
            </motion.div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-black text-ink">איך אלמוג מדבר איתכם</h3>
              <p className="mt-1 text-sm text-ink-soft leading-relaxed">
                בוחרים טון: חבר, עדין או ישיר. משפיע על התראות ועל הצ׳אט.
              </p>
              <details className="group mt-2 text-xs text-ink-soft" data-testid="quality-check-info">
                <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 rounded-lg text-iris-700 hover:text-iris-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-iris-400">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  חלק מההתראות ומהתשובות עוברות בקרת איכות אוטומטית
                  <span className="text-ink-400 group-open:hidden" aria-hidden>ⓘ</span>
                </summary>
                <p className="mt-1 border-s-2 border-s-iris-600 ps-3 leading-relaxed text-ink-soft">
                  לפני שחלק מההתראות יוצאות, בקרת איכות אוטומטית בודקת דקדוק, פנייה ומגדר נכונים, שימוש בשם
                  הנכון, משפטים שבורים או לא הגיוניים ובלבול בפרטים בתוך הטקסט. גם חלק מהתשובות של אלמוג בצ׳אט
                  נבדקות כך מיד אחרי שנכתבו. השם הפרטי מוסתר בבקרה ולא נשלח שום פרט מזהה. התיקונים נשמרים בלי שם ובלי מזהה משתמש, כדי שהניסוח
                  ישתפר עם הזמן.
                </p>
              </details>
            </div>
          </div>

          <motion.div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="סגנון ליווי">
            {COACHING_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={coachingStyle === opt.id}
                onClick={() => setCoachingStyle(opt.id)}
                className={cn(
                  'rounded-2xl border px-3 py-3 text-start transition',
                  coachingStyle === opt.id
                    ? 'border-iris-500 bg-iris-500/15 ring-2 ring-iris-400/50'
                    : 'border-primary-950/10 bg-surface-sunken/60 hover:border-iris-200'
                )}
              >
                <span className="block text-sm font-bold text-ink">{opt.label}</span>
                <span className="mt-0.5 block text-xs text-ink-soft">{opt.hint}</span>
              </button>
            ))}
          </motion.div>

          <label className="block space-y-1.5">
            <span className="text-sm font-semibold text-ink">שעת הגעה לעבודה (אופציונלי)</span>
            <span className="block text-xs text-ink-faint leading-relaxed">
              מגע קצר לפני ההגעה. התזמון מקורב (בדיקה כל ~30 דק׳).
            </span>
            <input
              type="time"
              value={workArrivalTime}
              onChange={(e) => setWorkArrivalTime(e.target.value)}
              className="w-full max-w-40 rounded-xl border border-hairline bg-background-card px-3 py-2.5 text-sm font-medium text-ink"
            />
          </label>
        </motion.section>
        </section>

        {saveBar}
                </>
              ),
            },
            {
              id: 'done',
              label: 'מה עשיתי',
              panel: (
                <>
        <AlmogAgentPanel />
                </>
              ),
            },
          ]}
        />
    </MemberPage>
  );
}
