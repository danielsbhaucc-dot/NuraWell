'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { JourneyAgentPanel } from './JourneyAgentPanel';
import type { AiFilledStep } from '@/lib/admin/journey-agent/fill-core';
import { confirmDialog } from '@/components/shared/dialogs';
import { useEffect, useRef, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  Save, ArrowRight, Plus, Trash2, Video, HelpCircle,
  Gamepad2, Heart, FileText, BookOpen, ListChecks, Sparkles, Brain, ChevronDown, Volume2,
  Loader2, Plug, AudioLines, UploadCloud, Check, Wand2
} from 'lucide-react';
import type {
  JourneyStep, QuizQuestion, GameItem, CommitmentData,
  Research, JourneyTask, JourneyHabit, QuestionTtsMeta,
  JourneyTaskLevelingConfig,
} from '../../lib/types/journey';
import { useMediaManager } from '@/lib/module-api/site-content/components-media-manager-MediaManagerProvider';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsGlassBtnClass, opsGlassBtnPrimaryClass, opsGlassCardClass } from '@/components/admin/OpsPanel';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { ConfirmDialog, type ConfirmDialogTone } from '@/components/admin/ConfirmDialog';
import type { MediaAsset } from '@/lib/module-api/site-content/components-media-manager-types';
import { buildJourneyStepUploadFolder } from '@/lib/module-api/site-content/lib-media-manager-folders';
import {
  formatSecondsAsClock,
  parseClockToSeconds,
  parseImmersiveAttentionStops,
  serializeImmersiveAttentionStops,
  type ImmersiveAttentionStop,
} from '@/lib/module-api/journey/lib-journey-immersiveAttentionStops';

interface StepEditorProps {
  step: JourneyStep | null;
  /** step number to start from when creating a new step */
  defaultStepNumber?: number;
}
type EditorSectionId = 'basic' | 'video' | 'quiz' | 'game' | 'commitment' | 'research' | 'tasks' | 'habits' | 'pdf';

type JourneyStationOption = { id: string; title: string; sort_order: number };
type AudioPlaylistOption = { id: string; title: string; is_published: boolean; track_count: number };

const emptyQuiz: QuizQuestion = { id: '', question: '', options: ['', '', '', ''], correct_index: 0, explanation: '' };
const emptyGame: GameItem = { id: '', statement: '', is_true: true, explanation: '' };
const emptyResearch: Research = { id: '', title: '', authors: '', year: '', journal: '', finding: '', url: null };
const emptyTask: JourneyTask = {
  id: '',
  title: '',
  description: null,
  emoji: '✅',
  schedule: 'one_time',
  times_per_day: 1,
  weekly_day: 0,
};
const emptyHabit: JourneyHabit = {
  id: '',
  title: '',
  description: null,
  emoji: '💪',
  frequency: 'daily',
  weekly_day: 0,
};
const emptyAttentionStop: ImmersiveAttentionStop = {
  id: '',
  time_seconds: 105,
  question: 'האם לדעתך זה אומר שהגוף שורף המבורגר שלם רק כי שתינו מים לפני הארוחה?',
  feedback: 'לא. שתיית מים לפני הארוחה יכולה לתרום לתחושת שובע ולעזור לצרוך מעט פחות קלוריות, אבל מדובר בדרך כלל בהבדל מתון של עשרות קלוריות - לא שריפה של ארוחה שלמה.',
  auto_resume_seconds: 10,
};

function genId() { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

type AiFillMode = 'initial' | 'clarifying' | 'generating' | 'done';

type AiClarificationQuestion = {
  id: string;
  label: string;
  help_text?: string;
  input_type: 'textarea' | 'text' | 'select';
  required: boolean;
};

type AiChatEntry = { id: string; role: 'ai' | 'user'; text: string };

const CLARIFICATION_PHASE_LABEL: Record<'research' | 'lesson_transcript' | 'user_goal', string> = {
  research: 'מחקר',
  lesson_transcript: 'תמלול שיעור',
  user_goal: 'יעד משתמש',
};

function createDefaultLeveling(): JourneyTaskLevelingConfig {
  const easy = genId();
  const start = genId();
  const target = genId();
  return {
    levels: [
      { id: easy, label: 'רמה קלה', description: '', order: 0, is_minimum_viable: true },
      { id: start, label: 'רמת התחלה', description: '', order: 1 },
      { id: target, label: 'יעד מומלץ', description: '', order: 2, is_recommended: true },
    ],
    start_level_id: start,
    recommended_level_id: target,
    level_up_after_success_days: 7,
    allow_user_downgrade: true,
    allow_user_upgrade: true,
    ai_rationale: null,
  };
}

function updateTaskLeveling(
  tasks: JourneyTask[],
  taskIndex: number,
  updater: (prev: JourneyTaskLevelingConfig) => JourneyTaskLevelingConfig
): JourneyTask[] {
  const arr = [...tasks];
  const task = arr[taskIndex];
  if (!task) return tasks;
  const prev = task.leveling ?? createDefaultLeveling();
  arr[taskIndex] = { ...task, leveling: updater(prev) };
  return arr;
}

/** שלבי השמירה כשיש הקראות (TTS) — מוצגים עם אחוזים כדי שלא ייראה תקוע. */
const SAVE_STAGES = [
  { key: 'connect', label: 'מתחבר ל-ElevenLabs', icon: Plug, until: 12 },
  { key: 'transcribe', label: 'ממיר טקסט לדיבור (Liam)', icon: AudioLines, until: 45 },
  { key: 'audio', label: 'יוצר ודוחס אודיו', icon: Volume2, until: 80 },
  { key: 'upload', label: 'מעלה ל-Cloudflare R2 ושומר', icon: UploadCloud, until: 100 },
] as const;

function activeSaveStageIndex(pct: number): number {
  const idx = SAVE_STAGES.findIndex((s) => pct < s.until);
  return idx === -1 ? SAVE_STAGES.length - 1 : idx;
}

/** שלבי המילוי האוטומטי עם AI — מציג בדיוק מה ה-LLM עושה כרגע. */
const AIFILL_STAGES = [
  { key: 'connect', label: 'מתחבר ל-AI (LLaMA 4)', icon: Plug, until: 15 },
  { key: 'analyze', label: 'קורא ומנתח את הטקסט', icon: Brain, until: 42 },
  { key: 'generate', label: 'מנסח כותרת, סיכום, שאלות, משימות והרגלים', icon: Wand2, until: 68 },
  { key: 'research', label: 'נכנס לקישורי המחקרים, קורא ומסכם לזיכרון', icon: FileText, until: 92 },
  { key: 'finalize', label: 'מסדר ומשבץ בכל הסעיפים', icon: ListChecks, until: 100 },
] as const;

/**
 * מחלץ הודעת שגיאה קריאה מתגובת שרת — מטפל גם במקרה ש-error הוא אובייקט
 * (למשל פירוט ולידציה) כדי שלא יוצג "[object Object]" למשתמש.
 */
function extractErrorMessage(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const err = (data as { error?: unknown }).error;
  if (typeof err === 'string') return err.trim() || null;
  if (err && typeof err === 'object') {
    const maybeMsg = (err as { message?: unknown }).message;
    if (typeof maybeMsg === 'string' && maybeMsg.trim()) return maybeMsg.trim();
    try {
      return JSON.stringify(err);
    } catch {
      return null;
    }
  }
  return null;
}

function TtsStatusBadge({ text, tts }: { text: string; tts?: QuestionTtsMeta | null }) {
  const trimmed = text.trim();
  if (!trimmed) {
    return (
      <span className="text-xs font-semibold text-ink-faint">אין טקסט להקראה</span>
    );
  }
  if (tts?.status === 'ready' && tts.url) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-primary-800">
        <Volume2 className="w-3 h-3" />
        הקראה מוכנה
        {tts.size_bytes ? (
          <span className="font-normal text-primary-800/80">
            ({Math.max(1, Math.round(tts.size_bytes / 1024))}KB)
          </span>
        ) : null}
      </span>
    );
  }
  if (tts?.status === 'error') {
    return (
      <span className="text-xs font-bold text-coral-800" title={tts.error}>
        ההקראה נכשלה. ננסה שוב בשמירה
      </span>
    );
  }
  return (
    <span className="text-xs font-semibold text-ink-soft">יווצר/יעודכן בשמירה</span>
  );
}

