'use client';

import { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, Loader2, MessageCircleQuestion, Send, Sparkles, TriangleAlert } from 'lucide-react';
import type { AgentEvent, AgentQuestion } from '@/lib/admin/journey-agent/agent';
import type { AiFilledStep } from '@/lib/admin/journey-agent/fill-core';
import { Button } from '@/components/ui';
import { confirmDialog } from '@/components/shared/dialogs';
import { aiErrorHebrew } from '@/lib/text/ai-hebrew';
import { readNdjson } from '@/lib/text/ndjson';

type LoadedSession = {
  id: string;
  status: 'working' | 'waiting' | 'done' | 'error';
  source_text: string;
  pending_questions: AgentQuestion[];
  draft: AiFilledStep | null;
  events: AgentEvent[];
};

const POLL_MS = 5_000;

/** Keeps the session in the address, so reloading the page comes back to it. */
function rememberSession(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('agentSession', id);
  else url.searchParams.delete('agentSession');
  window.history.replaceState(window.history.state, '', url);
}

type Line = { id: number; kind: AgentEvent['type'] | 'me'; text: string; extra?: string[] };

/**
 * Journey-step agent panel (StepEditor). Live stream of what the agent is doing; it gives its opinion,
 * asks questions, writes the step, reviews it. "Apply" fills the form — nothing is saved until the
 * admin presses Save in the editor.
 */
