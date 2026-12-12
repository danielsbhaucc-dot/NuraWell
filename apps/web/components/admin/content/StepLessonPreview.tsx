'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Edit3, Eye, ExternalLink, Video } from 'lucide-react';
import type { GameItem, JourneyStep, QuizQuestion } from '@/lib/types/journey';
import { QuizSection, MiniGame } from '@/lib/module-api/journey/components-journey-lesson-sections';
import { stripImmersiveAttentionBlock } from '@/lib/module-api/journey/lib-journey-immersiveAttentionStops';
import { Button, buttonClass } from '@/components/ui';
import { cn } from '@/lib/cn';

export type LessonPreviewData = {
  title: string;
  stationTitle: string | null;
  description: string | null;
  durationMinutes: number | null;
  video: { provider: string; id: string | null; url: string | null } | null;
  videoTitle: string | null;
  text: string | null;
  summary: string | null;
  quiz: { question: string; options: string[]; correct_index: number; explanation: string }[];
  true_false: { statement: string; is_true: boolean; explanation: string }[];
  commitment: { text: string; emoji: string; description: string } | null;
  tasks: { title: string; emoji: string; schedule?: string }[];
};

const SCHEDULE_LABEL: Record<string, string> = {
  one_time: 'חד פעמית',
  daily: 'יומית',
  multi_daily: 'כמה פעמים ביום',
  weekly: 'שבועית',
  monthly: 'חודשית',
  per_meal: 'בכל ארוחה',
};

export function previewFromStep(step: JourneyStep): LessonPreviewData {
  const provider = step.video_provider;
  return {
    title: step.title,
    stationTitle: step.journey_stations?.title ?? null,
    description: step.description,
    durationMinutes: step.duration_minutes,
    video: provider ? { provider, id: step.video_external_id, url: step.video_external_url } : null,
    videoTitle: step.video_title,
    text: stripImmersiveAttentionBlock(step.text_content) || null,
    summary: step.summary_text,
    quiz: (step.quiz_questions ?? []).map((q) => ({
      question: q.question,
      options: q.options,
      correct_index: q.correct_index,
      explanation: q.explanation,
    })),
    true_false: (step.game_items ?? []).map((g) => ({ statement: g.statement, is_true: g.is_true, explanation: g.explanation })),
    commitment: step.commitment,
    tasks: (step.tasks ?? []).map((t) => ({ title: t.title, emoji: t.emoji, schedule: t.schedule })),
  };
}

function videoHref(v: NonNullable<LessonPreviewData['video']>): string | null {
  if (v.provider === 'youtube' && v.id) return `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`;
  if (v.provider === 'vimeo' && v.id) return `https://vimeo.com/${encodeURIComponent(v.id)}`;
  return v.url && /^https:\/\//.test(v.url) ? v.url : null;
}

type Tab = 'video' | 'quiz' | 'game' | 'commitment' | 'summary';

/**
 * Read-only preview of a lesson as users go through it. Quiz and true/false use the real lesson
 * components (answers stay in this page only; nothing is saved). Commitment and summary are static so
 * the preview never calls the AI feedback or progress APIs.
 */