export function StepEditor({ step, defaultStepNumber }: StepEditorProps) {
  const { open: openMediaManager } = useMediaManager();
  const router = useRouter();
  const pathname = usePathname();
  const journeyListPath = pathname.startsWith('/ops') ? '/ops/journey' : '/journey';
  const isNew = !step;
  const [saving, setSaving] = useState(false);
  const [feedbackPopup, setFeedbackPopup] = useState<{
    title: string;
    message: string;
    tone: ConfirmDialogTone;
  } | null>(null);
  const [aiFillConfirmOpen, setAiFillConfirmOpen] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const [saveStageIndex, setSaveStageIndex] = useState(0);
  const [saveHasTts, setSaveHasTts] = useState(false);
  const saveTimerRef = useRef<number | null>(null);
  const [researchScanning, setResearchScanning] = useState<number | null>(null);
  const [researchSyncing, setResearchSyncing] = useState<number | 'all' | null>(null);
  const [researchMessage, setResearchMessage] = useState<string | null>(null);
  const [ttsSaveMessage, setTtsSaveMessage] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<EditorSectionId>('basic');
  const [expandedResearch, setExpandedResearch] = useState<number | null>(0);
  const [expandedTask, setExpandedTask] = useState<number | null>(0);
  const [expandedHabit, setExpandedHabit] = useState<number | null>(0);
  const [expandedQuiz, setExpandedQuiz] = useState<number | null>(null);
  const [expandedGame, setExpandedGame] = useState<number | null>(null);

  // AI auto-fill (LLaMA 4 via Groq/OpenRouter)
  const [aiPanelOpen, setAiPanelOpen] = useState(isNew);
  const [aiSourceText, setAiSourceText] = useState('');
  const [aiFilling, setAiFilling] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiProgress, setAiProgress] = useState(0);
  const [aiStageIndex, setAiStageIndex] = useState(0);
  const aiTimerRef = useRef<number | null>(null);
  const [aiFillMode, setAiFillMode] = useState<AiFillMode>('initial');
  const [aiSessionId, setAiSessionId] = useState<string | null>(null);
  const [aiClarificationPhase, setAiClarificationPhase] = useState<
    'research' | 'lesson_transcript' | 'user_goal'
  >('research');
  const [aiSummarySoFar, setAiSummarySoFar] = useState('');
  const [aiClarificationQuestions, setAiClarificationQuestions] = useState<AiClarificationQuestion[]>([]);
  const [aiClarificationAnswers, setAiClarificationAnswers] = useState<Record<string, string>>({});
  const [aiChatLog, setAiChatLog] = useState<AiChatEntry[]>([]);
  const aiChatEndRef = useRef<HTMLDivElement | null>(null);

  const pushChat = (role: 'ai' | 'user', text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setAiChatLog((prev) => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, text: clean }]);
  };

  useEffect(() => {
    aiChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [aiChatLog.length, aiClarificationQuestions.length]);

  // Basic fields
  const [title, setTitle] = useState(step?.title || '');
  const [description, setDescription] = useState(step?.description || '');
  const [stepNumber, setStepNumber] = useState(step?.step_number || defaultStepNumber || 1);
  const [isPublished, setIsPublished] = useState(step?.is_published || false);
  const [durationMinutes, setDurationMinutes] = useState(step?.duration_minutes || 8);
  const [summaryText, setSummaryText] = useState(step?.summary_text || '');
  const [stations, setStations] = useState<JourneyStationOption[]>([]);
  const [stationId, setStationId] = useState<string>(step?.station_id ?? '');
  const [audioPlaylists, setAudioPlaylists] = useState<AudioPlaylistOption[]>([]);
  const [audioPlaylistId, setAudioPlaylistId] = useState<string>(step?.audio_playlist_id ?? '');
  const stationTitle = stations.find((s) => s.id === stationId)?.title ?? 'ללא תחנה';
  const stepUploadFolder = buildJourneyStepUploadFolder({
    stationTitle,
    stepNumber,
    stepTitle: title,
  });

  useEffect(() => {
    if (!step) {
      setImmersiveAttentionStops([]);
      return;
    }
    setImmersiveAttentionStops(parseImmersiveAttentionStops(step.text_content));
  }, [step]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/v1/admin/journey-stations', { credentials: 'include' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as unknown;
        if (!Array.isArray(data) || cancelled) return;
        const list = data as JourneyStationOption[];
        setStations(
          [...list].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.title.localeCompare(b.title, 'he'))
        );
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/v1/admin/audio/playlists', { credentials: 'include' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as unknown;
        if (!Array.isArray(data) || cancelled) return;
        setAudioPlaylists(data as AudioPlaylistOption[]);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearInterval(saveTimerRef.current);
      if (aiTimerRef.current) window.clearInterval(aiTimerRef.current);
    };
  }, []);

  // Video
  const [videoProvider, setVideoProvider] = useState<string>(step?.video_provider || 'heygen');
  const [videoExternalId, setVideoExternalId] = useState(step?.video_external_id || '');
  const [videoExternalUrl, setVideoExternalUrl] = useState(step?.video_external_url || '');
  const [videoTitle, setVideoTitle] = useState(step?.video_title || '');
  const [immersiveAttentionStops, setImmersiveAttentionStops] = useState<ImmersiveAttentionStop[]>(
    parseImmersiveAttentionStops(step?.text_content)
  );

  // Structured data
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>(step?.quiz_questions || []);
  const [gameItems, setGameItems] = useState<GameItem[]>(step?.game_items || []);
  const [commitment, setCommitment] = useState<CommitmentData | null>(step?.commitment || null);
  const [researches, setResearches] = useState<Research[]>(step?.researches || []);
  const [tasks, setTasks] = useState<JourneyTask[]>(step?.tasks || []);
  const [habits, setHabits] = useState<JourneyHabit[]>(step?.habits || []);

  // PDF
  const [pdfUrl, setPdfUrl] = useState(step?.pdf_url || '');
  const [pdfName, setPdfName] = useState(step?.pdf_name || '');

  const applyAiFilledStep = (s: AiFilledStep) => {
    if (s.title) setTitle(s.title);
    if (s.description) setDescription(s.description);
    if (s.summary_text) setSummaryText(s.summary_text);
    if (s.duration_minutes) setDurationMinutes(s.duration_minutes);
    setQuizQuestions(s.quiz_questions ?? []);
    setGameItems(s.game_items ?? []);
    setCommitment(s.commitment ?? null);
    setResearches(s.researches ?? []);
    setTasks(s.tasks ?? []);
    setHabits(s.habits ?? []);
    setImmersiveAttentionStops(s.attention_stops ?? []);
  };

  /** The agent's draft replaces these fields, so ask first when there is something in them. */
  const applyAgentDraft = async (s: AiFilledStep): Promise<boolean> => {
    const formHasContent =
      [title, summaryText, description].some((v) => v.trim()) ||
      [quizQuestions, gameItems, tasks, habits, researches, immersiveAttentionStops].some((list) => list.length > 0) ||
      commitment !== null;
    if (
      formHasContent &&
      !(await confirmDialog({
        title: 'להחליף את מה שכבר כתוב בצעד?',
        message: 'הטיוטה תחליף את הכותרת, הסיכום, השאלות, המשחק, המשימות, ההרגלים והמחקרים שבטופס. הווידאו נשאר, ושום דבר לא נשמר עד לחיצה על שמירה.',
        confirmLabel: 'להחליף',
        cancelLabel: 'לא עכשיו',
        tone: 'warning',
      }))
    )
      return false;
    applyAiFilledStep(s);
    return true;
  };

  const runAiGeneration = async (
    text: string,
    options?: { clarificationAnswers?: Record<string, string>; analysisSummary?: string }
  ) => {
    setAiFillMode('generating');
    setAiFilling(true);
    setAiError(null);
    setAiMessage(null);
    setAiProgress(4);
    setAiStageIndex(0);

    const stopTicker = () => {
      if (aiTimerRef.current) {
        window.clearInterval(aiTimerRef.current);
        aiTimerRef.current = null;
      }
    };
    const startLlmTicker = () => {
      stopTicker();
      const startedAt = Date.now();
      aiTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startedAt;
        const pct = Math.min(58, 12 + Math.round((elapsed / 22000) * 46));
        setAiProgress((prev) => (pct > prev ? pct : prev));
      }, 250);
    };

    const fail = (msg: string) => {
      stopTicker();
      setAiError(msg);
      setAiFillMode('initial');
    };

    type StreamStep = {
      title: string;
      description: string;
      summary_text: string;
      duration_minutes: number;
      quiz_questions: QuizQuestion[];
      game_items: GameItem[];
      commitment: CommitmentData | null;
      researches: Research[];
      tasks: JourneyTask[];
      habits: JourneyHabit[];
      attention_stops: ImmersiveAttentionStop[];
    };
    type StreamEvent =
      | { phase: 'analyze' }
      | { phase: 'generated'; provider?: string; detected_links?: number; researches?: number; research_to_scan?: number }
      | { phase: 'research'; processed: number; total: number }
      | {
          phase: 'done';
          provider?: string;
          step: StreamStep;
          research_scan?: { detected_links?: number; researches?: number; scanned: number; errors: string[] };
        }
      | { phase: 'error'; error?: string };

    let doneEvent: Extract<StreamEvent, { phase: 'done' }> | null = null;
    let streamError: string | null = null;

    const applyEvent = (evt: StreamEvent) => {
      switch (evt.phase) {
        case 'analyze':
          setAiStageIndex(1);
          setAiProgress((p) => Math.max(p, 12));
          startLlmTicker();
          break;
        case 'generated': {
          stopTicker();
          setAiStageIndex(2);
          setAiProgress((p) => Math.max(p, 62));
          if (!evt.research_to_scan) {
            setAiStageIndex(3);
            setAiProgress((p) => Math.max(p, 90));
          }
          break;
        }
        case 'research': {
          stopTicker();
          setAiStageIndex(3);
          const ratio = evt.total > 0 ? evt.processed / evt.total : 1;
          setAiProgress((p) => Math.max(p, Math.min(94, 62 + Math.round(ratio * 30))));
          break;
        }
        case 'done':
          stopTicker();
          doneEvent = evt;
          setAiStageIndex(AIFILL_STAGES.length - 1);
          setAiProgress(100);
          break;
        case 'error':
          streamError = evt.error || 'המילוי האוטומטי נכשל';
          break;
      }
    };

    try {
      const res = await fetch('/api/v1/admin/journey-steps/ai-fill', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceText: text,
          stepNumber,
          clarificationAnswers: options?.clarificationAnswers,
          analysisSummary: options?.analysisSummary,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => null)) as { error?: unknown } | null;
        throw new Error(extractErrorMessage(errData) ?? `שגיאה ${res.status}`);
      }

      startLlmTicker();
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const consumeLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let evt: StreamEvent | null = null;
        try {
          evt = JSON.parse(trimmed) as StreamEvent;
        } catch {
          return;
        }
        if (evt) applyEvent(evt);
      };

      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) consumeLine(line);
      }
      if (buffer.trim()) consumeLine(buffer);

      stopTicker();

      if (streamError) {
        fail(streamError);
        return;
      }
      const done = doneEvent as Extract<StreamEvent, { phase: 'done' }> | null;
      if (!done || !done.step) {
        fail('המילוי האוטומטי לא הושלם. נסו שוב.');
        return;
      }

      const s = done.step;
      if (s.title) setTitle(s.title);
      if (s.description) setDescription(s.description);
      if (s.summary_text) setSummaryText(s.summary_text);
      if (s.duration_minutes) setDurationMinutes(s.duration_minutes);
      setQuizQuestions(s.quiz_questions ?? []);
      setGameItems(s.game_items ?? []);
      setCommitment(s.commitment ?? null);
      setResearches(s.researches ?? []);
      setTasks(s.tasks ?? []);
      setHabits(s.habits ?? []);
      setImmersiveAttentionStops(s.attention_stops ?? []);

      const scannedCount = done.research_scan?.scanned ?? 0;
      const detectedLinks = done.research_scan?.detected_links ?? 0;
      const parts = [
        s.quiz_questions?.length ? `${s.quiz_questions.length} שאלות` : null,
        s.game_items?.length ? `${s.game_items.length} טענות משחק` : null,
        s.commitment ? 'התחייבות' : null,
        s.researches?.length
          ? `${s.researches.length} מחקרים${scannedCount ? ` (${scannedCount} נקראו מהקישור)` : ''}`
          : null,
        s.tasks?.length ? `${s.tasks.length} משימות` : null,
        s.habits?.length ? `${s.habits.length} הרגלים` : null,
        s.attention_stops?.length ? `${s.attention_stops.length} נקודות קשב` : null,
      ].filter(Boolean);
      const linksNote =
        detectedLinks > 1 ? `זוהו ${detectedLinks} קישורי מחקר ונסרקו אוטומטית. ` : '';
      setAiMessage(
        `מולא אוטומטית (${done.provider ?? 'AI'}): ${parts.join(' · ') || 'כותרת וסיכום'}. ` +
          linksNote +
          'עברו על הסעיפים, הוסיפו וידאו, ואז שמרו. בשמירה אלמוג לומד גם את סיכומי המחקרים.'
      );
      setAiFillMode('done');
      setAiPanelOpen(false);
    } catch (e) {
      fail(hebrewError(e, 'שגיאה במילוי אוטומטי'));
    } finally {
      stopTicker();
      setAiFilling(false);
    }
  };

  const handleAiClarificationSubmit = async () => {
    const text = aiSourceText.trim();
    for (const q of aiClarificationQuestions) {
      if (q.required && !aiClarificationAnswers[q.id]?.trim()) {
        setAiError(`נא לענות על: ${q.label}`);
        return;
      }
    }
    setAiError(null);

    const answeredQuestions = aiClarificationQuestions;
    const answersSnapshot = aiClarificationAnswers;
    const userReply = answeredQuestions
      .map((q) => answersSnapshot[q.id]?.trim())
      .filter(Boolean)
      .join('\n');
    if (userReply) pushChat('user', userReply);

    setAiFilling(true);
    try {
      const res = await fetch('/api/v1/admin/journey-steps/ai-fill/session', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'answer',
          sourceText: text,
          sessionId: aiSessionId,
          phase: aiClarificationPhase,
          summarySoFar: aiSummarySoFar,
          answers: answersSnapshot,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        status?: string;
        error?: string;
        sessionId?: string;
        phase?: 'research' | 'lesson_transcript' | 'user_goal';
        summary_so_far?: string;
        questions?: AiClarificationQuestion[];
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'שגיאה בשליחת תשובות');
      }
      if (data.sessionId) setAiSessionId(data.sessionId);
      if (data.summary_so_far) setAiSummarySoFar(data.summary_so_far);
      if (data.status === 'ready') {
        pushChat('ai', 'מצוין, יש לי את כל מה שצריך. בונה עכשיו את הצעד 🚀');
        await runAiGeneration(text, {
          clarificationAnswers: answersSnapshot,
          analysisSummary: data.summary_so_far ?? aiSummarySoFar,
        });
        return;
      }
      pushChat(
        'ai',
        data.summary_so_far?.trim()
          ? `תודה! עדכנתי את ההבנה:\n${data.summary_so_far.trim()}\n\nעוד כמה שאלות:`
          : 'תודה! עוד כמה שאלות שיחדדו את הצעד:'
      );
      setAiClarificationPhase(data.phase ?? 'user_goal');
      setAiClarificationQuestions(data.questions ?? []);
      setAiClarificationAnswers({});
      setAiFillMode('clarifying');
    } catch (e) {
      setAiError(hebrewError(e, 'שגיאה בשיחת חידוד'));
    } finally {
      setAiFilling(false);
    }
  };

  const showAlert = (title: string, message: string, tone: ConfirmDialogTone = 'warning') => {
    setFeedbackPopup({ title, message, tone });
  };

  const handleAiFill = async () => {
    const text = aiSourceText.trim();
    if (text.length < 40) {
      setAiError('הדבק טקסט ארוך יותר (לפחות 40 תווים) כדי ש-AI יוכל למלא את הצעד.');
      return;
    }

    const hasExistingContent =
      title.trim() ||
      summaryText.trim() ||
      description.trim() ||
      quizQuestions.length > 0 ||
      gameItems.length > 0 ||
      tasks.length > 0 ||
      habits.length > 0 ||
      researches.length > 0 ||
      immersiveAttentionStops.length > 0 ||
      commitment;
    if (hasExistingContent) {
      setAiFillConfirmOpen(true);
      return;
    }

    await startAiFill();
  };

  const startAiFill = async () => {
    setAiFillConfirmOpen(false);
    const text = aiSourceText.trim();

    setAiError(null);
    setAiMessage(null);
    setAiFillMode('initial');
    setAiClarificationAnswers({});
    setAiClarificationQuestions([]);
    setAiSummarySoFar('');
    setAiSessionId(null);
    setAiChatLog([
      {
        id: `${Date.now()}-start`,
        role: 'user',
        text: 'הדבקתי את תוכן השיעור, בוא נבנה ממנו צעד מדויק.',
      },
    ]);

    setAiFilling(true);
    try {
      const res = await fetch('/api/v1/admin/journey-steps/ai-fill/session', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', sourceText: text }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        status?: string;
        error?: string;
        sessionId?: string;
        phase?: 'research' | 'lesson_transcript' | 'user_goal';
        summary_so_far?: string;
        questions?: AiClarificationQuestion[];
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'שגיאה בהתחלת session חידוד');
      }
      if (data.sessionId) setAiSessionId(data.sessionId);
      if (data.summary_so_far) setAiSummarySoFar(data.summary_so_far);

      if (data.status === 'ready') {
        pushChat('ai', 'קראתי את החומר ויש לי מספיק מידע. מתחיל לבנות את הצעד 🚀');
        await runAiGeneration(text, { analysisSummary: data.summary_so_far ?? '' });
        return;
      }

      pushChat(
        'ai',
        data.summary_so_far?.trim()
          ? `קראתי את החומר. הנה מה שהבנתי עד כה:\n${data.summary_so_far.trim()}\n\nכמה שאלות שיעזרו לי לבנות צעד מדויק:`
          : 'קראתי את החומר. כדי לבנות צעד מדויק, יש לי כמה שאלות חידוד:'
      );
      setAiClarificationPhase(data.phase ?? 'research');
      setAiClarificationQuestions(data.questions ?? []);
      setAiFillMode('clarifying');
    } catch (e) {
      setAiError(hebrewError(e, 'שגיאה במילוי אוטומטי'));
    } finally {
      setAiFilling(false);
    }
  };

  const handleSave = async () => {
    if (!title.trim()) {
      showAlert('חסרה כותרת', 'חובה להזין כותרת לצעד.', 'warning');
      return;
    }

    const ttsCount =
      quizQuestions.filter((q) => q.question.trim()).length +
      gameItems.filter((g) => g.statement.trim()).length;
    const hasTts = ttsCount > 0;

    setSaving(true);
    setTtsSaveMessage(null);
    setSaveHasTts(hasTts);
    setSaveProgress(hasTts ? 3 : 30);
    setSaveStageIndex(0);

    // הערכת משך לפי כמות פריטי ההקראה — מניע את האחוזים כדי שלא ייראה תקוע.
    const estTotalMs = hasTts ? Math.max(7000, ttsCount * 6500) : 4000;
    const startedAt = Date.now();
    if (saveTimerRef.current) window.clearInterval(saveTimerRef.current);
    saveTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.min(95, Math.round((elapsed / estTotalMs) * 100));
      setSaveProgress((prev) => (pct > prev ? pct : prev));
      setSaveStageIndex(activeSaveStageIndex(pct));
    }, 200);

    const finishProgress = () => {
      if (saveTimerRef.current) {
        window.clearInterval(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };

    const body: Record<string, unknown> = {
      title,
      description: description || null,
      step_number: stepNumber,
      station_id: stationId.trim() ? stationId.trim() : null,
      is_published: isPublished,
      duration_minutes: durationMinutes,
      summary_text: summaryText || null,
      video_provider: videoProvider || null,
      video_external_id: videoProvider === 'custom' ? null : (videoExternalId.trim() || null),
      video_external_url:
        videoProvider === 'custom' || videoProvider === 'bunny'
          ? (videoExternalUrl.trim() || null)
          : null,
      video_title: videoTitle || null,
      text_content: serializeImmersiveAttentionStops(immersiveAttentionStops, step?.text_content ?? null),
      quiz_questions: quizQuestions, game_items: gameItems,
      commitment, researches, tasks, habits,
      pdf_url: pdfUrl || null, pdf_name: pdfName || null,
      audio_playlist_id: audioPlaylistId.trim() ? audioPlaylistId.trim() : null,
    };

    if (!isNew) body.id = step!.id;

    try {
      const res = await fetch('/api/v1/admin/journey-steps', {
        method: isNew ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      finishProgress();
      setSaveStageIndex(SAVE_STAGES.length - 1);
      setSaveProgress(100);

      if (res.ok) {
        const saved = (await res.json()) as {
          quiz_questions?: QuizQuestion[];
          game_items?: GameItem[];
          tts_sync?: { generated: number; skipped: number; deleted: number; errors?: string[] };
        };
        if (Array.isArray(saved.quiz_questions)) setQuizQuestions(saved.quiz_questions);
        if (Array.isArray(saved.game_items)) setGameItems(saved.game_items);
        if (saved.tts_sync) {
          const { generated, skipped, deleted, errors } = saved.tts_sync;
          const errSuffix = errors?.length ? ` (${errors.length} שגיאות)` : '';
          setTtsSaveMessage(
            `הקראות: ${generated} נוצרו, ${skipped} ללא שינוי, ${deleted} נמחקו${errSuffix}`
          );
        }
        router.push(journeyListPath);
        router.refresh();
      } else {
        const err = await res.json().catch(() => ({}));
        showAlert('שגיאה בשמירה', String(err.error || 'Unknown'), 'danger');
        setSaving(false);
      }
    } catch (e) {
      finishProgress();
      showAlert(
        'שגיאה בשמירה',
        hebrewError(e, 'אין תקשורת עם השרת. אפשר לנסות שוב.'),
        'danger',
      );
      setSaving(false);
    }
  };

  const patchResearch = (index: number, patch: Partial<Research>) => {
    setResearches((prev) => {
      const arr = [...prev];
      arr[index] = { ...arr[index], ...patch };
      return arr;
    });
  };

  const scanResearch = async (index: number) => {
    const research = researches[index];
    if (!research) return;
    if (!research.url && !research.source_text?.trim()) {
      showAlert(
        'חסר מקור לסריקה',
        'צריך קישור למחקר או טקסט/Abstract בשדה הטקסט לסריקה.',
        'warning',
      );
      return;
    }

    setResearchScanning(index);
    setResearchMessage(null);
    patchResearch(index, { scan_status: 'scanning', scan_error: undefined });

    try {
      const res = await fetch('/api/v1/admin/research/scan', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: research.title,
          authors: research.authors,
          year: research.year,
          journal: research.journal,
          finding: research.finding,
          url: research.url,
          sourceText: research.source_text,
        }),
      });
      const data = (await res.json()) as Partial<Research> & {
        error?: string;
        sourceText?: string;
        provider?: string;
        model?: string;
      };
      if (!res.ok) throw new Error(data.error ?? 'סריקה נכשלה');

      patchResearch(index, {
        source_text: data.sourceText ?? research.source_text,
        ai_summary: data.ai_summary ?? '',
        key_findings: data.key_findings ?? [],
        practical_takeaway: data.practical_takeaway ?? '',
        limitations: data.limitations ?? '',
        evidence_level: data.evidence_level ?? 'unknown',
        last_scanned_at: data.last_scanned_at ?? new Date().toISOString(),
        scan_status: 'ready',
        scan_error: undefined,
      });
      setResearchMessage(`המחקר נסרק בהצלחה (${data.provider ?? 'AI'}). יש לשמור את הצעד כדי לסנכרן אוטומטית לאלמוג.`);
    } catch (e) {
      const msg = hebrewError(e, 'הסיכום נכשל. אפשר לנסות שוב.');
      patchResearch(index, { scan_status: 'error', scan_error: msg });
      setResearchMessage(msg);
    } finally {
      setResearchScanning(null);
    }
  };

  const syncResearchesToAlmog = async (index?: number) => {
    if (isNew || !step?.id) {
      showAlert('יש לשמור קודם', 'צריך לשמור את הצעד לפני סנכרון ידני לאלמוג.', 'warning');
      return;
    }

    const research = typeof index === 'number' ? researches[index] : null;
    setResearchSyncing(typeof index === 'number' ? index : 'all');
    setResearchMessage(null);

    try {
      const res = await fetch('/api/v1/admin/research/sync', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stepId: step.id,
          ...(research?.id ? { researchId: research.id } : {}),
        }),
      });
      const data = (await res.json()) as {
        researches?: Research[];
        synced?: number;
        skipped?: number;
        error?: string;
        errors?: string[];
      };
      if (!res.ok) throw new Error(data.error ?? 'סנכרון נכשל');
      if (Array.isArray(data.researches)) setResearches(data.researches);
      const suffix = data.errors?.length ? ` שגיאות: ${data.errors.join(' | ')}` : '';
      setResearchMessage(`סונכרנו ${data.synced ?? 0} מחקרים לאלמוג.${suffix}`);
    } catch (e) {
      setResearchMessage(hebrewError(e, 'העדכון נכשל. אפשר לנסות שוב.'));
    } finally {
      setResearchSyncing(null);
    }
  };

  const sectionOrder: EditorSectionId[] = ['basic', 'video', 'quiz', 'game', 'commitment', 'research', 'tasks', 'habits', 'pdf'];
  const activeSectionIndex = sectionOrder.indexOf(activeSection);
  const canGoBack = activeSectionIndex > 0;
  const canGoNext = activeSectionIndex < sectionOrder.length - 1;

  const goPrevSection = () => {
    if (!canGoBack) return;
    setActiveSection(sectionOrder[activeSectionIndex - 1]);
  };

  const goNextSection = () => {
    if (!canGoNext) return;
    setActiveSection(sectionOrder[activeSectionIndex + 1]);
  };

  return (
    <div className="space-y-5 pb-28 sm:pb-24">
      <OpsPageHeader
        icon={BookOpen}
        title={isNew ? 'צעד חדש' : step!.title}
        description={isNew ? 'ממלאים לבד או נותנים ל-AI טיוטה, ורק אז שומרים.' : `צעד ${step!.step_number} במסע. השינויים מגיעים למשתמשים אחרי שמירה.`}
        actions={
          <>
            <Button variant="secondary" onClick={() => router.push(journeyListPath)}>
              <ArrowRight className="size-4" aria-hidden />
              חזרה למסע
            </Button>
            {!isNew ? (
              <Button variant="secondary" onClick={() => router.push(`${pathname.startsWith('/ops') ? '/ops' : ''}/steps/${step!.id}/preview`)}>
                תצוגה מקדימה
              </Button>
            ) : null}
          </>
        }
      />

      {/* ═══ AI AUTO-FILL ═══ */}
      <section className="ops-hero rounded-3xl p-4 shadow-lift sm:p-5">
        <button type="button" onClick={() => setAiPanelOpen((v) => !v)} aria-expanded={aiPanelOpen} className="flex min-h-11 w-full items-center justify-between gap-3 text-start">
          <span className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-on-dark/10 text-glow ring-1 ring-on-dark/20">
              <Wand2 className="size-5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-extrabold text-on-dark">מילוי הצעד עם AI</span>
              <span className="block text-sm text-on-dark-soft">כותבים על מה הצעד, והסוכן מכין טיוטה לכל החלקים.</span>
            </span>
          </span>
          <ChevronDown className={cn('size-5 shrink-0 text-on-dark-soft transition-transform', aiPanelOpen && 'rotate-180')} aria-hidden />
        </button>
        {aiPanelOpen ? (
          <div className="mt-4 rounded-2xl bg-surface p-4 text-ink">
            <JourneyAgentPanel stepId={step?.id ?? null} onApply={applyAgentDraft} />
          </div>
        ) : null}
        {aiMessage ? <p role="status" className="mt-3 text-sm font-semibold text-on-dark">{aiMessage}</p> : null}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
        {/* ═══ SECTION NAVIGATION ═══ */}
        <nav aria-label="חלקי הצעד" className="-mx-1 flex snap-x scrollbar-none gap-1.5 overflow-x-auto px-1 pb-1 [&::-webkit-scrollbar]:hidden lg:sticky lg:top-20 lg:mx-0 lg:flex-col lg:overflow-visible lg:rounded-3xl lg:bg-surface lg:p-2 lg:shadow-float lg:ring-1 lg:ring-hairline/70">
          {([
            ['basic', 'פרטים בסיסיים', null],
            ['video', 'וידאו', immersiveAttentionStops.length],
            ['quiz', 'שאלות הבנה', quizQuestions.length],
            ['game', 'משחק', gameItems.length],
            ['commitment', 'התחייבות', null],
            ['research', 'מחקרים', researches.length],
            ['tasks', 'משימות', tasks.length],
            ['habits', 'הרגלים', habits.length],
            ['pdf', 'קובץ PDF', null],
          ] as Array<[EditorSectionId, string, number | null]>).map(([id, label, count]) => (
            <SectionTab key={id} label={label} count={count} active={activeSection === id} onClick={() => setActiveSection(id)} />
          ))}
        </nav>

        <div className="min-w-0 space-y-5">
        {/* ═══ BASIC INFO ═══ */}
        <Section title="פרטים בסיסיים" icon={BookOpen} isVisible={activeSection === 'basic'}>
          <Field label="כותרת הצעד">
            <input value={title} onChange={e => setTitle(e.target.value)}
              className="input-field" placeholder='למשל: 2 כוסות מים לפני כל ארוחה 💧' />
          </Field>
          <Field label="תיאור קצר">
            <textarea value={description} onChange={e => setDescription(e.target.value)}
              className="input-field min-h-[60px]" placeholder="תיאור קצר שיופיע ברשימת הצעדים" />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="מספר צעד">
              <input type="number" value={stepNumber} onChange={e => setStepNumber(Number(e.target.value))}
                className="input-field" min={1} />
            </Field>
            <Field label="דקות">
              <input type="number" value={durationMinutes} onChange={e => setDurationMinutes(Number(e.target.value))}
                className="input-field" min={1} />
            </Field>
            <Field label="סטטוס">
              <button onClick={() => setIsPublished(!isPublished)}
                className={`w-full py-2.5 rounded-xl font-bold text-sm transition-all ${isPublished ? 'bg-primary-100 text-primary-800' : 'bg-surface text-ink-faint'}`}>
                {isPublished ? '✓ פורסם' : 'טיוטה'}
              </button>
            </Field>
          </div>
          <Field label="תחנה במסע (אופציונלי)">
            <select
              value={stationId}
              onChange={(e) => setStationId(e.target.value)}
              className="input-field"
            >
              <option value="">ללא תחנה</option>
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} (סדר {s.sort_order})
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-ink-faint leading-relaxed">
              תחנה מקבצת צעדים לוגית (ללא הגבלת כמות). ניתן לנהל תחנות במסך &quot;מסע ותחנות&quot;.
            </p>
          </Field>
          <Field label="מוזיקת רקע (אופציונלי)">
            <select
              value={audioPlaylistId}
              onChange={(e) => setAudioPlaylistId(e.target.value)}
              className="input-field"
            >
              <option value="">ללא מוזיקה</option>
              {audioPlaylists.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.is_published}>
                  {p.title} ({p.track_count} רצועות){p.is_published ? '' : ', טיוטה'}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-ink-faint leading-relaxed">
              הפלייליסט ינוגן ברקע לאורך כל הצעד (מהשלב הראשון ועד הסיכום), יונמך בזמן וידאו, ויוצג לו
              קרדיט. ניתן לנהל פלייליסטים במסך &quot;מוזיקת רקע&quot;. רק פלייליסט מפורסם זמין לבחירה.
            </p>
          </Field>
          <Field label="טקסט סיכום">
            <textarea value={summaryText} onChange={e => setSummaryText(e.target.value)}
              className="input-field min-h-[100px]" placeholder="סיכום מפורט של תוכן השיעור..." />
          </Field>
        </Section>

        {/* ═══ VIDEO ═══ */}
        <Section title="וידאו" icon={Video} isVisible={activeSection === 'video'}>
          <button
            type="button"
            onClick={() =>
              openMediaManager({
                kind: 'video',
                mode: 'pick',
                title: 'בחירת וידאו',
                uploadFolder: stepUploadFolder,
                onSelect: (asset: MediaAsset) => {
                  setVideoProvider('bunny');
                  setVideoExternalId(asset.external_id ?? '');
                  setVideoExternalUrl(asset.external_url ?? asset.url ?? '');
                },
              })
            }
            className="mb-3 rounded-xl border border-secondary-300/60 bg-secondary-500/10 px-4 py-2 text-sm font-bold text-ink-soft"
          >
            העלאת וידאו
          </button>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="ספק וידאו">
              <select value={videoProvider} onChange={e => setVideoProvider(e.target.value)}
                className="input-field">
                <option value="heygen">HeyGen</option>
                <option value="youtube">YouTube</option>
                <option value="vimeo">Vimeo</option>
                <option value="bunny">Bunny</option>
                <option value="custom">Custom URL</option>
              </select>
            </Field>
            {videoProvider === 'custom' ? (
              <Field label="כתובת URL">
                <input value={videoExternalUrl} onChange={e => setVideoExternalUrl(e.target.value)}
                  className="input-field" placeholder="https://..." dir="ltr" />
              </Field>
            ) : (
              <Field label="מזהה הסרטון">
                <input value={videoExternalId} onChange={e => setVideoExternalId(e.target.value)}
                  className="input-field" placeholder={videoProvider === 'bunny' ? 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' : 'video ID'} dir="ltr" />
              </Field>
            )}
          </div>
          {videoProvider === 'bunny' && (
            <Field label="כתובת הסרטון">
              <input value={videoExternalUrl} onChange={e => setVideoExternalUrl(e.target.value)}
                className="input-field" placeholder="https://video.nurawell.ai/{מזהה-וידאו}/playlist.m3u8" dir="ltr" />
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
                לא חובה. אם מילאתם את המזהה למעלה, הכתובת נבנית לבד.
              </p>
            </Field>
          )}
          <Field label="כותרת הסרטון">
            <input value={videoTitle} onChange={e => setVideoTitle(e.target.value)}
              className="input-field" placeholder="כותרת שתופיע מעל הסרטון" />
          </Field>

          <div className="rounded-2xl p-4 space-y-3 bg-surface-sunken">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-secondary-600" />
              <h3 className="text-sm font-black text-ink-soft">
                נקודות קשב במסך מלא ({immersiveAttentionStops.length})
              </h3>
            </div>
            <p className="text-xs text-ink-soft leading-relaxed">
              יופיע רק בנגן מסך מלא: הסרטון יעצור בזמן שתבחרו, תוצג שאלה קצרה, ואז משוב והמשך אוטומטי או ידני.
            </p>
            {immersiveAttentionStops.map((stop, si) => (
              <div key={stop.id || si} className="p-3 rounded-xl bg-background-card border border-secondary-100 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink-soft">נקודה {si + 1}</span>
                  <button
                    onClick={() => setImmersiveAttentionStops(prev => prev.filter((_, i) => i !== si))}
                    className="text-coral-400 hover:text-coral-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Field label="זמן עצירה (MM:SS)">
                    <input
                      value={formatSecondsAsClock(stop.time_seconds)}
                      onChange={e => {
                        const arr = [...immersiveAttentionStops];
                        arr[si] = { ...arr[si], time_seconds: parseClockToSeconds(e.target.value) };
                        setImmersiveAttentionStops(arr);
                      }}
                      className="input-field"
                      dir="ltr"
                      placeholder="01:45"
                    />
                  </Field>
                  <Field label="המשך אוטומטי אחרי (שניות)">
                    <input
                      type="number"
                      min={3}
                      value={stop.auto_resume_seconds}
                      onChange={e => {
                        const arr = [...immersiveAttentionStops];
                        arr[si] = { ...arr[si], auto_resume_seconds: Number(e.target.value) || 10 };
                        setImmersiveAttentionStops(arr);
                      }}
                      className="input-field"
                    />
                  </Field>
                </div>
                <Field label="שאלה (בסגנון צ'אט)">
                  <input
                    value={stop.question}
                    onChange={e => {
                      const arr = [...immersiveAttentionStops];
                      arr[si] = { ...arr[si], question: e.target.value };
                      setImmersiveAttentionStops(arr);
                    }}
                    className="input-field"
                  />
                </Field>
                <Field label="אפשרויות תשובה (ריק = כן / לא)">
                  <div className="space-y-1.5">
                    {(stop.options ?? []).map((opt, oi) => (
                      <div key={oi} className="flex items-center gap-2">
                        <button
                          type="button"
                          title="סמן כתשובה הנכונה"
                          onClick={() => {
                            const arr = [...immersiveAttentionStops];
                            arr[si] = { ...arr[si], correct_option_index: oi };
                            setImmersiveAttentionStops(arr);
                          }}
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                            stop.correct_option_index === oi
                              ? 'border-primary-500 bg-primary-700 text-on-dark'
                              : 'border-ink-300 text-ink-faint'
                          }`}
                        >
                          {stop.correct_option_index === oi ? '✓' : oi + 1}
                        </button>
                        <input
                          value={opt}
                          onChange={e => {
                            const arr = [...immersiveAttentionStops];
                            const options = [...(arr[si].options ?? [])];
                            options[oi] = e.target.value;
                            arr[si] = { ...arr[si], options };
                            setImmersiveAttentionStops(arr);
                          }}
                          className="input-field flex-1"
                          placeholder={`אפשרות ${oi + 1}`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const arr = [...immersiveAttentionStops];
                            const options = (arr[si].options ?? []).filter((_, i) => i !== oi);
                            const prevCorrect = arr[si].correct_option_index ?? null;
                            const correct_option_index =
                              prevCorrect == null
                                ? null
                                : oi === prevCorrect
                                  ? null
                                  : oi < prevCorrect
                                    ? prevCorrect - 1
                                    : prevCorrect;
                            arr[si] = {
                              ...arr[si],
                              options: options.length ? options : undefined,
                              correct_option_index,
                            };
                            setImmersiveAttentionStops(arr);
                          }}
                          className="text-coral-400 hover:text-coral-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    {(stop.options ?? []).length < 4 && (
                      <button
                        type="button"
                        onClick={() => {
                          const arr = [...immersiveAttentionStops];
                          const options = [...(arr[si].options ?? []), ''];
                          arr[si] = { ...arr[si], options };
                          setImmersiveAttentionStops(arr);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-ink-soft hover:text-ink-soft"
                      >
                        <Plus className="h-3.5 w-3.5" /> הוספת אפשרות
                      </button>
                    )}
                  </div>
                </Field>
                <Field label="משוב כללי אחרי בחירה">
                  <textarea
                    value={stop.feedback}
                    onChange={e => {
                      const arr = [...immersiveAttentionStops];
                      arr[si] = { ...arr[si], feedback: e.target.value };
                      setImmersiveAttentionStops(arr);
                    }}
                    className="input-field min-h-[70px]"
                  />
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Field label="משוב לתשובה נכונה (אופציונלי)">
                    <textarea
                      value={stop.feedback_correct ?? ''}
                      onChange={e => {
                        const arr = [...immersiveAttentionStops];
                        arr[si] = { ...arr[si], feedback_correct: e.target.value || null };
                        setImmersiveAttentionStops(arr);
                      }}
                      className="input-field min-h-[60px]"
                    />
                  </Field>
                  <Field label="משוב לתשובה שגויה (אופציונלי)">
                    <textarea
                      value={stop.feedback_incorrect ?? ''}
                      onChange={e => {
                        const arr = [...immersiveAttentionStops];
                        arr[si] = { ...arr[si], feedback_incorrect: e.target.value || null };
                        setImmersiveAttentionStops(arr);
                      }}
                      className="input-field min-h-[60px]"
                    />
                  </Field>
                </div>
              </div>
            ))}
            <AddButton
              label="הוספת נקודת קשב"
              onClick={() => setImmersiveAttentionStops(prev => [...prev, { ...emptyAttentionStop, id: genId() }])}
            />
          </div>
        </Section>

        {/* ═══ QUIZ ═══ */}
        <Section title="שאלות הבנה" icon={HelpCircle} isVisible={activeSection === 'quiz'}>
          <p className="text-[13px] text-ink-soft leading-relaxed rounded-xl px-3 py-2 bg-surface-sunken">
            בשמירה נוצרת הקראה לכל שאלה. אם הטקסט לא השתנה, ההקראה הקיימת נשארת.
          </p>
          {ttsSaveMessage && activeSection === 'quiz' && (
            <p className="rounded-xl px-3 py-2 text-[13px] font-semibold text-ink-soft bg-surface-sunken">
              {ttsSaveMessage}
            </p>
          )}
          {quizQuestions.map((q, qi) => (
            <div key={q.id || qi} className="overflow-hidden rounded-2xl bg-surface-sunken/60 ring-1 ring-hairline/70">
              <div className="flex items-center gap-1 pe-2">
              <button
                type="button"
                aria-expanded={expandedQuiz === qi}
                onClick={() => setExpandedQuiz(expandedQuiz === qi ? null : qi)}
                className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-start"
              >
                <span className="text-sm font-bold text-ink min-w-0 flex-1 truncate">
                  שאלה {qi + 1}
                  {q.question.trim() ? `: ${q.question.trim().slice(0, 72)}${q.question.trim().length > 72 ? '…' : ''}` : ''}
                </span>
                <ChevronDown className={`size-4 shrink-0 text-ink-faint transition-transform ${expandedQuiz === qi ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuizQuestions(prev => prev.filter((_, i) => i !== qi));
                  setExpandedQuiz(null);
                }}
                className="grid size-11 shrink-0 place-items-center rounded-xl text-coral-700 hover:bg-coral-500/10"
                aria-label="מחיקת שאלה"
              >
                <Trash2 className="size-4" />
              </button>
              </div>
              {expandedQuiz === qi && (
                <div className="p-4 pt-0 space-y-3 border-t border-hairline/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <TtsStatusBadge text={q.question} tts={q.tts} />
                    {q.tts?.status === 'ready' && q.tts.url ? (
                      <audio controls preload="none" src={q.tts.url} className="h-8 max-w-[220px]" />
                    ) : null}
                  </div>
                  <input value={q.question} onChange={e => {
                    const arr = [...quizQuestions]; arr[qi] = { ...arr[qi], question: e.target.value }; setQuizQuestions(arr);
                  }} className="input-field" placeholder="טקסט השאלה" />
                  {q.options.map((opt, oi) => (
                    <div key={oi} className="flex items-center gap-2">
                      <button type="button" onClick={() => {
                        const arr = [...quizQuestions]; arr[qi] = { ...arr[qi], correct_index: oi }; setQuizQuestions(arr);
                      }} className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold flex-shrink-0 ${q.correct_index === oi ? 'bg-primary-700 text-on-dark' : 'bg-hairline text-ink-faint'}`}>
                        {String.fromCharCode(1488 + oi)}
                      </button>
                      <input value={opt} onChange={e => {
                        const arr = [...quizQuestions]; const opts = [...arr[qi].options]; opts[oi] = e.target.value; arr[qi] = { ...arr[qi], options: opts }; setQuizQuestions(arr);
                      }} className="input-field flex-1" placeholder={`תשובה ${oi + 1}`} />
                    </div>
                  ))}
                  <input value={q.explanation} onChange={e => {
                    const arr = [...quizQuestions]; arr[qi] = { ...arr[qi], explanation: e.target.value }; setQuizQuestions(arr);
                  }} className="input-field" placeholder="הסבר לתשובה הנכונה" />
                </div>
              )}
            </div>
          ))}
          <AddButton label="הוספת שאלה" onClick={() => {
            const next = quizQuestions.length;
            setQuizQuestions(prev => [...prev, { ...emptyQuiz, id: genId() }]);
            setExpandedQuiz(next);
          }} />
        </Section>

        {/* ═══ GAME ═══ */}
        <Section title="משחק נכון/לא נכון" icon={Gamepad2} isVisible={activeSection === 'game'}>
          <p className="text-[13px] text-ink-soft leading-relaxed rounded-xl px-3 py-2 bg-surface-sunken">
            רק הטענה מוקראת, בלי התשובה ובלי ההסבר.
          </p>
          {gameItems.map((g, gi) => (
            <div key={g.id || gi} className="overflow-hidden rounded-2xl bg-surface-sunken/60 ring-1 ring-hairline/70">
              <div className="flex items-center gap-1 pe-2">
              <button
                type="button"
                aria-expanded={expandedGame === gi}
                onClick={() => setExpandedGame(expandedGame === gi ? null : gi)}
                className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-start"
              >
                <span className="text-sm font-bold text-ink min-w-0 flex-1 truncate">
                  טענה {gi + 1}
                  {g.statement.trim() ? `: ${g.statement.trim().slice(0, 72)}${g.statement.trim().length > 72 ? '…' : ''}` : ''}
                </span>
                <ChevronDown className={`size-4 shrink-0 text-ink-faint transition-transform ${expandedGame === gi ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setGameItems(prev => prev.filter((_, i) => i !== gi));
                  setExpandedGame(null);
                }}
                className="grid size-11 shrink-0 place-items-center rounded-xl text-coral-700 hover:bg-coral-500/10"
                aria-label="מחיקת טענה"
              >
                <Trash2 className="size-4" />
              </button>
              </div>
              {expandedGame === gi && (
                <div className="p-4 pt-0 space-y-3 border-t border-hairline/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <TtsStatusBadge text={g.statement} tts={g.tts} />
                    {g.tts?.status === 'ready' && g.tts.url ? (
                      <audio controls preload="none" src={g.tts.url} className="h-8 max-w-[220px]" />
                    ) : null}
                  </div>
                  <input value={g.statement} onChange={e => {
                    const arr = [...gameItems]; arr[gi] = { ...arr[gi], statement: e.target.value }; setGameItems(arr);
                  }} className="input-field" placeholder="טקסט הטענה" />
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => { const arr = [...gameItems]; arr[gi] = { ...arr[gi], is_true: true }; setGameItems(arr); }}
                      className={`px-4 py-2 rounded-lg font-bold text-sm ${g.is_true ? 'bg-primary-100 text-primary-800' : 'bg-surface text-ink-faint'}`}>
                      ✓ נכון
                    </button>
                    <button type="button" onClick={() => { const arr = [...gameItems]; arr[gi] = { ...arr[gi], is_true: false }; setGameItems(arr); }}
                      className={`px-4 py-2 rounded-lg font-bold text-sm ${!g.is_true ? 'bg-coral-100 text-coral-800' : 'bg-surface text-ink-faint'}`}>
                      ✗ לא נכון
                    </button>
                  </div>
                  <input value={g.explanation} onChange={e => {
                    const arr = [...gameItems]; arr[gi] = { ...arr[gi], explanation: e.target.value }; setGameItems(arr);
                  }} className="input-field" placeholder="הסבר" />
                </div>
              )}
            </div>
          ))}
          <AddButton label="הוספת טענה" onClick={() => {
            const next = gameItems.length;
            setGameItems(prev => [...prev, { ...emptyGame, id: genId() }]);
            setExpandedGame(next);
          }} />
        </Section>

        {/* ═══ COMMITMENT ═══ */}
        <Section title="התחייבות" icon={Heart} isVisible={activeSection === 'commitment'}>
          {commitment ? (
            <div className="p-4 rounded-xl bg-surface-sunken border border-hairline/60 space-y-3">
              <Field label="טקסט ההתחייבות">
                <input value={commitment.text} onChange={e => setCommitment({ ...commitment, text: e.target.value })}
                  className="input-field" placeholder="למשל: לשתות 2 כוסות מים לפני כל ארוחה" />
                <p className="mt-1.5 text-xs text-ink-faint leading-relaxed">
                  הפתיח &quot;אני מתחייב&quot; או &quot;אני מתחייבת&quot; נוסף לבד, לפי המשתמש. כותבים רק את ההמשך.
                </p>
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <Field label="אימוג'י">
                  <input value={commitment.emoji} onChange={e => setCommitment({ ...commitment, emoji: e.target.value })}
                    className="input-field text-center text-2xl" />
                </Field>
                <div className="sm:col-span-3">
                  <Field label="תיאור">
                    <input value={commitment.description} onChange={e => setCommitment({ ...commitment, description: e.target.value })}
                      className="input-field" />
                  </Field>
                </div>
              </div>
              <button onClick={() => setCommitment(null)} className="text-sm text-coral-800 hover:text-coral-700">
                הסרת התחייבות
              </button>
            </div>
          ) : (
            <AddButton label="הוספת התחייבות" onClick={() => setCommitment({ text: '', emoji: '💪', description: '' })} />
          )}
        </Section>

        {/* ═══ RESEARCHES ═══ */}
        <Section title="מחקרים" icon={FileText} isVisible={activeSection === 'research'}>
          <div className="rounded-xl p-3 text-[13px] leading-relaxed bg-surface-sunken">
            מדביקים קישור או את תקציר המחקר, וה-AI מסכם. אחרי שמירת הצעד אלמוג מכיר את המחקר ויכול להשתמש בו בשיחות.
          </div>
          {researchMessage && (
            <p className="rounded-xl px-3 py-2 text-[13px] font-semibold bg-surface-sunken">
              {researchMessage}
            </p>
          )}
          {researches.length > 0 && (
            <button
              type="button"
              onClick={() => void syncResearchesToAlmog()}
              disabled={researchSyncing !== null || isNew}
              className={opsGlassBtnPrimaryClass}
            >
              {researchSyncing === 'all' ? 'מעדכן…' : 'ללמד את אלמוג את כל המחקרים'}
            </button>
          )}
          {researches.map((r, ri) => (
            <div key={r.id || ri} className="overflow-hidden rounded-2xl bg-surface-sunken/60 ring-1 ring-hairline/70">
              <button
                type="button"
                onClick={() => setExpandedResearch(expandedResearch === ri ? null : ri)}
                className="w-full p-3 flex items-center justify-between text-start"
              >
                <span className="text-sm font-bold text-ink-soft">מחקר {ri + 1}</span>
                <ChevronDown className={`w-4 h-4 text-ink-soft transition-transform ${expandedResearch === ri ? 'rotate-180' : ''}`} />
              </button>
              {expandedResearch === ri && (
                <div className="p-3 space-y-3">
                  <input value={r.title} onChange={e => { const arr = [...researches]; arr[ri] = { ...arr[ri], title: e.target.value }; setResearches(arr); }}
                    className="input-field" placeholder="שם המחקר (אנגלית)" dir="ltr" />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input value={r.authors} onChange={e => { const arr = [...researches]; arr[ri] = { ...arr[ri], authors: e.target.value }; setResearches(arr); }}
                      className="input-field" placeholder="חוקרים" dir="ltr" />
                    <input value={r.year} onChange={e => { const arr = [...researches]; arr[ri] = { ...arr[ri], year: e.target.value }; setResearches(arr); }}
                      className="input-field" placeholder="שנה" dir="ltr" />
                    <input value={r.journal} onChange={e => { const arr = [...researches]; arr[ri] = { ...arr[ri], journal: e.target.value }; setResearches(arr); }}
                      className="input-field" placeholder="כתב עת" dir="ltr" />
                  </div>
                  <textarea value={r.finding} onChange={e => { const arr = [...researches]; arr[ri] = { ...arr[ri], finding: e.target.value }; setResearches(arr); }}
                    className="input-field min-h-[60px]" placeholder="ממצא עיקרי (בעברית)" />
                  <input value={r.url || ''} onChange={e => { const arr = [...researches]; arr[ri] = { ...arr[ri], url: e.target.value || null }; setResearches(arr); }}
                    className="input-field" placeholder="קישור (אופציונלי)" dir="ltr" />
                  <textarea
                    value={r.source_text || ''}
                    onChange={e => patchResearch(ri, { source_text: e.target.value })}
                    className="input-field min-h-[90px]"
                    placeholder="טקסט לסריקה (Abstract / קטעים חשובים / טקסט מלא קצר). אם הקישור חסום או PDF, הדביקו כאן."
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void scanResearch(ri)}
                      disabled={researchScanning === ri}
                      className={opsGlassBtnClass}
                    >
                      <Sparkles className="w-4 h-4" />
                      {researchScanning === ri ? 'סורק…' : 'סיכום עם AI'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void syncResearchesToAlmog(ri)}
                      disabled={researchSyncing === ri || isNew || !(r.ai_summary || r.key_findings?.length)}
                      className={opsGlassBtnClass}
                    >
                      <Brain className="w-4 h-4" />
                      {researchSyncing === ri ? 'מעדכן…' : 'ללמד את אלמוג'}
                    </button>
                    {r.rag_doc_id && (
                      <span className="rounded-lg bg-primary-50 px-2 py-1 text-xs font-bold text-primary-800 border border-primary-200">
                        אלמוג מכיר
                      </span>
                    )}
                    {r.scan_status === 'ready' && !r.rag_doc_id && (
                      <span className="rounded-lg bg-accent-50 px-2 py-1 text-xs font-bold text-ink-soft border border-accent-200">
                        סוכם, אלמוג עוד לא מכיר
                      </span>
                    )}
                  </div>

                  {(r.ai_summary || r.key_findings?.length || r.practical_takeaway || r.limitations) && (
                    <div className="rounded-xl p-3 space-y-2 text-sm bg-surface-sunken">
                      <p className="text-xs font-black text-ink-soft">מה אלמוג יקבל מהמחקר</p>
                      {r.ai_summary && <p className="leading-relaxed text-ink-soft">{r.ai_summary}</p>}
                      {r.key_findings?.length ? (
                        <ul className="list-disc ps-5 text-ink-soft space-y-1">
                          {r.key_findings.map((finding, idx) => <li key={`${r.id}-finding-${idx}`}>{finding}</li>)}
                        </ul>
                      ) : null}
                      {r.practical_takeaway && <p className="text-ink-soft"><strong>משמעות לשיעור:</strong> {r.practical_takeaway}</p>}
                      {r.limitations && <p className="text-ink-soft"><strong>סייגים:</strong> {r.limitations}</p>}
                      <p className="text-xs text-ink-faint">רמת ראיות: {r.evidence_level ?? 'unknown'}</p>
                    </div>
                  )}

                  {r.scan_error && (
                    <p className="rounded-lg bg-coral-100 px-2 py-1 text-xs font-semibold text-coral-800 border border-coral-200">
                      {r.scan_error}
                    </p>
                  )}

                  <button type="button" onClick={() => setResearches(prev => prev.filter((_, i) => i !== ri))}
                    className="text-coral-800 hover:text-coral-700 text-sm font-semibold">מחיקת מחקר</button>
                </div>
              )}
            </div>
          ))}
          <AddButton label="הוספת מחקר" onClick={() => setResearches(prev => [...prev, { ...emptyResearch, id: genId() }])} />
        </Section>

        {/* ═══ TASKS ═══ */}
        <Section title="משימות" icon={ListChecks} isVisible={activeSection === 'tasks'}>
          <div className="rounded-xl p-3 text-[13px] leading-relaxed bg-surface-sunken">
            כל משימה צריכה להיות פעולה ברורה. בנוסף ל-&quot;מקובל/לא מקובל&quot; בסיכום, אפשר לבחור תזמון:
            <br />
            <strong>חד-פעמי</strong> = אישור פעם אחת · <strong>יומי</strong> = checkbox חדש כל יום · <strong>כמה פעמים ביום</strong> = סלוטים (בוקר/צהריים/ערב) ·
            {' '}<strong>שבועי</strong> = פעם בשבוע · <strong>לפני/אחרי ארוחה</strong> = מתואם לארוחות בפרופיל המשתמש (לרבות &quot;כל הארוחות&quot; הדינמי).
            <br />
            דוגמה: &quot;לשתות 2 כוסות מים לפני כל ארוחה&quot; → לפני כל ארוחה · 3 פעמים · לפני האוכל.
          </div>
          {tasks.map((t, ti) => {
            const schedule = t.schedule ?? 'one_time';
            const tpdRaw = typeof t.times_per_day === 'number' ? t.times_per_day : null;
            const tpdEffective =
              schedule === 'multi_daily' || schedule === 'per_meal'
                ? tpdRaw && tpdRaw >= 1 && tpdRaw <= 6
                  ? tpdRaw
                  : 3
                : 1;
            const wd =
              typeof t.weekly_day === 'number' && t.weekly_day >= 0 && t.weekly_day <= 6
                ? t.weekly_day
                : 0;
            const mealTiming: 'before' | 'during' | 'after' =
              t.meal_timing === 'after' ? 'after' : t.meal_timing === 'during' ? 'during' : 'before';
            const mealTarget: 'fixed' | 'all' = t.meal_target === 'all' ? 'all' : 'fixed';
            return (
            <div key={t.id || ti} className="overflow-hidden rounded-2xl bg-surface-sunken/60 ring-1 ring-hairline/70">
              <button
                type="button"
                onClick={() => setExpandedTask(expandedTask === ti ? null : ti)}
                className="w-full p-3 flex items-center justify-between text-start"
              >
                <span className="text-sm font-bold text-ink-soft">משימה {ti + 1}: {t.title || 'ללא כותרת'}</span>
                <ChevronDown className={`w-4 h-4 text-ink-soft transition-transform ${expandedTask === ti ? 'rotate-180' : ''}`} />
              </button>
              {expandedTask === ti && (
                <div className="p-3 space-y-2">
                  <Field label="אימוג'י">
                    <input value={t.emoji} onChange={e => { const arr = [...tasks]; arr[ti] = { ...arr[ti], emoji: e.target.value }; setTasks(arr); }}
                      className="w-16 input-field text-center text-xl" placeholder="✅" />
                  </Field>
                  <Field label="כותרת המשימה (חובה)">
                    <input value={t.title} onChange={e => { const arr = [...tasks]; arr[ti] = { ...arr[ti], title: e.target.value }; setTasks(arr); }}
                      className="input-field" placeholder="מה המשתמש אמור לבצע בפועל?" />
                  </Field>
                  <Field label="פירוט קצר (אופציונלי)">
                    <input value={t.description || ''} onChange={e => { const arr = [...tasks]; arr[ti] = { ...arr[ti], description: e.target.value || null }; setTasks(arr); }}
                      className="input-field" placeholder="לדוגמה: היום עד 20:00, 10 דקות הליכה" />
                  </Field>

                  <Field label="תזמון">
                    <select
                      value={schedule}
                      onChange={(e) => {
                        const next = e.target.value as JourneyTask['schedule'];
                        const arr = [...tasks];
                        const nextTpd =
                          next === 'multi_daily' || next === 'per_meal'
                            ? tpdRaw && tpdRaw >= 1 && tpdRaw <= 6
                              ? tpdRaw
                              : 3
                            : 1;
                        arr[ti] = { ...arr[ti], schedule: next, times_per_day: nextTpd };
                        setTasks(arr);
                      }}
                      className="input-field"
                    >
                      <option value="one_time">חד-פעמי (אישור פעם אחת)</option>
                      <option value="daily">יומי (איפוס בכל בוקר)</option>
                      <option value="multi_daily">כמה פעמים ביום</option>
                      <option value="weekly">שבועי (יום קבוע)</option>
                      <option value="monthly">חודשי (יום בחודש)</option>
                      <option value="quarterly">רבעוני</option>
                      <option value="semi_annual">חצי שנתי</option>
                      <option value="custom">מותאם (כל X ימים)</option>
                      <option value="per_meal">לפני/בזמן/אחרי ארוחה</option>
                    </select>
                  </Field>

                  {schedule === 'per_meal' ? (
                    <>
                      <Field label="מתי ביחס לארוחה">
                        <select
                          value={mealTiming}
                          onChange={(e) => {
                            const arr = [...tasks];
                            arr[ti] = {
                              ...arr[ti],
                              meal_timing: e.target.value as 'before' | 'during' | 'after',
                            };
                            setTasks(arr);
                          }}
                          className="input-field"
                        >
                          <option value="before">לפני הארוחה</option>
                          <option value="during">בזמן הארוחה</option>
                          <option value="after">אחרי הארוחה</option>
                        </select>
                      </Field>
                      <Field label="דקות לפני/אחרי/בזמן הארוחה (אופציונלי)">
                        <input
                          type="number"
                          min={-180}
                          max={180}
                          value={
                            typeof t.meal_offset_minutes === 'number'
                              ? t.meal_offset_minutes
                              : mealTiming === 'before'
                                ? -20
                                : mealTiming === 'during'
                                  ? 0
                                  : 30
                          }
                          onChange={(e) => {
                            const arr = [...tasks];
                            arr[ti] = {
                              ...arr[ti],
                              meal_offset_minutes: Number(e.target.value),
                            };
                            setTasks(arr);
                          }}
                          className="input-field"
                        />
                        <p className="text-xs text-ink-faint mt-1">
                          שלילי = לפני, 0 = בזמן, חיובי = אחרי. מסתנכרן עם שעות הארוחות מהפרופיל של המשתמש.
                        </p>
                      </Field>
                      <Field label="לכמה ארוחות זה רלוונטי">
                        <select
                          value={mealTarget === 'all' ? 'all' : String(tpdEffective)}
                          onChange={(e) => {
                            const val = e.target.value;
                            const arr = [...tasks];
                            if (val === 'all') {
                              arr[ti] = {
                                ...arr[ti],
                                meal_target: 'all',
                                /** נשמור times_per_day כברירת מחדל בכל זאת — fallback אם פרופיל ריק */
                                times_per_day: arr[ti].times_per_day ?? 3,
                              };
                            } else {
                              arr[ti] = {
                                ...arr[ti],
                                meal_target: 'fixed',
                                times_per_day: Number(val),
                              };
                            }
                            setTasks(arr);
                          }}
                          className="input-field"
                        >
                          <option value="all">כל הארוחות של המשתמש (דינמי)</option>
                          <option value="1">ארוחה אחת</option>
                          <option value="2">2 ארוחות</option>
                          <option value="3">3 ארוחות עיקריות</option>
                        </select>
                      </Field>
                    </>
                  ) : null}

                  {schedule === 'multi_daily' ? (
                    <Field label="כמה פעמים ביום (1-6)">
                      <select
                        value={tpdEffective}
                        onChange={(e) => {
                          const arr = [...tasks];
                          arr[ti] = { ...arr[ti], times_per_day: Number(e.target.value) };
                          setTasks(arr);
                        }}
                        className="input-field"
                      >
                        {[2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n} פעמים
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : null}

                  {schedule === 'weekly' ? (
                    <Field label="יום בשבוע (לסימון השבועי)">
                      <select
                        value={wd}
                        onChange={(e) => {
                          const arr = [...tasks];
                          arr[ti] = { ...arr[ti], weekly_day: Number(e.target.value) };
                          setTasks(arr);
                        }}
                        className="input-field"
                      >
                        <option value={0}>ראשון</option>
                        <option value={1}>שני</option>
                        <option value={2}>שלישי</option>
                        <option value={3}>רביעי</option>
                        <option value={4}>חמישי</option>
                        <option value={5}>שישי</option>
                        <option value={6}>שבת</option>
                      </select>
                    </Field>
                  ) : null}

                  {schedule === 'monthly' || schedule === 'quarterly' || schedule === 'semi_annual' ? (
                    <Field
                      label={
                        schedule === 'monthly'
                          ? 'יום בחודש (1–31)'
                          : schedule === 'quarterly'
                            ? 'יום בחודש (ינואר/אפריל/יולי/אוקטובר)'
                            : 'יום בחודש (ינואר/יולי)'
                      }
                    >
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={
                          typeof t.monthly_day === 'number' && t.monthly_day >= 1
                            ? t.monthly_day
                            : 1
                        }
                        onChange={(e) => {
                          const arr = [...tasks];
                          arr[ti] = {
                            ...arr[ti],
                            monthly_day: Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                          };
                          setTasks(arr);
                        }}
                        className="input-field"
                      />
                    </Field>
                  ) : null}

                  {schedule === 'custom' ? (
                    <Field label="כל כמה ימים (2–365)">
                      <input
                        type="number"
                        min={2}
                        max={365}
                        value={
                          typeof t.interval_days === 'number' && t.interval_days >= 2
                            ? t.interval_days
                            : 7
                        }
                        onChange={(e) => {
                          const arr = [...tasks];
                          arr[ti] = {
                            ...arr[ti],
                            interval_days: Math.min(365, Math.max(2, Number(e.target.value) || 7)),
                          };
                          setTasks(arr);
                        }}
                        className="input-field"
                      />
                    </Field>
                  ) : null}

                  {/* ── שכבות קושי ── */}
                  <div className="rounded-lg p-3 space-y-2 bg-surface-sunken">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-ink-soft">סולם רמות קושי</span>
                      <button
                        type="button"
                        onClick={() => {
                          const arr = [...tasks];
                          if (arr[ti]?.leveling) {
                            arr[ti] = { ...arr[ti]!, leveling: null };
                          } else {
                            arr[ti] = { ...arr[ti]!, leveling: createDefaultLeveling() };
                          }
                          setTasks(arr);
                        }}
                        className="text-xs font-semibold text-ink-soft hover:text-ink-soft"
                      >
                        {t.leveling ? 'הסרת סולם' : 'הוספת סולם'}
                      </button>
                    </div>
                    {t.leveling ? (
                      <div className="space-y-2">
                        <Field label="ימים להצעת העלאת רמה">
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={t.leveling.level_up_after_success_days}
                            onChange={(e) => {
                              setTasks(
                                updateTaskLeveling(tasks, ti, (lv) => ({
                                  ...lv,
                                  level_up_after_success_days: Math.min(
                                    90,
                                    Math.max(1, Number(e.target.value) || 7)
                                  ),
                                }))
                              );
                            }}
                            className="input-field w-24"
                          />
                        </Field>
                        {(t.leveling.levels ?? []).map((lvl, li) => (
                          <div
                            key={lvl.id || li}
                            className="space-y-1 rounded-xl bg-surface p-2 ring-1 ring-hairline/70"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={lvl.label}
                                onChange={(e) => {
                                  setTasks(
                                    updateTaskLeveling(tasks, ti, (lv) => {
                                      const levels = [...lv.levels];
                                      levels[li] = { ...levels[li]!, label: e.target.value };
                                      return { ...lv, levels };
                                    })
                                  );
                                }}
                                className="input-field flex-1 min-w-[120px]"
                                placeholder="שם הרמה"
                              />
                              <label className="flex items-center gap-1 text-xs font-semibold text-ink-soft">
                                <input
                                  type="radio"
                                  name={`start-${t.id}`}
                                  checked={t.leveling?.start_level_id === lvl.id}
                                  onChange={() => {
                                    setTasks(
                                      updateTaskLeveling(tasks, ti, (lv) => ({
                                        ...lv,
                                        start_level_id: lvl.id,
                                      }))
                                    );
                                  }}
                                />
                                התחלה
                              </label>
                              <label className="flex items-center gap-1 text-xs font-semibold text-ink-soft">
                                <input
                                  type="radio"
                                  name={`rec-${t.id}`}
                                  checked={t.leveling?.recommended_level_id === lvl.id}
                                  onChange={() => {
                                    setTasks(
                                      updateTaskLeveling(tasks, ti, (lv) => ({
                                        ...lv,
                                        recommended_level_id: lvl.id,
                                      }))
                                    );
                                  }}
                                />
                                יעד
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setTasks(
                                    updateTaskLeveling(tasks, ti, (lv) => {
                                      const levels = lv.levels.filter((_, i) => i !== li);
                                      if (levels.length < 2) return lv;
                                      return {
                                        ...lv,
                                        levels: levels.map((l, i) => ({ ...l, order: i })),
                                        start_level_id: lv.start_level_id === lvl.id ? levels[0]!.id : lv.start_level_id,
                                        recommended_level_id:
                                          lv.recommended_level_id === lvl.id
                                            ? levels[levels.length - 1]!.id
                                            : lv.recommended_level_id,
                                      };
                                    })
                                  );
                                }}
                                className="text-coral-800 text-xs font-semibold"
                              >
                                מחיקה
                              </button>
                            </div>
                            <input
                              value={lvl.description}
                              onChange={(e) => {
                                setTasks(
                                  updateTaskLeveling(tasks, ti, (lv) => {
                                    const levels = [...lv.levels];
                                    levels[li] = { ...levels[li]!, description: e.target.value };
                                    return { ...lv, levels };
                                  })
                                );
                              }}
                              className="input-field text-xs"
                              placeholder="תיאור הרמה"
                            />
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            setTasks(
                              updateTaskLeveling(tasks, ti, (lv) => {
                                const newId = genId();
                                return {
                                  ...lv,
                                  levels: [
                                    ...lv.levels,
                                    {
                                      id: newId,
                                      label: 'רמה חדשה',
                                      description: '',
                                      order: lv.levels.length,
                                    },
                                  ],
                                };
                              })
                            );
                          }}
                          className="text-xs font-semibold text-ink-soft"
                        >
                          + הוסף רמה
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-ink-soft">בלי סולם המשימה מוצגת ברמה אחת.</p>
                    )}
                  </div>

                  <button onClick={() => setTasks(prev => prev.filter((_, i) => i !== ti))}
                    className="text-coral-800 hover:text-coral-700 text-sm font-semibold">מחיקת משימה</button>
                </div>
              )}
            </div>
          );
          })}
          <AddButton label="הוספת משימה" onClick={() => setTasks(prev => [...prev, { ...emptyTask, id: genId() }])} />
        </Section>

        {/* ═══ HABITS ═══ */}
        <Section title="הרגלים" icon={Sparkles} isVisible={activeSection === 'habits'}>
          <div className="rounded-xl p-3 text-[13px] leading-relaxed bg-surface-sunken">
            הרגל = דפוס חוזר (לא משימה חד-פעמית). מומלץ להוסיף עד 1-2 הרגלים בכל צעד.
            <br />
            דוגמה: &quot;לפני כל ארוחה שותה כוס מים&quot;.
          </div>
          {habits.map((h, hi) => (
            <div key={h.id || hi} className="overflow-hidden rounded-2xl bg-surface-sunken/60 ring-1 ring-hairline/70">
              <button
                type="button"
                onClick={() => setExpandedHabit(expandedHabit === hi ? null : hi)}
                className="w-full p-3 flex items-center justify-between text-start"
              >
                <span className="text-sm font-bold text-primary-900">הרגל {hi + 1}: {h.title || 'ללא כותרת'}</span>
                <ChevronDown className={`w-4 h-4 text-primary-800 transition-transform ${expandedHabit === hi ? 'rotate-180' : ''}`} />
              </button>
              {expandedHabit === hi && (
                <div className="p-3 space-y-2">
                  <Field label="אימוג'י">
                    <input value={h.emoji} onChange={e => { const arr = [...habits]; arr[hi] = { ...arr[hi], emoji: e.target.value }; setHabits(arr); }}
                      className="w-16 input-field text-center text-xl" placeholder="💪" />
                  </Field>
                  <Field label="שם ההרגל (חובה)">
                    <input value={h.title} onChange={e => { const arr = [...habits]; arr[hi] = { ...arr[hi], title: e.target.value }; setHabits(arr); }}
                      className="input-field" placeholder="שם קצר להרגל (למשל: מים לפני ארוחה)" />
                  </Field>
                  <Field label="איך לבצע בפועל (אופציונלי)">
                    <input value={h.description || ''} onChange={e => { const arr = [...habits]; arr[hi] = { ...arr[hi], description: e.target.value || null }; setHabits(arr); }}
                      className="input-field" placeholder="תיאור תכל'ס למשתמש" />
                  </Field>
                  <Field label="תדירות">
                    <select value={h.frequency} onChange={e => { const arr = [...habits]; arr[hi] = { ...arr[hi], frequency: e.target.value as 'daily' | 'weekly' | 'per_meal' }; setHabits(arr); }}
                      className="input-field">
                      <option value="daily">יומי</option>
                      <option value="weekly">שבועי</option>
                      <option value="per_meal">לפני כל ארוחה</option>
                    </select>
                  </Field>
                  <Field label="ימים להשגת ההרגל (ברירת מחדל 14)">
                    <select
                      value={typeof h.target_days === 'number' ? h.target_days : 14}
                      onChange={(e) => {
                        const arr = [...habits];
                        arr[hi] = { ...arr[hi], target_days: Number(e.target.value) };
                        setHabits(arr);
                      }}
                      className="input-field"
                    >
                      <option value={7}>שבוע (7)</option>
                      <option value={14}>שבועיים (14)</option>
                      <option value={21}>3 שבועות (21)</option>
                      <option value={28}>4 שבועות (28)</option>
                    </select>
                  </Field>
                  {h.frequency === 'per_meal' ? (
                    <Field label="לפני או אחרי הארוחה">
                      <select
                        value={h.meal_timing === 'after' ? 'after' : 'before'}
                        onChange={(e) => {
                          const arr = [...habits];
                          arr[hi] = {
                            ...arr[hi],
                            meal_timing: e.target.value as 'before' | 'after',
                          };
                          setHabits(arr);
                        }}
                        className="input-field"
                      >
                        <option value="before">לפני הארוחה</option>
                        <option value="after">אחרי הארוחה</option>
                      </select>
                    </Field>
                  ) : null}
                  {h.frequency === 'weekly' ? (
                    <Field label="יום לבדיקה (שבועי)">
                      <select
                        value={h.weekly_day ?? 0}
                        onChange={(e) => {
                          const arr = [...habits];
                          arr[hi] = { ...arr[hi], weekly_day: Number(e.target.value) };
                          setHabits(arr);
                        }}
                        className="input-field"
                      >
                        <option value={0}>ראשון</option>
                        <option value={1}>שני</option>
                        <option value={2}>שלישי</option>
                        <option value={3}>רביעי</option>
                        <option value={4}>חמישי</option>
                        <option value={5}>שישי</option>
                        <option value={6}>שבת</option>
                      </select>
                    </Field>
                  ) : null}
                  <button onClick={() => setHabits(prev => prev.filter((_, i) => i !== hi))}
                    className="text-coral-800 hover:text-coral-700 text-sm font-semibold">מחיקת הרגל</button>
                </div>
              )}
            </div>
          ))}
          <AddButton label="הוספת הרגל" onClick={() => setHabits(prev => [...prev, { ...emptyHabit, id: genId() }])} />
        </Section>

        {/* ═══ PDF ═══ */}
        <Section title="קובץ PDF" icon={FileText} isVisible={activeSection === 'pdf'}>
          <button
            type="button"
            onClick={() =>
              openMediaManager({
                kind: 'file',
                mode: 'pick',
                title: 'בחירת קובץ PDF',
                uploadFolder: stepUploadFolder,
                onSelect: (asset: MediaAsset) => {
                  setPdfUrl(asset.url ?? asset.public_url ?? '');
                  setPdfName(asset.title ?? asset.original_filename ?? 'קובץ.pdf');
                },
              })
            }
            className="mb-3 rounded-xl border border-coral-300/60 bg-coral-500/10 px-4 py-2 text-sm font-bold text-coral-900"
          >
            העלאת קובץ
          </button>
          <Field label="כתובת PDF">
            <input value={pdfUrl} onChange={e => setPdfUrl(e.target.value)}
              className="input-field" placeholder="https://..." dir="ltr" />
          </Field>
          <Field label="שם הקובץ">
            <input value={pdfName} onChange={e => setPdfName(e.target.value)}
              className="input-field" placeholder="סיכום השיעור.pdf" />
          </Field>
        </Section>

        <div className="flex items-center justify-between gap-3">
          <Button variant="secondary" onClick={goPrevSection} disabled={!canGoBack}>החלק הקודם</Button>
          <span className="text-sm text-ink-soft">חלק {activeSectionIndex + 1} מתוך {sectionOrder.length}</span>
          <Button variant="secondary" onClick={goNextSection} disabled={!canGoNext}>החלק הבא</Button>
        </div>
        </div>
      </div>

      {/* Always in reach; on phones it sits above the tab bar */}
      <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] z-40 mx-auto w-fit sm:bottom-6">
        <Button size="lg" onClick={handleSave} disabled={saving} className="shadow-lift">
          <Save className="size-5" aria-hidden />
          {saving ? 'שומר…' : 'שמירת הצעד'}
        </Button>
      </div>

      {saving ? (
        <ProgressDialog
          title={saveHasTts ? 'שומר ומכין הקראות' : 'שומר את הצעד'}
          percent={saveProgress}
          stages={saveHasTts ? SAVE_STAGES : []}
          stageIndex={saveStageIndex}
          note={saveHasTts ? 'הקראה לוקחת כמה שניות לכל שאלה. לא לסגור את החלון.' : undefined}
        />
      ) : null}
      {aiFilling ? (
        <ProgressDialog title="ה-AI ממלא את הצעד" percent={aiProgress} stages={AIFILL_STAGES} stageIndex={aiStageIndex} note="קריאת המחקרים לוקחת כמה שניות. לא לסגור את החלון." />
      ) : null}

      <ConfirmDialog
        open={aiFillConfirmOpen}
        title="להחליף את התוכן הקיים?"
        message="המילוי האוטומטי יחליף את התוכן הקיים בכל הסעיפים (חוץ מהווידאו)."
        confirmLabel="המשך מילוי"
        cancelLabel="ביטול"
        tone="warning"
        onConfirm={() => void startAiFill()}
        onCancel={() => setAiFillConfirmOpen(false)}
      />
      <ConfirmDialog
        open={Boolean(feedbackPopup)}
        title={feedbackPopup?.title ?? ''}
        message={feedbackPopup?.message}
        tone={feedbackPopup?.tone ?? 'warning'}
        alert
        onConfirm={() => setFeedbackPopup(null)}
        onCancel={() => setFeedbackPopup(null)}
      />
    </div>
  );
}

// ── Helper components ──

function Section({ title, icon: Icon, isVisible, children }: { title: string; icon: React.ElementType; isVisible: boolean; children: React.ReactNode }) {
  if (!isVisible) return null;
  return (
    <section className={cn(opsGlassCardClass, 'space-y-4')}>
      <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
        <Icon className="size-5 text-primary-700" aria-hidden />
        {title}
      </h2>
      {children}
    </section>
  );
}

function SectionTab({ label, count, active, onClick }: { label: string; count: number | null; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex min-h-11 shrink-0 snap-start items-center justify-between gap-2 rounded-xl px-3.5 text-start text-sm font-bold transition-colors duration-200',
        active ? 'bg-primary-700 text-on-dark' : 'bg-surface text-ink-soft ring-1 ring-hairline/70 hover:text-ink lg:bg-transparent lg:ring-0 lg:hover:bg-surface-sunken',
      )}
    >
      {label}
      {count ? <span className={cn('text-xs tabular-nums', active ? 'text-on-dark-soft' : 'text-ink-faint')}>{count}</span> : null}
    </button>
  );
}

