'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, BatteryLow, ChevronRight, CircleHelp, Clock, CloudLightning, Cookie, Layers, Loader2, Phone, Users, Volume2, X, type LucideIcon } from 'lucide-react';
import { Button, Chip, Pressable } from '@/components/ui';
import { AlmogAvatarChip } from '@/lib/module-api/journey/components-journey-AlmogPresence';
import type { OnboardingGender } from '@/lib/module-api/auth-signup/lib-onboarding-types';
import { dispatchOpenAlmogChatWithPrefill } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import type { FrictionCategory } from '@/lib/module-api/reminders/lib-ai-almog-commitments-friction';
import { buildDeterministicSosFallback, sosCategoryFromNote } from '../../lib/ai/guardian/sos';
import type { SosFocusTask } from '../../lib/ai/guardian/sos-memory';
import { completeJourneyTask } from '../../lib/client/complete-task';
import { askSos, readEarlyReminder, reportSosOutcome, saveSosStepAsTask, turnOnEarlyReminder, type SosAnswer } from '../../lib/client/sos-api';
import { detectCrisisSignals } from '../../lib/safety/crisis-detector';
import { ISRAEL_CRISIS_RESOURCES } from '../../lib/safety/crisis-resources';
import { AnimatedDialog } from '../shared/AnimatedDialog';
import { useSosTts } from './useSosTts';

const TRIGGERS: Array<{ id: FrictionCategory; label: string; icon: LucideIcon; accent: string }> = [
  { id: 'emotional', label: 'לחץ, עצב, עצבים', icon: CloudLightning, accent: 'var(--hs-iris)' },
  { id: 'physiological', label: 'חשק או רעב', icon: Cookie, accent: 'var(--hs-amber)' },
  { id: 'motivational', label: 'אין כוח', icon: BatteryLow, accent: 'var(--hs-coral)' },
  { id: 'cognitive', label: 'יותר מדי בבת אחת', icon: Layers, accent: 'var(--hs-sky)' },
  { id: 'logistical', label: 'אין זמן', icon: Clock, accent: 'var(--hs-teal)' },
  { id: 'social', label: 'אנשים מסביב', icon: Users, accent: 'var(--hs-iris)' },
  { id: 'knowledge', label: 'לא ברור לי איך', icon: CircleHelp, accent: 'var(--hs-sky)' },
];

const MAX_RETRIES = 2;
const NOTE_MAX = 400;
const fade = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -8 }, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const } };

/** No network: a safe local step, still for this kind of moment. Crisis words show the help lines even offline. */
function offlineAnswer(trigger: FrictionCategory | null, note: string): SosAnswer {
  const crisis = detectCrisisSignals(note);
  const base = buildDeterministicSosFallback(trigger ?? sosCategoryFromNote(note));
  return {
    ok: true,
    mode: crisis.redFlag ? 'escalation' : 'intervention',
    intervention: crisis.redFlag ? { ...base, message: crisis.escalationMessage ?? base.message } : base,
    event_id: null, intervention_id: null, blocker_id: null, memory_hint: null, follow_up_scheduled: false, care_focus_active: false, pivot_attempt: 0,
  };
}

/** Slow breathing circle: fills the wait for the answer, and doubles as the one-minute timer of the step. */
function Breath({ label, seconds }: { label: string; seconds?: number }) {
  return (
    <div className="flex flex-col items-center gap-4 py-6 text-center" role="status">
      <span className="relative grid size-32 place-items-center">
        <span aria-hidden className="hs-breathe absolute inset-0 rounded-full bg-(--hs-teal) opacity-25" />
        <span aria-hidden className="hs-breathe absolute inset-4 rounded-full bg-(--hs-teal) opacity-35" />
        {seconds !== undefined ? <span className="relative text-2xl font-black tabular-nums" aria-hidden>{seconds}</span> : null}
      </span>
      <p className="text-base font-semibold leading-snug">{label}</p>
    </div>
  );
}