export function StepLessonPreview({
  lesson,
  stepId,
  isPublished,
  compact = false,
}: {
  lesson: LessonPreviewData;
  stepId?: string;
  isPublished?: boolean;
  compact?: boolean;
}) {
  const pathname = usePathname() ?? '';
  const opsBase = pathname.startsWith('/ops') ? '/ops' : '';
  const tabs = useMemo(() => {
    const t: { key: Tab; label: string }[] = [];
    if (lesson.video || lesson.text) t.push({ key: 'video', label: 'וידאו ותוכן' });
    if (lesson.quiz.length) t.push({ key: 'quiz', label: `שאלות (${lesson.quiz.length})` });
    if (lesson.true_false.length) t.push({ key: 'game', label: `נכון או לא (${lesson.true_false.length})` });
    if (lesson.commitment) t.push({ key: 'commitment', label: 'התחייבות' });
    t.push({ key: 'summary', label: 'סיכום' });
    return t;
  }, [lesson]);
  const [tab, setTab] = useState<Tab>(tabs[0].key);
  const [round, setRound] = useState(0);

  const quiz: QuizQuestion[] = lesson.quiz.map((q, i) => ({ id: `preview-q-${i}`, ...q }));
  const game: GameItem[] = lesson.true_false.map((g, i) => ({ id: `preview-g-${i}`, ...g }));
  const href = lesson.video ? videoHref(lesson.video) : null;

  return (
    <div className={cn('mx-auto w-full space-y-4', compact ? 'max-w-full' : 'max-w-xl')} dir="rtl">
      {!compact ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-s-4 border-s-secondary-600 bg-surface/85 ring-1 ring-hairline/70 px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-bold text-secondary-950">
            <Eye className="h-4 w-4" aria-hidden />
            תצוגה מקדימה: כך המשתמשים יראו את השיעור. תשובות כאן לא נשמרות.
          </p>
          <div className="flex items-center gap-2">
            {isPublished !== undefined ? (
              <span
                className={cn(
                  'rounded-full px-2.5 py-1 text-xs font-bold',
                  isPublished ? 'bg-primary-500/15 text-primary-900' : 'bg-accent-400/20 text-accent-950',
                )}
              >
                {isPublished ? 'מפורסם' : 'טיוטה'}
              </span>
            ) : null}
            {stepId ? (
              <Link href={`${opsBase}/steps/${stepId}`} className={buttonClass('secondary', 'md', 'text-sm')}>
                <Edit3 className="h-3.5 w-3.5" aria-hidden />
                עריכה
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <header className="space-y-1">
        {lesson.stationTitle ? <p className="text-xs font-semibold text-ink-soft">{lesson.stationTitle}</p> : null}
        <h2 className="font-display text-xl font-black text-ink">{lesson.title}</h2>
        {lesson.description ? <p className="text-sm text-ink-soft">{lesson.description}</p> : null}
        {lesson.durationMinutes ? <p className="text-xs text-ink-soft">{lesson.durationMinutes} דקות</p> : null}
      </header>

      <div role="tablist" aria-label="חלקי השיעור" className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <Button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            variant={tab === t.key ? 'soft' : 'ghost'}
            className="px-3 text-sm"
          >
            {t.label}
          </Button>
        ))}
      </div>

      <section role="tabpanel" className="rounded-3xl border border-hairline bg-background-card/60 p-4 sm:p-5">
        {tab === 'video' ? (
          <div className="space-y-4">
            {lesson.video ? (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-2xl bg-forest-950/80 p-4 text-center text-on-dark">
                <Video className="h-8 w-8" aria-hidden />
                <p className="text-sm font-bold">{lesson.videoTitle || 'סרטון השיעור'}</p>
                <p className="text-xs opacity-90" dir="ltr">
                  {lesson.video.provider}
                  {lesson.video.id ? ` · ${lesson.video.id}` : ''}
                </p>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-background-card/90 px-3 py-2 text-xs font-bold text-ink"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    פתיחת הסרטון בחלון חדש
                  </a>
                ) : null}
              </div>
            ) : null}
            {lesson.text ? <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{lesson.text}</p> : null}
          </div>
        ) : null}

        {tab === 'quiz' ? (
          <QuizSection
            key={`quiz-${round}`}
            questions={quiz}
            existingAnswers={{}}
            onComplete={() => {}}
            onResetQuiz={() => setRound((r) => r + 1)}
          />
        ) : null}

        {tab === 'game' ? (
          <MiniGame
            key={`game-${round}`}
            items={game}
            existingAnswers={{}}
            onComplete={() => {}}
            onResetGame={() => setRound((r) => r + 1)}
          />
        ) : null}

        {tab === 'commitment' && lesson.commitment ? (
          <div className="space-y-3 text-center">
            <p className="text-4xl" aria-hidden>
              {lesson.commitment.emoji}
            </p>
            <p className="font-display text-lg font-black text-ink">{lesson.commitment.text}</p>
            {lesson.commitment.description ? (
              <p className="whitespace-pre-line text-sm text-ink-soft">{lesson.commitment.description}</p>
            ) : null}
            <p className="rounded-xl bg-forest-950/5 px-3 py-2 text-xs text-ink-soft">
              כאן המשתמשים בוחרים אם לקבל את ההתחייבות.
            </p>
          </div>
        ) : null}

        {tab === 'summary' ? (
          <div className="space-y-4">
            {lesson.summary ? (
              <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{lesson.summary}</p>
            ) : (
              <p className="text-sm text-ink-soft">אין סיכום לשיעור הזה.</p>
            )}
            {lesson.tasks.length ? (
              <div>
                <h3 className="mb-2 text-sm font-bold text-ink">משימות</h3>
                <ul className="space-y-1.5">
                  {lesson.tasks.map((t, i) => (
                    <li key={i} className="flex items-center gap-2 rounded-xl bg-forest-950/5 px-3 py-2 text-sm text-ink">
                      <span aria-hidden>{t.emoji}</span>
                      <span className="flex-1">{t.title}</span>
                      {t.schedule ? <span className="text-xs text-ink-soft">{SCHEDULE_LABEL[t.schedule] ?? t.schedule}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
