'use client';

import { piiFetch } from '@/lib/platform/access/pii-fetch';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  MessageSquare,
  Calendar,
  Trash2,
  Lock,
  Unlock,
  Download,
  Copy,
  Send,
  Shield,
  Search,
  Printer,
  FileJson,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Clock,
  XCircle,
  Ban,
} from 'lucide-react';
import { glassCardStyle, glassPanelStyle } from '@/lib/module-api/site-content/components-media-manager-glass-styles';
import { buildChatSessionListTitle } from '@/lib/module-api/agent/lib-ai-chat-sessions-session-list-title';
import { formatTranscriptForLlm } from '@/lib/module-api/agent/lib-ai-chat-sessions-format-transcript';
import type {
  TranscriptAccessInsight,
  TranscriptAccessTimelineStep,
} from '@/lib/admin/transcript-access-timeline';
import { TranscriptAccessStatusPanel } from '@/components/admin/TranscriptAccessStatusPanel';
import { TranscriptAccessCountdown } from '@/components/admin/TranscriptAccessCountdown';
import { ConfirmDialog, type ConfirmDialogTone } from '@/components/admin/ConfirmDialog';
import { ErrorState } from '@/components/ui';

type TranscriptAccessStatus =
  | 'granted_global'
  | 'granted_session'
  | 'pending'
  | 'denied'
  | 'none';

type ChatSessionRow = {
  id: string;
  status: string;
  title: string | null;
  summary: string | null;
  preview_text: string | null;
  message_count?: number;
  live_conversation_file: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  transcript_access?: TranscriptAccessStatus;
  transcript_access_until?: string | null;
  access_timeline?: TranscriptAccessTimelineStep[];
  access_insight?: TranscriptAccessInsight | null;
};

type PeriodicRow = {
  type: string;
  period_key: string;
  session_count: number;
  ai_insight: string;
  updated_at: string;
};

type ChatMemoryResp = {
  rollup: string | null;
  sessions: ChatSessionRow[];
  periodic_summaries: PeriodicRow[];
  transcript_global_consent?: boolean;
};

type TranscriptTurn = {
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at: string;
};

const TYPE_LABELS: Record<string, string> = {
  daily: 'יומי',
  weekly: 'שבועי',
  monthly: 'חודשי',
  bi_monthly: 'דו-חודשי',
  quarterly: 'רבעוני',
  semi_annual: 'חצי שנתי',
  annual: 'שנתי',
};

const ACCESS_LABELS: Record<TranscriptAccessStatus, string> = {
  granted_global: 'אושר (גלובלי)',
  granted_session: 'אושר (שיחה)',
  pending: 'ממתין לאישור',
  denied: 'נדחה',
  none: 'לא מאושר',
};

const API_ERRORS: Record<string, string> = {
  already_granted: 'כבר יש אישור לצפות בשיחה הזאת.',
  already_pending: 'כבר נשלחה בקשה, והיא מחכה לתשובת המשתמש.',
  cooldown: 'כבר נשלחה בקשה לשיחה הזאת לאחרונה. אפשר לנסות שוב מאוחר יותר.',
  notification_failed: 'הבקשה נוצרה, אבל ההתראה למשתמש לא נשלחה.',
  no_pending_request: 'אין בקשה פתוחה לביטול.',
  transcript_access_denied: 'אין עדיין אישור מהמשתמש לצפות בשיחה.',
  reason_required: 'צריך לכתוב סיבה, לפחות 8 תווים.',
  reason_too_short: 'צריך לכתוב סיבה, לפחות 8 תווים.',
  profile_update_read_only: 'זו שיחת עדכון פרופיל, ואי אפשר לשנות אותה.',
  not_found: 'השיחה לא נמצאה. ייתכן שכבר נמחקה.',
};

/** Server codes and English errors become plain Hebrew; a Hebrew message from the server passes through. */
function failure(body: { error?: string; message?: string } | null, fallback: string): Error {
  const known = body?.error ? API_ERRORS[body.error] : undefined;
  return new Error(known ?? [body?.message, body?.error].find((t) => t && /[א-ת]/.test(t)) ?? fallback);
}
const errorText = (e: unknown, fallback: string) => (e instanceof Error && /[א-ת]/.test(e.message) ? e.message : fallback);