/** Counts down one minute; done exactly once. */
function StepTimer({ onDone }: { onDone: () => void }) {
  const [left, setLeft] = useState(60);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const end = Date.now() + 60_000;
    const id = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(next);
      if (next === 0) {
        window.clearInterval(id);
        navigator.vibrate?.(20);
        doneRef.current();
      }
    }, 500);
    return () => window.clearInterval(id);
  }, []);
  return <Breath seconds={left} label="הדקה הזאת שלך. אני מחכה כאן." />;
}

function HelpLines() {
  return (
    <div className="grid gap-2">
      {Object.values(ISRAEL_CRISIS_RESOURCES).map((r) => (
        <a key={r.phone} href={`tel:${r.phone}`} className="flex min-h-14 items-center gap-3 rounded-2xl bg-ink-100 px-4 py-2.5">
          <Phone className="size-5 shrink-0 text-(--hs-coral)" aria-hidden />
          <span className="min-w-0 flex-1"><span className="block text-base font-extrabold">{r.name}</span><span className="block text-sm text-ink-soft">{r.description}</span></span>
          <span className="text-xl font-black tabular-nums">{r.phone}</span>
        </a>
      ))}
    </div>
  );
}

/** Shown once a moment is over, only to someone who has not chosen yet. Off unless they say yes. */
function EarlyReminderOffer() {
  const [state, setState] = useState<'hidden' | 'offer' | 'saving' | 'on' | 'failed'>('hidden');
  useEffect(() => {
    let alive = true;
    void readEarlyReminder().then((on) => { if (alive && on === false) setState('offer'); });
    return () => { alive = false; };
  }, []);
  if (state === 'hidden') return null;
  if (state === 'on') return <p role="status" className="border-t border-hairline pt-4 text-base leading-snug">סגור. אפשר לכבות בהגדרות של אלמוג.</p>;
  return (
    <div className="border-t border-hairline pt-4">
      <p className="text-base font-semibold leading-snug">שאכתוב לך קצת לפני השעה שבדרך כלל קשה לך?</p>
      <Button
        variant="secondary"
        className="mt-3 w-full"
        loading={state === 'saving'}
        onClick={() => { setState('saving'); turnOnEarlyReminder().then(() => setState('on'), () => setState('failed')); }}
      >
        כן, לכתוב לי לפני
      </Button>
      {state === 'failed' ? <p role="alert" className="mt-2 text-sm font-semibold text-(--hs-coral)">זה לא נשמר. אפשר לנסות שוב.</p> : null}
    </div>
  );
}

type Phase = 'ask' | 'thinking' | 'answer' | 'timer' | 'closed';

