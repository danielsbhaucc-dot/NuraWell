'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, Check, ChevronRight, Loader2, MessageCircle, Phone, Volume2, X } from 'lucide-react';
import { Button, Pressable } from '@/components/ui';
import { AlmogAvatarChip } from '@/lib/module-api/journey/components-journey-AlmogPresence';
import { dispatchOpenAlmogChatWithPrefill } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import type { FrictionCategory } from '@/lib/module-api/reminders/lib-ai-almog-commitments-friction';
import { buildDeterministicSosFallback, sosCategoryFromNote } from '../../lib/ai/guardian/sos';
import type { SosFocusTask } from '../../lib/ai/guardian/sos-memory';
import { completeJourneyTask } from '../../lib/client/complete-task';
import { askSos, readEarlyReminder, reportSosOutcome, saveSosStepAsTask, turnOnEarlyReminder, type SosAnswer } from '../../lib/client/sos-api';
import {
  SOS_ALMOG_BUBBLE,
  SOS_ALMOG_BUBBLE_BG,
  SOS_HEADER_BG,
  SOS_LABEL,
  SOS_TASK_ACTIVE,
  SOS_TRIGGER_BG,
  type SosQuickTriggerId,
} from '../../lib/ai/sos-dialog-surfaces';
import { detectCrisisSignals } from '../../lib/safety/crisis-detector';
import { ISRAEL_CRISIS_RESOURCES } from '../../lib/safety/crisis-resources';
import { AnimatedDialog } from '../shared/AnimatedDialog';
import { useSosTts } from './useSosTts';

const TRIGGERS: Array<{ id: SosQuickTriggerId; label: string; helper: string; emoji: string }> = [
  { id: 'emotional', label: 'לחוץ או עמוס', helper: 'רגש, עומס, עצבים', emoji: '😮‍💨' },
  { id: 'motivational', label: 'משעמם, אין כוח', helper: 'חוסר חשק או מוטיבציה', emoji: '😴' },
  { id: 'physiological', label: 'מתחשק או רעב', helper: 'חשק, עייפות, רעב', emoji: '🍽️' },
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
        <span aria-hidden className="sos-breathe absolute inset-0 rounded-full bg-primary-600 opacity-20" />
        <span aria-hidden className="sos-breathe absolute inset-4 rounded-full bg-secondary-600 opacity-35" />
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
        <a key={r.phone} href={`tel:${r.phone}`} className="flex min-h-14 items-center gap-3 glass-surface-home rounded-2xl px-4 py-2.5">
          <Phone className="size-5 shrink-0 text-coral-800" aria-hidden />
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
  if (state === 'on') return <p role="status" className="border-t border-primary-950/10 pt-4 text-base leading-snug">סגור. אפשר לכבות בהגדרות של אלמוג.</p>;
  return (
    <div className="border-t border-primary-950/10 pt-4">
      <p className="text-base font-semibold leading-snug">שאכתוב לך קצת לפני השעה שבדרך כלל קשה לך?</p>
      <Button
        variant="ghost"
        className="glass-surface-home mt-3 w-full"
        loading={state === 'saving'}
        onClick={() => { setState('saving'); turnOnEarlyReminder().then(() => setState('on'), () => setState('failed')); }}
      >
        כן, לכתוב לי לפני
      </Button>
      {state === 'failed' ? <p role="alert" className="mt-2 text-sm font-semibold text-coral-800">זה לא נשמר. אפשר לנסות שוב.</p> : null}
    </div>
  );
}

type Phase = 'gate' | 'ask' | 'thinking' | 'answer' | 'timer' | 'closed';