/** Blocks the screen while the step is saved or drafted: what happens now, how far it got, what is left. */
function ProgressDialog({ title, percent, stages, stageIndex, note }: { title: string; percent: number; stages: ReadonlyArray<{ key: string; label: string; icon: React.ElementType }>; stageIndex: number; note?: string }) {
  return (
    <div role="alertdialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-60 flex items-center justify-center bg-forest-950/60 px-4" dir="rtl">
      <div className="w-full max-w-sm rounded-3xl bg-surface p-6 shadow-lift ring-1 ring-hairline">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-lg font-extrabold text-ink">{title}</h3>
          <span className="text-lg font-extrabold tabular-nums text-primary-800">{percent}%</span>
        </div>
        <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={title} className="mt-3 h-2 overflow-hidden rounded-full bg-surface-sunken">
          <div className="h-full rounded-full bg-primary-700 transition-[width] duration-200" style={{ width: `${percent}%` }} />
        </div>
        {stages.length ? (
          <ul className="mt-4 space-y-2.5">
            {stages.map((stage, i) => {
              const done = i < stageIndex || percent >= 100;
              const active = i === stageIndex && percent < 100;
              const Icon = done ? Check : active ? Loader2 : stage.icon;
              return (
                <li key={stage.key} className={cn('flex items-center gap-2.5 text-sm', active ? 'font-bold text-ink' : done ? 'text-ok-ink' : 'text-ink-faint')}>
                  <Icon className={cn('size-4 shrink-0', active && 'animate-spin')} aria-hidden />
                  {stage.label}
                </li>
              );
            })}
          </ul>
        ) : null}
        {note ? <p className="mt-4 text-[13px] text-ink-soft">{note}</p> : null}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs font-bold text-ink-soft mb-1.5 block">{label}</label>
      {children}
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="min-h-11 w-full rounded-xl border-2 border-dashed border-hairline text-ink-soft font-bold text-sm flex items-center justify-center gap-2 hover:border-primary-300 hover:text-primary-600 transition-all">
      <Plus className="w-4 h-4" /> {label}
    </button>
  );
}