export function SosDialog({ onClose, focusTasks = [], firstName = '', gender = '', onChanged }: {
  onClose: () => void;
  focusTasks?: SosFocusTask[];
  firstName?: string;
  gender?: OnboardingGender | '';
  onChanged?: () => void;
}) {
  const titleId = useId();
  const noteId = useId();
  const { play, isLoading: ttsLoading } = useSosTts();
  const [phase, setPhase] = useState<Phase>('ask');
  const [note, setNote] = useState('');
  const [task, setTask] = useState<SosFocusTask | null>(null);
  const [trigger, setTrigger] = useState<FrictionCategory | null>(null);
  const [answer, setAnswer] = useState<SosAnswer | null>(null);
  const [failedTypes, setFailedTypes] = useState<string[]>([]);
  const [closing, setClosing] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [savedAsTask, setSavedAsTask] = useState(false);

  const words = note.trim();
  const you = gender === 'female' ? 'את' : 'אתה';
  const mode = answer?.mode;
  const plainStep = mode === 'intervention' || mode === 'pivot';

  async function ask(nextTrigger: FrictionCategory | null) {
    if (phase !== 'ask' || (!nextTrigger && !words)) return;
    setTrigger(nextTrigger);
    setNotice(null);
    setPhase('thinking');
    try {
      setAnswer(await askSos({ trigger: nextTrigger, note: words, focusTask: task }));
    } catch {
      setAnswer(offlineAnswer(nextTrigger, words));
      setNotice('לא הצלחתי להתחבר עכשיו, אז זה צעד מהיר ששמור אצלי. הרגע הזה לא נרשם.');
    }
    setPhase('answer');
  }

  function submitNote(e: FormEvent) {
    e.preventDefault();
    void ask(null);
  }

  async function report(passed: boolean, helped: boolean): Promise<boolean> {
    if (!answer?.event_id) return true;
    try {
      await reportSosOutcome({ eventId: answer.event_id, interventionId: answer.intervention_id, passed, helped });
      return true;
    } catch {
      setNotice('התשובה לא נשמרה. אפשר לנסות שוב.');
      return false;
    }
  }

  async function passed() {
    setBusy('passed');
    if (await report(true, true)) {
      setClosing('שמרתי מה עזר, ואחזור לזה ברגע דומה.');
      setPhase('closed');
    }
    setBusy(null);
  }

  async function stillHard() {
    if (!answer) return;
    if (answer.pivot_attempt >= MAX_RETRIES || !answer.event_id) {
      setBusy('hard');
      await report(false, false);
      setBusy(null);
      openChat();
      return;
    }
    const failed = [...failedTypes, answer.intervention.strategy_type];
    setFailedTypes(failed);
    setNotice(null);
    setPhase('thinking');
    await report(false, false);
    try {
      setAnswer(await askSos({ trigger, note: words, focusTask: task, previous: answer, failedTypes: failed }));
    } catch {
      setNotice('לא הצלחתי להביא צעד אחר. אפשר לדבר איתי בצ׳אט.');
    }
    setPhase('answer');
  }

  function openChat() {
    const about = task ? ` עם "${task.title}"` : '';
    const said = words ? ` כתבתי: "${words.slice(0, 160)}".` : '';
    onClose();
    dispatchOpenAlmogChatWithPrefill(`היה לי עכשיו רגע קשה${about}.${said} `);
  }

  async function markTaskDone() {
    if (!task?.stepId) return;
    setBusy('task');
    if (await completeJourneyTask(task.stepId, task.id, task.pendingSlots?.[0])) {
      await report(true, true);
      onChanged?.();
      setClosing(`"${task.title}" מסומנת. עשית את זה דווקא ברגע הקשה.`);
      setPhase('closed');
    } else setNotice('המשימה לא סומנה. אפשר לנסות שוב.');
    setBusy(null);
  }

  async function saveStep() {
    if (!answer) return;
    setBusy('save');
    try {
      await saveSosStepAsTask(answer, task);
      setSavedAsTask(true);
      onChanged?.();
    } catch {
      setNotice('הצעד לא נוסף. אפשר לנסות שוב.');
    }
    setBusy(null);
  }

  const title =
    phase === 'closed' ? 'עברת את זה'
      : phase === 'ask' || phase === 'thinking' ? (firstName ? `${firstName}, אני איתך` : 'אני איתך')
        : mode === 'escalation' ? 'לא נשארים עם זה לבד'
          : mode === 'slow_down' ? 'מורידים הילוך'
            : mode === 'pivot' ? 'ננסה אחרת' : 'צעד אחד לעכשיו';

  return (
    <AnimatedDialog open onClose={onClose} aria-labelledby={titleId} zIndex={300} backdropClassName="absolute inset-0 bg-forest-950/60" panelClassName="nura-glass nura-glass-panel flex max-h-full max-w-md flex-col overflow-hidden rounded-[28px] text-start">
      <div className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-4">
        {phase === 'answer' ? (
          <Pressable onClick={() => { setAnswer(null); setFailedTypes([]); setNotice(null); setSavedAsTask(false); setPhase('ask'); }} aria-label="חזרה" className="-ms-2 grid size-11 shrink-0 place-items-center rounded-full"><ChevronRight className="size-6" aria-hidden /></Pressable>
        ) : (
          <AlmogAvatarChip size={40} />
        )}
        <h2 id={titleId} className="min-w-0 flex-1 font-display text-xl font-black leading-tight">{title}</h2>
        <Pressable onClick={onClose} aria-label="סגירה" className="grid size-11 shrink-0 place-items-center rounded-full bg-ink-100"><X className="size-5" aria-hidden /></Pressable>
      </div>

      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-5">
        <AnimatePresence mode="wait" initial={false}>
          {phase === 'ask' ? (
            <motion.div key="ask" {...fade}>
              <label htmlFor={noteId} className="block text-base font-semibold leading-snug">מה קורה עכשיו?</label>
              <form onSubmit={submitNote} className="mt-2 flex items-end gap-2 rounded-[22px] bg-surface-sunken p-1.5 ps-4 ring-1 ring-hairline focus-within:ring-2 focus-within:ring-(--hs-teal)">
                <textarea
                  id={noteId}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submitNote(e); }}
                  maxLength={NOTE_MAX}
                  rows={2}
                  enterKeyHint="send"
                  placeholder={task ? `מה קשה ב"${task.title}"?` : 'למשל: יום עמוס, ואני מול המקרר'}
                  className="min-h-11 flex-1 resize-none bg-transparent py-2 text-base leading-snug text-ink outline-hidden placeholder:text-ink-faint"
                />
                <Pressable onClick={() => void ask(null)} disabled={!words} aria-label="שליחה לאלמוג" className="grid size-11 shrink-0 place-items-center rounded-full bg-(--hs-amber) text-forest-950 disabled:bg-ink-200 disabled:text-ink-faint disabled:opacity-100"><ArrowUp className="size-5" strokeWidth={2.6} aria-hidden /></Pressable>
              </form>

              {focusTasks.length > 0 ? (
                <fieldset className="mt-4">
                  <legend className="text-sm font-semibold text-ink-soft">זה קשור למשימה? לא חובה</legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {focusTasks.slice(0, 4).map((t) => (
                      <Chip key={`${t.stepId}:${t.id}`} aria-pressed={task?.id === t.id} onClick={() => setTask(task?.id === t.id ? null : t)} className={`min-h-11 max-w-full ${task?.id === t.id ? 'ring-2 ring-(--hs-teal)' : ''}`}>
                        <span className="truncate">{t.emoji ? `${t.emoji} ` : ''}{t.title}</span>
                      </Chip>
                    ))}
                  </div>
                </fieldset>
              ) : null}

              <p className="mt-5 text-sm font-semibold text-ink-soft">{words ? 'אפשר לשלוח, או לבחור מה הכי קרוב' : 'או בלחיצה אחת, מה הכי קרוב'}</p>
              <div className="mt-1 grid grid-cols-2 gap-x-3">
                {TRIGGERS.map((t) => (
                  <Pressable key={t.id} onClick={() => void ask(t.id)} className="flex min-h-13 items-center gap-2.5 border-b border-hairline py-2 text-start text-base font-bold leading-tight last:col-span-2 last:border-b-0">
                    <t.icon className="size-5 shrink-0" style={{ color: t.accent }} aria-hidden />
                    {t.label}
                  </Pressable>
                ))}
              </div>
            </motion.div>
          ) : phase === 'thinking' ? (
            <motion.div key="thinking" {...fade}><Breath label="נשימה איטית אחת. אני מתאים לך צעד." /></motion.div>
          ) : phase === 'timer' ? (
            <motion.div key="timer" {...fade}>
              <p className="text-center text-lg font-extrabold leading-snug">{answer?.intervention.micro_step}</p>
              <StepTimer onDone={() => setPhase('answer')} />
              <Button variant="secondary" className="w-full" onClick={() => setPhase('answer')}>סיימתי</Button>
            </motion.div>
          ) : phase === 'closed' ? (
            <motion.div key="closed" {...fade} className="space-y-4">
              <p className="text-base leading-relaxed">{closing}</p>
              <Button variant="amber" className="w-full" onClick={onClose}>חזרה ליום שלי</Button>
              <EarlyReminderOffer />
            </motion.div>
          ) : answer ? (
            <motion.div key={answer.event_id ?? answer.intervention.micro_step} {...fade}>
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-base leading-relaxed">{answer.intervention.message}</p>
                <Pressable onClick={() => void play(answer.intervention.message, 'intervention_message')} disabled={ttsLoading(answer.intervention.message, 'intervention_message')} aria-label="להשמיע את ההודעה" className="-me-2 -mt-2 grid size-11 shrink-0 place-items-center text-ink-faint">
                  {ttsLoading(answer.intervention.message, 'intervention_message') ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Volume2 className="size-5" aria-hidden />}
                </Pressable>
              </div>

              {mode === 'escalation' ? (
                <div className="mt-4"><HelpLines /></div>
              ) : (
                <div className="mt-4 border-s-4 border-(--hs-amber) ps-4">
                  <p className="text-sm font-bold text-(--hs-amber)">{answer.intervention.label}</p>
                  <p className="mt-1 font-display text-[22px] font-extrabold leading-snug">{answer.intervention.micro_step}</p>
                  {answer.memory_hint ? <p className="mt-2 text-sm leading-snug text-ink-soft">{answer.memory_hint}</p> : null}
                </div>
              )}

              {mode === 'slow_down' ? <div className="mt-4"><HelpLines /></div> : null}

              {plainStep ? (
                <>
                  <Button variant="secondary" className="mt-5 w-full" onClick={() => setPhase('timer')}>לעשות את זה עכשיו, דקה אחת</Button>
                  <h3 className="mt-5 text-base font-bold">איך עכשיו?</h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button variant="amber" loading={busy === 'passed'} disabled={busy !== null} onClick={() => void passed()}>עזר לי</Button>
                    <Button variant="secondary" loading={busy === 'hard'} disabled={busy !== null} onClick={() => void stillHard()}>עדיין קשה</Button>
                  </div>
                </>
              ) : null}

              {notice ? <p role="alert" className="mt-3 text-sm font-semibold leading-snug text-(--hs-coral)">{notice}</p> : null}

              <div className="mt-4 divide-y divide-hairline border-t border-hairline">
                <Pressable onClick={openChat} className="flex min-h-12 w-full items-center text-base font-bold text-(--hs-teal)">לדבר על זה עם אלמוג</Pressable>
                {plainStep && task?.stepId ? <Pressable onClick={() => void markTaskDone()} disabled={busy !== null} className="flex min-h-12 w-full items-center text-start text-base font-bold">{`עשיתי את "${task.title}"`}</Pressable> : null}
                {plainStep && task && answer.blocker_id && !savedAsTask ? <Pressable onClick={() => void saveStep()} disabled={busy !== null} className="flex min-h-12 w-full items-center text-start text-base font-bold">הצעד הזה במקום המשימה, בינתיים</Pressable> : null}
                {savedAsTask ? <p className="py-3 text-sm leading-snug text-ink-soft">הצעד הקטן נכנס לתוכנית. המשימה המקורית תחזור בהדרגה כש{you} מוכנ{gender === 'female' ? 'ה' : ''}.</p> : null}
              </div>

              {answer.care_focus_active || answer.follow_up_scheduled ? (
                <p className="mt-3 text-sm leading-snug text-ink-faint">
                  {[answer.care_focus_active ? 'התזכורות האחרות מושתקות ליממה.' : '', answer.follow_up_scheduled ? 'אשאל אחר כך איך היה.' : ''].filter(Boolean).join(' ')}
                </p>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </AnimatedDialog>
  );
}