function fmt(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('he-IL', {
      timeZone: 'Asia/Jerusalem',
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function sessionListLabel(s: ChatSessionRow): string {
  return buildChatSessionListTitle({
    title: s.title,
    summary: s.summary,
    preview_text: s.preview_text,
    created_at: s.created_at,
  });
}

function sessionFullTitle(s: ChatSessionRow): string {
  if (s.title?.trim()) return s.title.trim();
  return sessionListLabel(s);
}

function accessBadgeClass(status: TranscriptAccessStatus | undefined): string {
  switch (status) {
    case 'granted_global':
    case 'granted_session':
      return 'bg-primary-100 text-primary-800';
    case 'pending':
      return 'bg-accent-100 text-accent-800';
    case 'denied':
      return 'bg-coral-100 text-coral-800';
    default:
      return 'bg-surface text-ink-soft';
  }
}

function canViewTranscript(status: TranscriptAccessStatus | undefined): boolean {
  return status === 'granted_global' || status === 'granted_session';
}

export function AlmogChatMemoryPanel({
  userId,
  initialSessionId = null,
}: {
  userId: string;
  initialSessionId?: string | null;
}) {
  const [data, setData] = useState<ChatMemoryResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedSession, setExpandedSession] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptTurn[] | null>(null);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [accessReason, setAccessReason] = useState('');
  const [reasonModalSession, setReasonModalSession] = useState<string | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [successSessionId, setSuccessSessionId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [confirmPopup, setConfirmPopup] = useState<
    { kind: 'cancel'; sessionId: string } | { kind: 'delete'; sessionId: string } | null
  >(null);
  const [feedbackPopup, setFeedbackPopup] = useState<{
    title: string;
    message: string;
    tone: ConfirmDialogTone;
  } | null>(null);

  /** `silent` refreshes behind the open screen: no spinner, and a failure leaves what is already shown. */
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await piiFetch(`/api/v1/admin/users/${userId}/chat-memory`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const body = (await res.json()) as ChatMemoryResp & { error?: string };
      if (!res.ok) throw failure(body, 'טעינת השיחות נכשלה.');
      setData(body);
      setError(null);
    } catch (e) {
      if (!silent) setError(errorText(e, 'טעינת השיחות נכשלה.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!expandedSession) return;
    const session = data?.sessions.find((s) => s.id === expandedSession);
    if (session?.transcript_access !== 'pending') return;
    const interval = setInterval(() => {
      // perf: לא שולפים כשהטאב מוסתר
      if (document.visibilityState === 'visible') void load({ silent: true });
    }, 20_000);
    return () => clearInterval(interval);
  }, [expandedSession, data?.sessions, load]);

  const [initialApplied, setInitialApplied] = useState(false);
  useEffect(() => {
    if (!data || !initialSessionId || initialApplied) return;
    const session = data.sessions.find((s) => s.id === initialSessionId);
    if (!session) return;
    setExpandedSession(initialSessionId);
    if (canViewTranscript(session.transcript_access)) {
      setReasonModalSession(initialSessionId);
    }
    setInitialApplied(true);
  }, [data, initialSessionId, initialApplied]);

  const expandedRow = useMemo(
    () => data?.sessions.find((s) => s.id === expandedSession) ?? null,
    [data, expandedSession],
  );

  const filteredTranscript = useMemo(() => {
    if (!transcript) return null;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return transcript;
    return transcript.filter((t) => t.content.toLowerCase().includes(q));
  }, [transcript, searchQuery]);

  const loadTranscript = useCallback(
    async (sessionId: string, reason: string) => {
      setTranscriptLoading(true);
      setTranscript(null);
      setTranscriptError(null);
      try {
        const params = new URLSearchParams({
          sessionId,
          reason,
        });
        const res = await piiFetch(
          `/api/v1/admin/users/${userId}/chat-memory?${params.toString()}`,
          { credentials: 'include', cache: 'no-store' },
        );
        const body = (await res.json()) as {
          messages?: TranscriptTurn[];
          error?: string;
          message?: string;
          access_status?: TranscriptAccessStatus;
        };
        if (!res.ok) {
          throw failure(body, 'טעינת התמליל נכשלה.');
        }
        setTranscript(body.messages ?? []);
      } catch (e) {
        setTranscriptError(errorText(e, 'טעינת התמליל נכשלה.'));
        setTranscript([]);
      } finally {
        setTranscriptLoading(false);
      }
    },
    [userId],
  );

  const toggleSession = (s: ChatSessionRow) => {
    if (expandedSession === s.id) {
      setExpandedSession(null);
      setTranscript(null);
      setTranscriptError(null);
      setSearchQuery('');
      return;
    }
    setExpandedSession(s.id);
    setTranscript(null);
    setTranscriptError(null);
    setSearchQuery('');
    setActionMsg(null);

    if (canViewTranscript(s.transcript_access)) {
      setReasonModalSession(s.id);
    }
  };

  const confirmViewTranscript = () => {
    const reason = accessReason.trim();
    if (reason.length < 8 || !reasonModalSession) return;
    setReasonModalSession(null);
    void loadTranscript(reasonModalSession, reason);
  };

  const requestAccess = async (sessionId: string) => {
    const reason = requestReason.trim();
    if (reason.length < 8) {
      setFeedbackPopup({
        title: 'חסרה סיבת בקשה',
        message: 'יש להזין סיבה (לפחות 8 תווים) לבקשת הגישה.',
        tone: 'warning',
      });
      return;
    }
    setActingId(sessionId);
    setTranscriptError(null);
    try {
      const res = await piiFetch(`/api/v1/admin/users/${userId}/chat-memory`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_transcript_access',
          sessionId,
          reason,
        }),
      });
      const body = (await res.json()) as {
        error?: string;
        message?: string;
        access_timeline?: TranscriptAccessTimelineStep[];
        access_insight?: TranscriptAccessInsight | null;
      };
      if (!res.ok) throw failure(body, 'הבקשה לא נשלחה. אפשר לנסות שוב.');
      const okMessage =
        body.message ?? 'הבקשה נשלחה בהצלחה! התראה נשלחה למשתמש — הסטטוס יתעדכן כאן אוטומטית.';
      setSuccessSessionId(sessionId);
      setSuccessMessage(okMessage);
      setActionMsg(null);
      setRequestReason('');
      setFeedbackPopup({
        title: 'הבקשה נשלחה בהצלחה',
        message: okMessage,
        tone: 'success',
      });
      await load({ silent: true });
      setTimeout(() => {
        setSuccessSessionId((current) => (current === sessionId ? null : current));
      }, 12_000);
    } catch (e) {
      const msg = errorText(e, 'הבקשה לא נשלחה. אפשר לנסות שוב.');
      setTranscriptError(msg);
      setFeedbackPopup({ title: 'שליחת הבקשה נכשלה', message: msg, tone: 'danger' });
    } finally {
      setActingId(null);
    }
  };

  const cancelAccessRequest = (sessionId: string) => {
    setConfirmPopup({ kind: 'cancel', sessionId });
  };

  const executeCancelAccessRequest = async (sessionId: string) => {
    setConfirmPopup(null);
    setActingId(sessionId);
    setTranscriptError(null);
    try {
      const res = await piiFetch(`/api/v1/admin/users/${userId}/chat-memory`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cancel_transcript_access',
          sessionId,
        }),
      });
      const body = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) throw failure(body, 'הבקשה לא בוטלה. אפשר לנסות שוב.');
      const okMessage = body.message ?? 'הבקשה בוטלה וההתראה נמחקה אצל המשתמש.';
      setSuccessSessionId(null);
      setActionMsg(okMessage);
      setFeedbackPopup({ title: 'הבקשה בוטלה', message: okMessage, tone: 'info' });
      await load({ silent: true });
    } catch (e) {
      const msg = errorText(e, 'הבקשה לא בוטלה. אפשר לנסות שוב.');
      setTranscriptError(msg);
      setFeedbackPopup({ title: 'ביטול הבקשה נכשל', message: msg, tone: 'danger' });
    } finally {
      setActingId(null);
    }
  };

  const exportTranscript = async (sessionId: string, format: 'txt' | 'json') => {
    const reason = accessReason.trim();
    if (reason.length < 8) {
      setReasonModalSession(sessionId);
      return;
    }
    let blob: Blob;
    try {
      const params = new URLSearchParams({ sessionId, reason, format });
      const res = await piiFetch(
        `/api/v1/admin/users/${userId}/chat-memory?${params.toString()}`,
        { credentials: 'include', cache: 'no-store' },
      );
      if (!res.ok) throw failure(await res.json().catch(() => null), 'הקובץ לא ירד. אפשר לנסות שוב.');
      blob = await res.blob();
    } catch (e) {
      setFeedbackPopup({ title: 'הייצוא נכשל', message: errorText(e, 'הקובץ לא ירד. אפשר לנסות שוב.'), tone: 'danger' });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcript-${sessionId.slice(0, 8)}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setActionMsg(`התמליל יוצא בפורמט ${format.toUpperCase()}`);
  };

  const copyTranscript = async () => {
    if (!transcript?.length || !expandedSession) return;
    const text = formatTranscriptForLlm(transcript);
    try {
      await navigator.clipboard.writeText(text);
      setActionMsg('התמליל הועתק ללוח');
    } catch {
      setTranscriptError('העתקה נכשלה');
    }
  };

  const sendToUser = async (sessionId: string) => {
    const reason = accessReason.trim();
    if (reason.length < 8) {
      setReasonModalSession(sessionId);
      return;
    }
    setActingId(sessionId);
    try {
      const res = await piiFetch(`/api/v1/admin/users/${userId}/chat-memory`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_transcript_to_user',
          sessionId,
          reason,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw failure(body, 'השיחה לא נשלחה. אפשר לנסות שוב.');
      setActionMsg('נשלח קישור לשיחה למשתמש');
    } catch (e) {
      setFeedbackPopup({ title: 'השליחה נכשלה', message: errorText(e, 'השיחה לא נשלחה. אפשר לנסות שוב.'), tone: 'danger' });
    } finally {
      setActingId(null);
    }
  };

  const printTranscript = () => {
    if (!transcript?.length || !expandedRow) return;
    const w = window.open('', '_blank');
    if (!w) return;
    const title = sessionFullTitle(expandedRow);
    const html = transcript
      .map((t) => {
        const who = t.role === 'user' ? 'משתמש' : 'אלמוג';
        return `<div style="margin-bottom:12px"><strong>${who}</strong> <small>${fmt(t.created_at)}</small><p style="white-space:pre-wrap;margin:4px 0">${t.content.replace(/</g, '&lt;')}</p></div>`;
      })
      .join('');
    w.document.write(
      `<html dir="rtl"><head><title>${title}</title></head><body style="font-family:sans-serif;padding:24px"><h1>${title}</h1><p style="color:#666;font-size:12px">NuraWell — מסמך פנימי מוגן</p>${html}</body></html>`,
    );
    w.document.close();
    w.print();
  };

  const runAction = async (sessionId: string, action: 'close' | 'reopen' | 'delete') => {
    if (action === 'delete') {
      setConfirmPopup({ kind: 'delete', sessionId });
      return;
    }
    await executeSessionAction(sessionId, action);
  };

  const executeSessionAction = async (sessionId: string, action: 'close' | 'reopen' | 'delete') => {
    setConfirmPopup(null);
    setActingId(sessionId);
    try {
      const res = await piiFetch(`/api/v1/admin/users/${userId}/chat-memory`, {
        method: action === 'delete' ? 'DELETE' : 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'delete' ? { sessionId } : { sessionId, action },
        ),
      });
      if (!res.ok) throw failure(await res.json().catch(() => null), 'הפעולה נכשלה. אפשר לנסות שוב.');
      if (action === 'delete' && expandedSession === sessionId) {
        setExpandedSession(null);
        setTranscript(null);
      }
      await load({ silent: true });
    } catch (e) {
      setFeedbackPopup({ title: 'הפעולה נכשלה', message: errorText(e, 'אפשר לנסות שוב.'), tone: 'danger' });
    } finally {
      setActingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-ink-faint">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <ErrorState title={error ?? 'טעינת השיחות נכשלה.'} description="אפשר לנסות שוב בעוד רגע." onRetry={() => void load()} />
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-hairline border-s-4 border-s-iris-600 bg-surface/85 p-4">
        <div className="flex items-start gap-2">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-iris-700" />
          <div className="text-xs leading-relaxed text-iris-900">
            <p className="font-semibold">הגנה רב-שכבתית על תמלילים</p>
            <p className="mt-1 text-iris-800/90">
              צפייה בתמליל דורשת אישור משתמש, סיבת גישה (נרשמת ב-audit log), והרשאת Ops.
              {data.transcript_global_consent
                ? ' למשתמש זה יש הסכמה גלובלית פעילה.'
                : ' למשתמש זה אין הסכמה גלובלית — יש לבקש אישור לכל שיחה.'}
            </p>
          </div>
        </div>
      </section>

      {data.rollup ? (
        <section className="rounded-2xl p-4" style={glassCardStyle}>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
            <MessageSquare className="h-4 w-4" />
            סיכום cross-session
          </h3>
          <pre className="whitespace-pre-wrap text-xs leading-relaxed text-ink-soft">{data.rollup}</pre>
        </section>
      ) : null}

      <section className="rounded-2xl p-4" style={glassPanelStyle}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
          <Calendar className="h-4 w-4" />
          סיכומים תקופתיים ({data.periodic_summaries.length})
        </h3>
        {data.periodic_summaries.length === 0 ? (
          <p className="text-sm text-ink-faint">אין עדיין</p>
        ) : (
          <ul className="space-y-3">
            {data.periodic_summaries.map((p) => (
              <li key={`${p.type}-${p.period_key}`} className="rounded-xl border border-hairline/80 bg-background-card/60 p-3">
                <div className="mb-1 text-xs font-medium text-iris-700">
                  {TYPE_LABELS[p.type] ?? p.type} · {p.period_key} · {p.session_count} שיחות · {fmt(p.updated_at)}
                </div>
                <p className="text-sm text-ink-soft">{p.ai_insight}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl p-4" style={glassPanelStyle}>
        <h3 className="mb-3 text-sm font-semibold text-ink">
          שיחות ({data.sessions.length})
        </h3>
        <ul className="space-y-2">
          {data.sessions.map((s) => {
            const open = expandedSession === s.id;
            const busy = actingId === s.id;
            const fullTitle = sessionFullTitle(s);
            const access = s.transcript_access ?? 'none';
            const hasAccess = canViewTranscript(access);

            return (
              <li key={s.id} className="rounded-xl border border-hairline/80 bg-background-card/60">
                <button
                  type="button"
                  className="flex w-full flex-col gap-1 px-3 py-2 text-start text-sm"
                  onClick={() => toggleSession(s)}
                >
                  <span
                    className="line-clamp-2 font-medium leading-snug text-ink"
                    title={fullTitle}
                  >
                    {fullTitle}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={
                        s.status === 'open'
                          ? 'rounded-full bg-primary-100 px-2 py-0.5 text-primary-800'
                          : 'rounded-full bg-surface px-2 py-0.5 text-ink-soft'
                      }
                    >
                      {s.status === 'open' ? 'פתוח' : 'סגור'}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 ${accessBadgeClass(access)}`}>
                      {ACCESS_LABELS[access]}
                    </span>
                    {typeof s.message_count === 'number' ? (
                      <span className="text-ink-faint">{s.message_count} הודעות</span>
                    ) : null}
                    <span className="ms-auto text-ink-faint">{fmt(s.updated_at)}</span>
                  </div>
                </button>
                {open ? (
                  <div className="space-y-3 border-t border-hairline/60 px-3 py-3 text-xs">
                    <div className="flex flex-wrap gap-2">
                      {s.status === 'open' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAction(s.id, 'close')}
                          className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-background-card px-2 py-1 font-medium text-ink-soft disabled:opacity-50"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          סגירה
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAction(s.id, 'reopen')}
                          className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-background-card px-2 py-1 font-medium text-ink-soft disabled:opacity-50"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          פתיחה מחדש
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction(s.id, 'delete')}
                        className="inline-flex items-center gap-1 rounded-lg border border-coral-600/35 bg-surface/85 px-2 py-1 font-medium text-coral-800 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        מחיקה
                      </button>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin text-ink-faint" /> : null}
                    </div>

                    {actionMsg ? (
                      <p className="flex items-center gap-1 text-primary-800">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {actionMsg}
                      </p>
                    ) : null}

                    {s.summary ? (
                      <div>
                        <div className="mb-1 font-medium text-ink-soft">סיכום סגירה</div>
                        <p className="whitespace-pre-wrap text-ink-soft">{s.summary}</p>
                      </div>
                    ) : null}

                    {s.live_conversation_file ? (
                      <div>
                        <div className="mb-1 font-medium text-ink-soft">קובץ שיחה חי</div>
                        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-sunken p-2 text-ink-soft">
                          {s.live_conversation_file}
                        </pre>
                      </div>
                    ) : null}

                    {!hasAccess ? (
                      <div className="flex items-start gap-3 rounded-xl border border-[#d3cec6] bg-glass-hi/80 p-3">
                        <div className="min-w-0 flex-1">
                        <div className="mb-2 flex items-center gap-2 font-medium text-accent-900">
                          {access === 'pending' ? (
                            <Clock className="h-4 w-4 shrink-0" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                          )}
                          {access === 'pending'
                            ? 'ממתין לאישור המשתמש'
                            : access === 'denied'
                              ? 'המשתמש דחה את הבקשה'
                              : 'נדרש אישור משתמש לצפייה בתמליל'}
                        </div>
                        {access !== 'pending' ? (
                          <>
                            <label className="mb-1 block text-accent-900/90">סיבת הבקשה (נשלחת למשתמש)</label>
                            <textarea
                              value={requestReason}
                              onChange={(e) => setRequestReason(e.target.value)}
                              rows={2}
                              className="mb-2 w-full rounded-lg border border-[#d3cec6] bg-glass/80 px-2 py-1 text-ink"
                              placeholder="למשל: בקשת תמיכה #1234 — בדיקת תקלה בשיחה"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void requestAccess(s.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-accent-700 px-3 py-1.5 font-medium text-[#f6f2e9] disabled:opacity-50"
                            >
                              <Send className="h-3.5 w-3.5" />
                              שלח בקשת אישור למשתמש
                            </button>
                          </>
                        ) : (
                          <p className="mb-2 text-accent-900/90">
                            נשלחה התראה למשתמש. הסטטוס מתעדכן אוטומטית כל 20 שניות.
                          </p>
                        )}
                        {access === 'pending' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void cancelAccessRequest(s.id)}
                            className="mb-2 inline-flex items-center gap-1 rounded-lg border border-coral-300 bg-glass/80 px-3 py-1.5 text-xs font-bold text-coral-800 disabled:opacity-50"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            בטל בקשה (מחק התראה מהמשתמש)
                          </button>
                        ) : null}
                        {(successSessionId === s.id ||
                          (s.access_timeline?.length ?? 0) > 0 ||
                          access === 'pending' ||
                          access === 'denied') ? (
                          <div className="mt-3">
                            <TranscriptAccessStatusPanel
                              timeline={s.access_timeline ?? []}
                              insight={s.access_insight ?? null}
                              showSuccess={successSessionId === s.id}
                              successMessage={successSessionId === s.id ? successMessage : null}
                            />
                          </div>
                        ) : null}
                        </div>
                        <Shield className="mt-0.5 h-5 w-5 shrink-0 text-accent-800/70" aria-hidden />
                      </div>
                    ) : (
                      <>
                        {s.transcript_access === 'granted_session' && s.transcript_access_until ? (
                          <TranscriptAccessCountdown accessUntil={s.transcript_access_until} />
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void exportTranscript(s.id, 'txt')}
                            className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-background-card px-2 py-1 font-medium text-ink-soft"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            ייצוא TXT
                          </button>
                          <button
                            type="button"
                            onClick={() => void exportTranscript(s.id, 'json')}
                            className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-background-card px-2 py-1 font-medium text-ink-soft"
                          >
                            <FileJson className="h-3.5 w-3.5" />
                            ייצוא JSON
                          </button>
                          <button
                            type="button"
                            disabled={!transcript?.length}
                            onClick={() => void copyTranscript()}
                            className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-background-card px-2 py-1 font-medium text-ink-soft disabled:opacity-50"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            העתק
                          </button>
                          <button
                            type="button"
                            disabled={!transcript?.length}
                            onClick={printTranscript}
                            className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-background-card px-2 py-1 font-medium text-ink-soft disabled:opacity-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            הדפס
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void sendToUser(s.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-iris-600/35 bg-surface/85 px-2 py-1 font-medium text-iris-800 disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            שלח קישור למשתמש
                          </button>
                        </div>

                        <div className="relative">
                          <Search className="pointer-events-none absolute inset-s-2 top-2 h-3.5 w-3.5 text-ink-faint" />
                          <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="חיפוש בתמליל..."
                            className="w-full rounded-lg border border-hairline bg-background-card py-1.5 ps-8 pe-2 text-ink"
                          />
                        </div>

                        <div>
                          <div className="mb-1 font-medium text-ink-soft">תמליל</div>
                          {transcriptLoading ? (
                            <Loader2 className="h-4 w-4 animate-spin text-ink-faint" />
                          ) : transcriptError ? (
                            <p className="text-coral-800">{transcriptError}</p>
                          ) : filteredTranscript && filteredTranscript.length > 0 ? (
                            <ul className="max-h-80 space-y-2 overflow-auto rounded-lg bg-surface-sunken p-2">
                              {filteredTranscript.map((t, i) => (
                                <li key={`${t.created_at}-${i}`}>
                                  <span className="font-semibold text-ink-soft">
                                    {t.role === 'user' ? 'משתמש' : 'אלמוג'}
                                  </span>
                                  <span className="text-ink-faint"> · {fmt(t.created_at)}</span>
                                  <p className="whitespace-pre-wrap text-ink-soft">{t.content}</p>
                                </li>
                              ))}
                            </ul>
                          ) : transcript && transcript.length > 0 ? (
                            <p className="text-ink-faint">אין תוצאות לחיפוש</p>
                          ) : (
                            <p className="text-ink-faint">
                              {transcript === null
                                ? 'יש לאשר סיבת גישה כדי לטעון את התמליל'
                                : 'אין הודעות בשיחה זו'}
                            </p>
                          )}
                        </div>
                      </>
                    )}

                    <div className="text-ink-faint">
                      נוצר {fmt(s.created_at)}
                      {s.closed_at ? ` · נסגר ${fmt(s.closed_at)}` : null}
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {reasonModalSession ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-forest-950/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-background-card p-5 shadow-xl" dir="rtl">
            <h4 className="mb-2 flex items-center gap-2 font-bold text-ink">
              <Shield className="h-4 w-4 text-iris-600" />
              אישור גישה לתמליל
            </h4>
            <p className="mb-3 text-sm text-ink-soft">
              יש להזין סיבת גישה (לפחות 8 תווים). הפעולה נרשמת ב-audit log ואינה ניתנת לביטול.
            </p>
            <textarea
              value={accessReason}
              onChange={(e) => setAccessReason(e.target.value)}
              rows={3}
              className="mb-4 w-full rounded-xl border border-hairline px-3 py-2 text-sm"
              placeholder="סיבת הגישה — למשל: טיפול בפנייה #456"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={accessReason.trim().length < 8}
                onClick={confirmViewTranscript}
                className="flex-1 rounded-xl bg-iris-600 py-2 font-bold text-gc disabled:opacity-50"
              >
                אשר וטען תמליל
              </button>
              <button
                type="button"
                onClick={() => setReasonModalSession(null)}
                className="rounded-xl border border-hairline px-4 py-2 font-medium text-ink-soft"
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmPopup?.kind === 'cancel'}
        title="לבטל את הבקשה?"
        message="ההתראה תימחק אצל המשתמש. לוג פנימי יישמר."
        confirmLabel="בטל בקשה"
        cancelLabel="השאר בקשה"
        tone="warning"
        danger
        busy={actingId === confirmPopup?.sessionId}
        onConfirm={() => {
          if (confirmPopup?.kind === 'cancel') void executeCancelAccessRequest(confirmPopup.sessionId);
        }}
        onCancel={() => setConfirmPopup(null)}
      />
      <ConfirmDialog
        open={confirmPopup?.kind === 'delete'}
        title="למחוק את השיחה?"
        message="השיחה והתמליל יימחקו לצמיתות. לא ניתן לשחזר."
        confirmLabel="מחק"
        cancelLabel="ביטול"
        danger
        busy={actingId === confirmPopup?.sessionId}
        onConfirm={() => {
          if (confirmPopup?.kind === 'delete') void executeSessionAction(confirmPopup.sessionId, 'delete');
        }}
        onCancel={() => setConfirmPopup(null)}
      />
      <ConfirmDialog
        open={Boolean(feedbackPopup)}
        title={feedbackPopup?.title ?? ''}
        message={feedbackPopup?.message}
        tone={feedbackPopup?.tone ?? 'info'}
        alert
        onConfirm={() => setFeedbackPopup(null)}
        onCancel={() => setFeedbackPopup(null)}
      />
    </div>
  );
}