export function SosDialog({ onClose, focusTasks = [], firstName = '', onChanged }: {
  onClose: () => void;
  focusTasks?: SosFocusTask[];
  firstName?: string;
  onChanged?: () => void;
}) {
  const titleId = useId();
  const noteId = useId();
  const { play, isLoading: ttsLoading } = useSosTts();
  const [phase, setPhase] = useState<Phase>(() => (focusTasks.length > 0 ? 'gate' : 'ask'));
  const [note, setNote] = useState('');
  const [task, setTask] = useState<SosFocusTask | null>(focusTasks[0] ?? null);
  const [trigger, setTrigger] = useState<FrictionCategory | null>(null);
  const [answer, setAnswer] = useState<SosAnswer | null>(null);
  const [failedTypes, setFailedTypes] = useState<string[]>([]);
  const [closing, setClosing] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [savedAsTask, setSavedAsTask] = useState(false);

  const words = note.trim();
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
    phase === 'closed' ? (firstName ? `תודה, ${firstName}` : 'תודה ששיתפת')
      : phase === 'gate' ? (firstName ? `היי ${firstName}` : 'רגע לפני שממשיכים')
      : phase === 'ask' || phase === 'thinking' ? (firstName ? `${firstName}, אני איתך` : 'אני איתך')
        : mode === 'escalation' ? 'לא נשארים עם זה לבד'
          : mode === 'slow_down' ? 'מורידים הילוך'
            : mode === 'pivot' ? 'ננסה אחרת' : 'הנה מה שיכול לעזור עכשיו';
  const subtitle =
    phase === 'gate' ? 'קודם נבין אם זה קשור למשימה שעל הראש'
      : phase === 'closed' ? 'בפעם הבאה אדע מה עזר ומה פחות'
        : task ? `בקשר ל: ${task.emoji ? `${task.emoji} ` : ''}${task.title}`
          : 'נמצא צעד קטן אחד, יחד';
  // the message sometimes repeats the step word for word
  const step = answer?.intervention.micro_step.trim() ?? '';
  const message = answer ? (step && answer.intervention.message.includes(step) ? answer.intervention.message.replace(step, '').trim() : '') || answer.intervention.message : '';

  function back() {
    setAnswer(null);
    setFailedTypes([]);
    setNotice(null);
    setSavedAsTask(false);
    setPhase(phase === 'answer' ? 'ask' : 'gate');
  }
  const canGoBack = phase === 'answer' || (phase === 'ask' && focusTasks.length > 0);

  return (
    <AnimatedDialog open onClose={onClose} aria-labelledby={titleId} zIndex={300} backdropClassName="absolute inset-0 bg-ink-950/55 backdrop-blur-md" panelClassName="home-sheet flex max-h-full max-w-md flex-col overflow-hidden rounded-[28px] text-start shadow-lift">
      <div className="flex shrink-0 items-center gap-2.5 px-4 py-3.5 text-on-dark" style={SOS_HEADER_BG}>
        {canGoBack ? (
          <Pressable onClick={back} aria-label="חזרה" className="-ms-2 grid size-11 shrink-0 place-items-center rounded-full"><ChevronRight className="size-6" aria-hidden /></Pressable>
        ) : null}
        <AlmogAvatarChip size={44} />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="font-display text-xl font-black leading-tight">{title}</h2>
          <p className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug">{subtitle}</p>
        </div>
        <Pressable onClick={onClose} aria-label="סגירה" className="hero-glass grid size-11 shrink-0 place-items-center self-start rounded-full"><X className="size-5" aria-hidden /></Pressable>
      </div>

      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4">
        <AnimatePresence mode="wait" initial={false}>
          {phase === 'gate' ? (
            <motion.div key="gate" {...fade} className="space-y-4">
              <p className={SOS_ALMOG_BUBBLE} style={SOS_ALMOG_BUBBLE_BG}>
                {focusTasks.length > 1 ? 'קשה לך עם אחת מהמשימות של היום?' : `קשה לך עם "${focusTasks[0]?.title ?? ''}" עכשיו?`}
              </p>
              {focusTasks.length > 1 ? (
                <fieldset>
                  <legend className={SOS_LABEL}>על איזו משימה מדובר?</legend>
                  <div className="mt-2 grid gap-2">
                    {focusTasks.map((t) => {
                      const active = task?.id === t.id;
                      return (
                        <Pressable key={`${t.stepId}:${t.id}`} aria-pressed={active} onClick={() => setTask(t)} className={`glass-surface-home flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-start ${active ? SOS_TASK_ACTIVE : ''}`}>
                          <span className="text-xl leading-none" aria-hidden>{t.emoji ?? '🎯'}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-base font-black leading-snug text-primary-950">{t.title}</span>
                            {t.stepTitle ? <span className="block text-sm text-ink-soft">{t.stepTitle}</span> : null}
                          </span>
                          {active ? <Check className="size-5 shrink-0 text-primary-800" strokeWidth={3} aria-hidden /> : null}
                        </Pressable>
                      );
                    })}
                  </div>
                </fieldset>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => { setTask(task ?? focusTasks[0] ?? null); setPhase('ask'); }}>כן, קשה לי</Button>
                <Button variant="ghost" className="glass-surface-home" onClick={() => { setTask(null); setPhase('ask'); }}>לא, משהו אחר</Button>
              </div>
            </motion.div>
          ) : phase === 'ask' ? (
            <motion.div key="ask" {...fade} className="space-y-4">
              <p className={SOS_ALMOG_BUBBLE} style={SOS_ALMOG_BUBBLE_BG}>מה הכי קשה לך ברגע הזה? נתחיל ממקום אחד קטן, ונתקדם משם ביחד.</p>
              <div>
                <label htmlFor={noteId} className={SOS_LABEL}>{firstName ? `${firstName}, במילים שלך` : 'במילים שלך'}</label>
                <form onSubmit={submitNote} className="glass-surface-home mt-2 flex items-end gap-2 rounded-[22px] p-1.5 ps-4 focus-within:outline-2 focus-within:outline-primary-700">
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
                  <Pressable onClick={() => void ask(null)} disabled={!words} aria-label="שליחה לאלמוג" className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-800 text-on-dark disabled:bg-primary-950/10 disabled:text-ink-soft disabled:opacity-100"><ArrowUp className="size-5" strokeWidth={2.6} aria-hidden /></Pressable>
                </form>
              </div>
              <div aria-hidden className="home-divider" />
              <div>
                <p className={SOS_LABEL}>{words ? 'אפשר לשלוח, או לבחור מה הכי קרוב' : 'או בלחיצה אחת, מה הכי קרוב לרגע הזה?'}</p>
                <div className="mt-2 grid gap-2.5">
                  {TRIGGERS.map((t) => (
                    <Pressable key={t.id} onClick={() => void ask(t.id)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-start text-on-dark" style={SOS_TRIGGER_BG[t.id]}>
                      <span className="text-2xl leading-none" aria-hidden>{t.emoji}</span>
                      <span>
                        <span className="block text-base font-black leading-tight">{t.label}</span>
                        <span className="block text-sm font-semibold leading-snug">{t.helper}</span>
                      </span>
                    </Pressable>
                  ))}
                </div>
              </div>
            </motion.div>
          ) : phase === 'thinking' ? (
            <motion.div key="thinking" {...fade}><Breath label="נשימה איטית אחת. אני מתאים לך צעד." /></motion.div>
          ) : phase === 'timer' ? (
            <motion.div key="timer" {...fade}>
              <p className="text-center font-display text-lg font-extrabold leading-snug text-primary-950">{step}</p>
              <StepTimer onDone={() => setPhase('answer')} />
              <Button variant="ghost" className="glass-surface-home w-full" onClick={() => setPhase('answer')}>סיימתי</Button>
            </motion.div>
          ) : phase === 'closed' ? (
            <motion.div key="closed" {...fade} className="space-y-4">
              <p className={SOS_ALMOG_BUBBLE} style={SOS_ALMOG_BUBBLE_BG}>{closing}</p>
              <Button className="w-full" onClick={onClose}>חזרה ליום שלי</Button>
              <EarlyReminderOffer />
            </motion.div>
          ) : answer ? (
            <motion.div key={answer.event_id ?? step} {...fade} className="space-y-4">
              <div className={`flex items-start gap-2 ${SOS_ALMOG_BUBBLE}`} style={SOS_ALMOG_BUBBLE_BG}>
                <p className="min-w-0 flex-1">{message}</p>
                <Pressable onClick={() => void play(answer.intervention.message, 'intervention_message')} disabled={ttsLoading(answer.intervention.message, 'intervention_message')} aria-label="להשמיע את ההודעה" className="-me-2 -mt-1.5 grid size-11 shrink-0 place-items-center">
                  {ttsLoading(answer.intervention.message, 'intervention_message') ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Volume2 className="size-5" aria-hidden />}
                </Pressable>
              </div>

              {mode !== 'escalation' ? (
                <section className="glass-surface-home relative overflow-hidden rounded-[22px] p-4 ps-5">
                  <span aria-hidden className="absolute inset-y-4 start-0 w-1.5 rounded-e-full bg-accent-500" />
                  <h3 className="text-sm font-bold text-accent-800">הצעד שלך עכשיו: {answer.intervention.label}</h3>
                  <p className="mt-1.5 font-display text-xl font-extrabold leading-snug text-primary-950">{step}</p>
                  {answer.memory_hint ? <p className="mt-2 text-sm leading-snug text-ink-soft">{answer.memory_hint}</p> : null}
                  {plainStep ? <Button variant="amber" className="mt-3.5 w-full" onClick={() => setPhase('timer')}>עושים את זה עכשיו, דקה אחת</Button> : null}
                </section>
              ) : null}
              {plainStep ? null : <HelpLines />}

              {plainStep ? (
                <div>
                  <div aria-hidden className="home-divider mb-3" />
                  <h3 className={SOS_LABEL}>איך היה?</h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button loading={busy === 'passed'} disabled={busy !== null} onClick={() => void passed()}>עבר, תודה 🌱</Button>
                    <Button variant="ghost" className="glass-surface-home px-2" loading={busy === 'hard'} disabled={busy !== null} onClick={() => void stillHard()}>קשה, ננסה אחרת</Button>
                  </div>
                </div>
              ) : null}

              {notice ? <p role="alert" className="text-sm font-semibold leading-snug text-coral-800">{notice}</p> : null}

              <div className="divide-y divide-primary-950/10 border-t border-primary-950/10">
                <Pressable onClick={openChat} className="flex min-h-12 w-full items-center gap-2 text-base font-bold text-primary-900"><MessageCircle className="size-5" aria-hidden /> לדבר על זה עם אלמוג</Pressable>
                {plainStep && task?.stepId ? <Pressable onClick={() => void markTaskDone()} disabled={busy !== null} className="flex min-h-12 w-full items-center gap-2 text-start text-base font-bold text-primary-900"><Check className="size-5 shrink-0" aria-hidden /> {`עשיתי את "${task.title}"`}</Pressable> : null}
                {plainStep && task && answer.blocker_id && !savedAsTask ? <Pressable onClick={() => void saveStep()} disabled={busy !== null} className="flex min-h-12 w-full items-center text-start text-base font-bold text-primary-900">הצעד הזה במקום המשימה, בינתיים</Pressable> : null}
                {savedAsTask ? <p className="py-3 text-sm leading-snug text-ink-soft">הצעד הקטן נכנס לתוכנית. המשימה המקורית תחזור בהדרגה.</p> : null}
              </div>

              {answer.care_focus_active || answer.follow_up_scheduled ? (
                <p className="text-sm leading-snug text-ink-soft">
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
