'use client';

import { useCallback, useEffect, useState } from 'react';
import { ParentAccountNotice } from '@/lib/module-api/legal/components-legal-ParentAccountNotice';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Download, Trash2, Shield, Loader2, Mail, Lock, CheckCircle2, XCircle } from 'lucide-react';
import { AnimatedDialog } from '@/components/shared/AnimatedDialog';
import { ToastContainer, useToast } from '@/components/shared/Toast';
import { TranscriptAccessRequestDialog } from '@/components/settings/TranscriptAccessRequestDialog';
import {
  TranscriptAccessTransparencyPanel,
} from '@/components/settings/TranscriptAccessTransparencyPanel';
import type { TranscriptAccessGrant } from '@/lib/module-api/privacy-retention/lib-privacy-transcript-access-grants';
import type { ProfileGender } from '@/lib/module-api/privacy-retention/lib-privacy-gender-hebrew';
import { signOutClient } from '@/lib/auth/sign-out-client';
import { LegalLinksRow } from '@/lib/module-api/legal/components-legal-LegalLinksRow';
import { HealthConsentSection } from '@/components/settings/HealthConsentSection';
import { RetentionChoiceSection } from '@/components/settings/RetentionChoiceSection';
import { MemberPage, MemberPageHeader } from '@/components/shared/MemberPage';
import { CardSeam } from '@/components/shared/SectionTitle';
import { SectionTabs } from '@/components/shared/SectionTabs';
import { StepUpDialog } from '@/components/admin/StepUpDialog';

type PrivacySettingsClientProps = {
  email: string;
};

type PendingRequest = {
  id: string;
  session_id: string | null;
  reason: string;
  created_at: string;
  expires_at: string;
};