export function JourneyAgentPanel({ stepId, onApply }: { stepId?: string | null; /** false = the admin chose to keep what is in the form */ onApply: (step: AiFilledStep) => Promise<boolean> }) {
  const [source, setSource] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [questions, setQuestions] = useState<AgentQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [draft, setDraft] = useState<AiFilledStep | null>(null);
  const [applied, setApplied] = useState(false);
  /** the last run ended with an error, so it can be tried again without typing anything */
  const [failed, setFailed] = useState(false);
  /** the agent works on the server but this page has no live stream (reload, lost connection): check every few seconds */
  const [following, setFollowing] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** saved events already on screen: a check that found nothing new must not redraw (and re-announce) the log */
  const shownEvents = useRef(-1);
  const endRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  // resume a session (e.g. link from Gideon on Telegram: /ops/steps/new?agentSession=<id>)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('agentSession');
    if (!id) return;
    const controller = new AbortController();
    abortRef.current = controller;
    void loadSession(id, controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!following) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => void loadSession(following, controller.signal), POLL_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [following]);

  /** Rebuilds the panel from the saved session. */
  const loadSession = async (id: string, signal: AbortSignal) => {
    let s: LoadedSession | undefined;
    try {
      const res = await fetch(`/api/v1/admin/journey-agent?id=${encodeURIComponent(id)}`, { credentials: 'include', signal });
      s = ((await res.json()) as { session?: LoadedSession }).session;
    } catch {
      /* reported below */
    }
    if (signal.aborted) return;
    if (!s) {
      setFollowing(null);
      setFailed(true);
      push('error', 'לא הצלחתי לטעון את הסשן. אפשר לרענן את הדף או לפתוח סשן חדש.');
      return;
    }
    if (s.status === 'working' && shownEvents.current === s.events.length) return;
    shownEvents.current = s.events.length;
    setSessionId(s.id);
    setSource(s.source_text);
    setLines([]);
    for (const e of s.events) if (e.type !== 'draft' && e.type !== 'question') onEvent(e);
    if (s.pending_questions.length) onEvent({ type: 'question', questions: s.pending_questions });
    if (s.draft) onEvent({ type: 'draft', step: s.draft, summary: 'טיוטה מהסשן' });
    setFailed(s.status === 'error');
    setFollowing(s.status === 'working' ? s.id : null);
  };

  useEffect(() => endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), [lines.length]);

  const push = (kind: Line['kind'], text: string, extra?: string[]) => setLines((l) => [...l, { id: ++seq.current, kind, text, extra }]);

  const onEvent = (e: AgentEvent | { type: 'session'; sessionId: string }) => {
    switch (e.type) {
      case 'session':
        setSessionId(e.sessionId);
        rememberSession(e.sessionId);
        break;
      case 'status':
        if (typeof e.progress === 'number') setProgress((p) => Math.max(p, e.progress!));
        setLines((l) => (l.length && l[l.length - 1].kind === 'status' ? [...l.slice(0, -1), { id: ++seq.current, kind: 'status', text: e.text }] : [...l, { id: ++seq.current, kind: 'status', text: e.text }]));
        break;
      case 'thought':
        push('thought', e.text);
        break;
      case 'opinion':
        push('opinion', e.text, e.concerns);
        break;
      case 'question':
        setQuestions(e.questions);
        setAnswers({});
        setComment('');
        push('question', 'יש לי כמה שאלות לפני שאני כותב:', e.questions.map((q) => q.label));
        break;
      case 'review':
        push('review', `ציון עצמי ${e.score}/10 — ${e.verdict}`, [...e.issues.map((i) => `⚠️ ${i}`), ...e.suggestions.map((s) => `💡 ${s}`)]);
        break;
      case 'draft':
        setDraft(e.step);
        push('draft', `הטיוטה מוכנה: ${e.summary}`);
        break;
      case 'done':
        setProgress(100);
        setQuestions([]);
        setAnswers({});
        setComment('');
        break;
      case 'error':
        setFailed(true);
        push('error', e.text);
        break;
    }
  };

  /** What was typed stays on screen until the agent finishes a turn, so a failure never loses it. */
  const call = async (body: Record<string, unknown>, onAccepted?: () => void) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setApplied(false);
    setFailed(false);
    shownEvents.current = -1;
    let acceptedId: string | null = null;
    let ended = false;
    try {
      const res = await fetch('/api/v1/admin/journey-agent', { method: 'POST', credentials: 'include', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok || !res.body) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setFailed(true);
        push('error', j.error ?? `השרת לא הצליח לענות (${res.status}). אפשר לנסות שוב.`);
        return;
      }
      await readNdjson(res.body, (raw) => {
        if (controller.signal.aborted) return;
        const e = raw as AgentEvent | { type: 'session'; sessionId: string };
        if (e.type === 'session') {
          acceptedId = e.sessionId;
          onAccepted?.();
        }
        if (e.type === 'question' || e.type === 'done' || e.type === 'error') ended = true;
        onEvent(e);
      });
    } catch (e) {
      if (controller.signal.aborted) return;
      if (!acceptedId) {
        setFailed(true);
        push('error', aiErrorHebrew(e, 'אין חיבור לשרת. אפשר לנסות שוב.'));
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
    // the stream stopped but the server has the session: keep following it from there
    if (acceptedId && !ended && !controller.signal.aborted) {
      push('status', 'החיבור נקטע. בודק מה קורה עם הסוכן…');
      setFollowing(acceptedId);
    }
  };

  const newSession = async () => {
    if (draft && !applied && !(await confirmDialog({ title: 'לפתוח סשן חדש?', message: 'הטיוטה הנוכחית עוד לא הועברה לטופס, והיא לא תוצג יותר כאן.', confirmLabel: 'סשן חדש', cancelLabel: 'להישאר' }))) return;
    abortRef.current?.abort();
    rememberSession(null);
    setFollowing(null);
    setBusy(false);
    setFailed(false);
    setSessionId(null);
    setLines([]);
    setQuestions([]);
    setAnswers({});
    setComment('');
    setDraft(null);
    setApplied(false);
    setProgress(0);
  };

  const start = () => {
    setLines([]);
    setDraft(null);
    setProgress(2);
    void call({ action: 'start', sourceText: source.trim(), stepId: stepId ?? null });
  };
  const reply = () => {
    const filled = Object.fromEntries(Object.entries(answers).filter(([, v]) => v.trim()));
    const mine = [questions.map((q) => `${q.label}: ${filled[q.id] ?? '(דלג — תחליט אתה)'}`).join('\n'), comment.trim()].filter(Boolean);
    const payloadAnswers = Object.fromEntries(questions.map((q) => [q.id, `${q.label} → ${filled[q.id] ?? 'המנהל השאיר לך להחליט'}`]));
    setProgress(5);
    void call({ action: 'answer', sessionId, answers: payloadAnswers, comment: comment.trim() || undefined }, () => mine.forEach((m) => push('me', m)));
  };
  const working = busy || following !== null;
  const canReply = Boolean(comment.trim()) || questions.length > 0 || failed;

  const bubble: Record<Line['kind'], string> = {
    status: 'bg-transparent text-iris-700/80 text-[12px] italic',
    thought: 'bg-surface text-ink',
    opinion: 'bg-iris-50 text-iris-950 ring-1 ring-iris-200',
    question: 'bg-accent-50 text-accent-950 ring-1 ring-accent-200',
    review: 'bg-secondary-50 text-secondary-950 ring-1 ring-secondary-200',
    draft: 'bg-primary-50 text-primary-950 ring-1 ring-primary-200',
    done: '',
    error: 'bg-coral-50 text-coral-800 ring-1 ring-coral-200',
    me: 'bg-gradient-to-l from-iris-700 to-secondary-700 text-on-dark',
  };

  return (
    <div dir="rtl" className="space-y-3">
      {!sessionId ? (
        <>
          <textarea value={source} onChange={(e) => setSource(e.target.value)} disabled={busy} className="input-field min-h-[140px] leading-relaxed" placeholder="הדביקו כאן את התוכן הגולמי (תמלול / מחקרים / קישורים). הסוכן יקרא, יגיד מה הוא חושב, ישאל אם צריך, ויכתוב את כל הסעיפים חוץ מהווידאו." />
          <button type="button" onClick={start} disabled={busy || source.trim().length < 40} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-iris-700 to-secondary-700 px-4 py-2.5 text-sm font-bold text-on-dark shadow-lg disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} הפעל את הסוכן
          </button>
        </>
      ) : null}

      {lines.length > 0 && (
        <div className="space-y-2 rounded-2xl bg-gc/70 p-3 ring-1 ring-iris-200">
          <div className="flex items-center justify-between text-xs font-black text-iris-900">
            <span className="flex items-center gap-1.5"><Bot className="h-4 w-4" /> סוכן המסעות {working ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}</span>
            <span className="flex items-center gap-2">
              {progress}%
              {sessionId ? <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => void newSession()}>סשן חדש</Button> : null}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-iris-100"><div className="h-full bg-gradient-to-l from-iris-600 to-secondary-600 transition-all duration-500" style={{ width: `${progress}%` }} /></div>
          <div className="max-h-96 space-y-2 overflow-y-auto pl-1" aria-live="polite">
            {lines.map((l) => (
              <div key={l.id} className={`flex ${l.kind === 'me' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${bubble[l.kind]}`}>
                  {l.kind === 'question' ? <MessageCircleQuestion className="mb-1 inline h-4 w-4" /> : null}
                  {l.kind === 'error' ? <TriangleAlert className="mb-1 inline h-4 w-4" /> : null}
                  {l.kind === 'draft' ? <CheckCircle2 className="mb-1 inline h-4 w-4" /> : null} {l.text}
                  {l.extra?.length ? <ul className="mt-1 list-disc space-y-0.5 pr-4 text-[12px]">{l.extra.map((x, i) => <li key={i}>{x}</li>)}</ul> : null}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {!working && questions.length > 0 && (
            <div className="space-y-2 rounded-xl border-s-4 border-s-accent-600 bg-surface/85 ring-1 ring-hairline/70 p-2">
              {questions.map((q) => (
                <label key={q.id} className="block text-sm">
                  <span className="font-semibold text-ink">{q.label}</span>
                  {q.why ? <span className="block text-[11px] text-ink-faint">{q.why}</span> : null}
                  <textarea className="input-field mt-1 min-h-[56px]" value={answers[q.id] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))} placeholder="ריק = תחליט אתה" />
                </label>
              ))}
            </div>
          )}

          {!working && sessionId && (
            <div className="flex gap-2">
              <input className="input-field flex-1" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={draft ? 'בקש שינוי ("השאלות קלות מדי", "משימה פשוטה יותר")…' : 'הערה לסוכן (לא חובה)…'} onKeyDown={(e) => { if (e.key === 'Enter' && canReply) reply(); }} />
              <button type="button" onClick={reply} disabled={!canReply} className="inline-flex items-center gap-1 rounded-xl bg-iris-600 px-3 py-2 text-sm font-bold text-gc disabled:opacity-40"><Send className="h-4 w-4 -scale-x-100" /> {questions.length ? 'ענה והמשך' : failed && !comment.trim() ? 'לנסות שוב' : 'שלח'}</button>
            </div>
          )}

          {!working && draft && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void onApply(draft).then((ok) => ok && setApplied(true))} className="inline-flex items-center gap-2 rounded-xl bg-primary-700 px-4 py-2 text-sm font-bold text-on-dark hover:bg-primary-800"><CheckCircle2 className="h-4 w-4" /> מלא את הטופס בטיוטה</button>
              {applied ? <span className="text-xs font-semibold text-primary-800">מולא. עברו על הסעיפים, הוסיפו וידאו ושמרו.</span> : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