export function PrivacySettingsClient({ email }: PrivacySettingsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [transcriptConsent, setTranscriptConsent] = useState<boolean | null>(null);
  const [transcriptLoading, setTranscriptLoading] = useState(true);
  const [transcriptSaving, setTranscriptSaving] = useState(false);
  const [pendingRequests, setPendingRequests] = useState<PendingRequest[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [denyDetailId, setDenyDetailId] = useState<string | null>(null);
  const [denyReason, setDenyReason] = useState('');
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);
  const [gender, setGender] = useState<ProfileGender>(null);
  const [activeGrants, setActiveGrants] = useState<TranscriptAccessGrant[]>([]);
  const [stepUpPurpose, setStepUpPurpose] = useState<'account.export' | 'account.delete' | null>(null);
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [requestDialogTarget, setRequestDialogTarget] = useState<PendingRequest | null>(null);
  const toast = useToast();

  const loadTranscriptConsent = useCallback(async () => {
    setTranscriptLoading(true);
    try {
      const highlight = searchParams.get('transcript_request');
      const url = highlight
        ? `/api/v1/account/transcript-access-consent?mark_viewed=${encodeURIComponent(highlight)}`
        : '/api/v1/account/transcript-access-consent';
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json()) as {
        granted?: boolean;
        gender?: ProfileGender;
        pending_requests?: PendingRequest[];
        active_grants?: TranscriptAccessGrant[];
      };
      if (res.ok) {
        setTranscriptConsent(data.granted === true);
        setGender(data.gender ?? null);
        setPendingRequests(data.pending_requests ?? []);
        setActiveGrants(data.active_grants ?? []);
      }
    } finally {
      setTranscriptLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    void loadTranscriptConsent();
  }, [loadTranscriptConsent]);

  useEffect(() => {
    const highlight = searchParams.get('transcript_request');
    if (!highlight || transcriptLoading) return;
    const req = pendingRequests.find((r) => r.id === highlight);
    if (req) {
      setRequestDialogTarget(req);
      setRequestDialogOpen(true);
    }
  }, [searchParams, pendingRequests, transcriptLoading]);

  const reloadTranscriptState = useCallback(async () => {
    await loadTranscriptConsent();
  }, [loadTranscriptConsent]);

  const handleTranscriptConsentToggle = async (granted: boolean) => {
    if (!granted && transcriptConsent) {
      setRevokeConfirmOpen(true);
      return;
    }
    await applyTranscriptConsent(granted);
  };

  const applyTranscriptConsent = async (granted: boolean) => {
    setTranscriptSaving(true);
    try {
      const res = await fetch('/api/v1/account/transcript-access-consent', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ granted }),
      });
      if (!res.ok) throw new Error('עדכון נכשל');
      setTranscriptConsent(granted);
      setRevokeConfirmOpen(false);
      toast.success(
        granted ? 'הסכמה גלובלית אושרה' : 'הסכמה גלובלית בוטלה',
        granted
          ? 'צוות NuraWell יכול לצפות בתמלילים. פרטים בטבלת השקיפות.'
          : 'גישת הצוות הוגבלה מחדש.',
      );
      await reloadTranscriptState();
    } catch {
      toast.error('עדכון נכשל', 'עדכון הסכמת תמליל נכשל');
    } finally {
      setTranscriptSaving(false);
    }
  };

  const resolveRequest = async (
    requestId: string,
    approve: boolean,
    denialReason?: string,
  ) => {
    setResolvingId(requestId);
    try {
      const res = await fetch('/api/v1/account/transcript-access-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          approve,
          ...(approve ? {} : { denialReason: denialReason?.trim() || undefined }),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        approved?: boolean;
        access_until?: string | null;
        active_grants?: TranscriptAccessGrant[];
      };
      if (!res.ok) throw new Error(data.error ?? 'פעולה נכשלה');
      setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
      setDenyDetailId(null);
      setDenyReason('');
      setRequestDialogOpen(false);
      setRequestDialogTarget(null);
      if (data.active_grants) setActiveGrants(data.active_grants);
      if (approve) {
        toast.success(
          'הגישה אושרה',
          data.access_until
            ? `צוות NuraWell יכול לצפות עד ${new Date(data.access_until).toLocaleString('he-IL')}.`
            : 'הגישה אושרה בהצלחה.',
        );
      } else {
        toast.info('הבקשה נדחתה', 'צוות NuraWell לא יוכל לצפות בתמליל זה.');
      }
      await reloadTranscriptState();
      const highlight = searchParams.get('transcript_request');
      if (highlight === requestId) {
        router.replace('/settings/privacy');
      }
    } catch {
      toast.error('טיפול בבקשה נכשל', 'אפשר לנסות שוב או לפנות לתמיכה.');
    } finally {
      setResolvingId(null);
    }
  };

  const highlightedRequest = searchParams.get('transcript_request');

  const handleExport = async () => {
    setExportError(null);
    setExporting(true);
    try {
      const res = await fetch('/api/v1/account/export');
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        if (data.error === 'stepup_required') { setExportError('צריך לאמת זהות שוב: עם מפתח גישה, או להתחבר מחדש ולנסות שוב.'); setStepUpPurpose('account.export'); return; }
        throw new Error(data.message ?? data.error ?? 'ייצוא נכשל');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nurawell-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'ייצוא נכשל');
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    setDeleteError(null);
    setDeleting(true);
    try {
      const res = await fetch('/api/v1/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm_email: confirmEmail.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok && data.error === 'stepup_required') { setDeleteError('צריך לאמת זהות שוב: עם מפתח גישה, או להתחבר מחדש ולנסות שוב.'); setStepUpPurpose('account.delete'); return; }
      if (!res.ok) throw new Error(data.message ?? data.error ?? 'מחיקה נכשלה');

      await signOutClient('/');
      router.push('/');
      router.refresh();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'מחיקה נכשלה');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <MemberPage>
      <ToastContainer toasts={toast.toasts} onDismiss={toast.dismiss} />
      <StepUpDialog
        open={stepUpPurpose !== null}
        variant="user"
        purpose={stepUpPurpose ?? 'account.export'}
        reason={stepUpPurpose === 'account.delete' ? 'אימות לפני מחיקת החשבון' : 'אימות לפני ייצוא הנתונים'}
        onClose={() => setStepUpPurpose(null)}
        onVerified={() => {
          const purpose = stepUpPurpose;
          setStepUpPurpose(null);
          if (purpose === 'account.delete') void handleDelete();
          else void handleExport();
        }}
      />
      <MemberPageHeader
        title="פרטיות ונתונים"
        subtitle={
          <>
            כאן אפשר לייצא עותק של הנתונים השמורים עליך, או לבקש מחיקת חשבון, לפי חוק הגנת הפרטיות (תיקון 13). לשאלות נוספות:{' '}
            <a href="mailto:privacy@nurawell.ai" className="font-bold underline">
              privacy@nurawell.ai
            </a>
          </>
        }
        icon={<Shield className="h-6 w-6" />}
        back={{ href: '/profile', label: 'לפרופיל', ariaLabel: 'חזרה לפרופיל' }}
      />

        <SectionTabs
          label="אזורי הפרטיות"
          openTab={highlightedRequest ? 'sharing' : null}
          tabs={[
            {
              id: 'my-data',
              label: 'הנתונים שלי',
              panel: (
                <>
      <section>
        <h2 className="sr-only">הנתונים שלי</h2>
      <section className="crystal-surface rounded-[22px] p-4 space-y-3">
        <h3 className="font-display text-base font-black text-ink flex items-center gap-2">
          <Download className="w-4 h-4 text-primary-600" />
          ייצוא נתונים (ניידות)
        </h3>
        <p className="text-sm text-ink-soft">
          הורדת קובץ JSON עם הפרופיל, ההסכמות, ההתקדמות, השיחות והנתונים הקשורים לחשבונך.
        </p>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting}
          className="w-full min-h-[48px] rounded-xl font-bold text-on-dark bg-(image:--brand-fill) disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {exporting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-4 h-4" />}
          הורד את הנתונים שלי
        </button>
        {exportError ? <p className="text-sm font-semibold text-coral-600">{exportError}</p> : null}
      </section>

      <CardSeam />

      <HealthConsentSection
        gender={gender}
        onToast={(msg, kind) => (kind === 'success' ? toast.success(msg) : toast.error(msg))}
      />

      <CardSeam />

      <ParentAccountNotice />
      </section>
                </>
              ),
            },
            {
              id: 'sharing',
              label: 'שמירה ושיתוף',
              count: pendingRequests.length,
              panel: (
                <>
      <section>
        <h2 className="sr-only">שמירה ושיתוף</h2>
      <RetentionChoiceSection onToast={(msg, kind) => (kind === 'success' ? toast.success(msg) : toast.error(msg))} />

      <CardSeam />

      <section className="crystal-surface rounded-[22px] p-4 space-y-3">
        <h3 className="font-display text-base font-black text-ink flex items-center gap-2">
          <Lock className="w-4 h-4 text-iris-600" />
          גישת צוות לתמלילי שיחה
        </h3>
        <p className="text-sm text-ink-soft leading-relaxed">
          כברירת מחדל, צוות התמיכה <strong>לא</strong> יכול לצפות בתמלילי השיחות שלך. ניתן לאשר גישה
          גלובלית (למקרי תמיכה), או לאשר/לדחות בקשות ספציפיות.
        </p>
        {transcriptLoading ? (
          <div className="flex justify-center py-4">
            <Loader2 className="w-5 h-5 animate-spin text-ink-faint" />
          </div>
        ) : (
          <>
            <label className="flex items-start gap-3 rounded-xl border border-hairline bg-glass-hi/80 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={transcriptConsent === true}
                disabled={transcriptSaving}
                onChange={(e) => void handleTranscriptConsentToggle(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-hairline"
              />
              <span className="min-w-0 flex-1 text-sm text-ink-soft">
                <span className="font-bold text-ink block mb-0.5">
                  אישרתי לצוות NuraWell לצפות בתמלילי השיחות שלי
                </span>
                ניתן לבטל בכל עת. הצוות יקבל התראה על ביטול. כל גישה נרשמת ביומן audit פנימי.
              </span>
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-accent-800/70" aria-hidden />
            </label>

            {transcriptConsent ? (
              <button
                type="button"
                disabled={transcriptSaving}
                onClick={() => setRevokeConfirmOpen(true)}
                className="w-full min-h-[44px] rounded-xl border border-coral-200 bg-glass-rose/80 px-4 py-2 text-sm font-bold text-coral-800 disabled:opacity-50"
              >
                ביטול האישור לגישת צוות
              </button>
            ) : null}

            {activeGrants.length > 0 ? (
              <TranscriptAccessTransparencyPanel grants={activeGrants} className="mt-2" />
            ) : null}

            {pendingRequests.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-bold text-accent-900">בקשות ממתינות לאישור</p>
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className={`flex items-start gap-3 rounded-xl border p-3 ${
                      highlightedRequest === req.id
                        ? 'border-iris-300 bg-glass-hi'
                        : 'border-hairline bg-glass-hi/80'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-ink-500 mb-1">
                        נשלח {new Date(req.created_at).toLocaleString('he-IL')}
                      </p>
                      <p className="text-sm text-ink-800 mb-2">{req.reason}</p>
                      {denyDetailId === req.id ? (
                        <div className="mb-2 space-y-2">
                          <label className="block text-xs font-semibold text-ink-700">
                            הסבר לדחייה (אופציונלי)
                          </label>
                          <textarea
                            value={denyReason}
                            onChange={(e) => setDenyReason(e.target.value)}
                            rows={2}
                            className="w-full rounded-lg border border-hairline bg-glass/80 px-2 py-1.5 text-sm text-ink-800"
                            placeholder="למשל: עדיף לי לא לשתף את השיחה הזו"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={resolvingId === req.id}
                              onClick={() => void resolveRequest(req.id, false, denyReason)}
                              className="inline-flex items-center gap-1 rounded-lg bg-coral-700 px-3 py-1.5 text-xs font-bold text-on-dark disabled:opacity-50"
                            >
                              שלח דחייה
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDenyDetailId(null);
                                setDenyReason('');
                              }}
                              className="rounded-lg border border-ink-300 px-3 py-1.5 text-xs font-semibold text-ink-600"
                            >
                              ביטול
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={resolvingId === req.id}
                            onClick={() => {
                              setRequestDialogTarget(req);
                              setRequestDialogOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-iris-600 px-3 py-1.5 text-xs font-bold text-on-dark disabled:opacity-50"
                          >
                            פרטים ואישור
                          </button>
                          <button
                            type="button"
                            disabled={resolvingId === req.id}
                            onClick={() => void resolveRequest(req.id, true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-bold text-on-dark disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            אשר
                          </button>
                          <button
                            type="button"
                            disabled={resolvingId === req.id}
                            onClick={() => void resolveRequest(req.id, false)}
                            className="inline-flex items-center gap-1 rounded-lg border border-coral-300 bg-glass/80 px-3 py-1.5 text-xs font-bold text-coral-700 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            דחה
                          </button>
                          <button
                            type="button"
                            disabled={resolvingId === req.id}
                            onClick={() => {
                              setDenyDetailId(req.id);
                              setDenyReason('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-ink-300 bg-glass/80 px-3 py-1.5 text-xs font-bold text-ink-700 disabled:opacity-50"
                          >
                            דחה עם הסבר
                          </button>
                        </div>
                      )}
                    </div>
                    <Shield className="mt-0.5 h-5 w-5 shrink-0 text-accent-800/70" aria-hidden />
                  </div>
                ))}
              </div>
            ) : null}
          </>
        )}
      </section>
      </section>
                </>
              ),
            },
            {
              id: 'delete-account',
              label: 'מחיקת חשבון',
              panel: (
                <>
      <section>
        <h2 className="sr-only">סגירת החשבון</h2>
      <section className="rounded-[22px] p-5 border border-coral-300/70 bg-coral-500/10">
        <h3 className="font-bold text-coral-900 flex items-center gap-2">
          <Trash2 className="w-4 h-4" />
          מחיקת חשבון
        </h3>
        <p className="text-sm text-coral-900/80 mt-2 leading-relaxed">
          פעולה זו <strong>בלתי הפיכה</strong>. יימחקו החשבון, הפרופיל, המסע, השיחות, ההתראות וכל
          הנתונים האישיים, למעט מה שאנו מחויבים לשמור על-פי דין. פרטים ב{' '}
          <Link href="/privacy" className="underline font-semibold">
            מדיניות הפרטיות §11
          </Link>
          .
        </p>
        <button
          type="button"
          onClick={() => {
            setConfirmEmail('');
            setDeleteError(null);
            setDeleteOpen(true);
          }}
          className="mt-4 w-full min-h-[48px] rounded-xl font-bold text-coral-800 border border-coral-300 bg-background-card hover:bg-coral-50"
        >
          מחיקת החשבון שלי
        </button>
      </section>
      </section>
                </>
              ),
            },
          ]}
        />

      <LegalLinksRow tone="light" />

      <TranscriptAccessRequestDialog
        open={requestDialogOpen && Boolean(requestDialogTarget)}
        request={requestDialogTarget}
        gender={gender}
        busy={Boolean(resolvingId)}
        onApprove={(id) => void resolveRequest(id, true)}
        onDeny={(id, reason) => void resolveRequest(id, false, reason)}
        onClose={() => {
          if (resolvingId) return;
          setRequestDialogOpen(false);
          setRequestDialogTarget(null);
        }}
      />

      <AnimatedDialog
        open={revokeConfirmOpen}
        onClose={() => !transcriptSaving && setRevokeConfirmOpen(false)}
        zIndex={280}
        aria-labelledby="revoke-transcript-title"
        variant="sheet"
        mobileChromePadding
        backdropClassName="absolute inset-0 bg-ink-900/45"
        panelClassName="crystal-surface max-w-md rounded-2xl p-5 shadow-2xl sm:rounded-2xl"
      >
        <h3 id="revoke-transcript-title" className="text-lg font-black text-ink">
          לבטל את האישור?
        </h3>
        <p className="mt-2 text-sm text-ink-soft leading-relaxed">
          צוות NuraWell לא יוכל לצפות בתמלילי השיחות שלך (אלא אם יינתן אישור מחדש). מנהלי המערכת יקבלו
          התראה על הביטול.
        </p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => void applyTranscriptConsent(false)}
            disabled={transcriptSaving}
            className="flex-1 min-h-[44px] rounded-xl font-bold text-on-dark bg-coral-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {transcriptSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            כן, בטל אישור
          </button>
          <button
            type="button"
            onClick={() => setRevokeConfirmOpen(false)}
            disabled={transcriptSaving}
            className="px-4 min-h-[44px] rounded-xl font-bold border border-hairline text-ink-soft"
          >
            השאר מאושר
          </button>
        </div>
      </AnimatedDialog>

      <AnimatedDialog
        open={deleteOpen}
        onClose={() => !deleting && setDeleteOpen(false)}
        zIndex={280}
        aria-labelledby="delete-account-title"
        variant="sheet"
        mobileChromePadding
        backdropClassName="absolute inset-0 bg-ink-900/45"
        panelClassName="crystal-surface max-w-md rounded-2xl p-5 shadow-2xl sm:rounded-2xl"
      >
            <h3 id="delete-account-title" className="text-lg font-black text-ink">
              מחיקת חשבון לצמיתות
            </h3>
            <p className="mt-2 text-sm text-ink-soft leading-relaxed">
              כל הנתונים ב־<bdi className="font-semibold">NuraWell</bdi> יימחקו: פרופיל, מדדים, שיחות, יומנים והתקדמות. אי אפשר לשחזר אותם.
            </p>
            <ul className="mt-2 list-disc ps-5 text-sm text-ink-soft leading-relaxed space-y-1">
              <li>אם יש לך גישה למוצרים אחרים של חברת האם, החשבון המרכזי נשאר בשבילם.</li>
              <li>אם לא, החשבון המרכזי יימחק אחרי 30 יום. עד אז אפשר לבטל את זה באזור האישי באתר חברת האם.</li>
              <li>נשמרת רשומה משפטית מינימלית ומוצפנת (פרטי זיהוי בסיסיים, קבלות, אישורי תנאים והסכמות ומועדי המחיקה), ל־7 שנים ולא לשיווק.</li>
            </ul>
            <p className="mt-2 text-sm text-ink-soft leading-relaxed">לאישור, יש להזין את כתובת האימייל שלך:</p>
            <label className="block mt-4">
              <span className="text-xs font-bold text-ink-soft flex items-center gap-1 mb-1">
                <Mail className="w-3 h-3" />
                {email}
              </span>
              <input
                type="email"
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                className="w-full rounded-xl border border-hairline px-3 py-2 text-sm"
                dir="ltr"
                autoComplete="email"
                placeholder={email}
                disabled={deleting}
              />
            </label>
            {deleteError ? <p className="mt-2 text-sm font-semibold text-coral-600">{deleteError}</p> : null}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting || !confirmEmail.trim()}
                className="flex-1 min-h-[44px] rounded-xl font-bold text-on-dark bg-coral-700 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {deleting ? 'מוחק…' : 'מחק לצמיתות'}
              </button>
              <button
                type="button"
                onClick={() => !deleting && setDeleteOpen(false)}
                disabled={deleting}
                className="px-4 min-h-[44px] rounded-xl font-bold border border-hairline text-ink-soft"
              >
                ביטול
              </button>
            </div>
      </AnimatedDialog>
    </MemberPage>
  );
}
