'use client';

import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileCheck, RotateCcw, BookOpen, Download, CheckCircle2,
  ChevronDown, ExternalLink, Award, Sparkles, ListChecks, Heart,
  Check, X,
} from 'lucide-react';
import type {
  JourneyStep,
  JourneyStepProgress,
  JourneyTaskDecisionStatus,
  Research,
} from '../../lib/types/journey';
import Link from 'next/link';
import { MomentsHeroAvatar } from './AlmogPresence';
import { isCommitmentGateResolved } from '../../lib/journey/commitment-gate';
import { emojiFromWellnessText } from '../../lib/emoji-from-text';
import { useProgressReport } from '../progress-report/ProgressReportProvider';
import { TaskDailySlots } from './TaskDailySlots';
import { LessonTaskLevels } from './LessonTaskLevels';
import { resolveTaskSchedule, scheduleLabel } from '../../lib/journey/task-schedule';
import { lessonGenderCopy } from '../../lib/journey/lesson-gender-copy';

interface SummarySectionProps {
  step: JourneyStep;
  progress: JourneyStepProgress;
  onReplay: () => void;
  onComplete: () => void;
  onTaskDecisionChange: (taskId: string, status: JourneyTaskDecisionStatus) => void | Promise<void>;
  gender?: 'male' | 'female' | null;
}

type AccordionKey = 'learn' | 'tasks' | 'habits' | 'research' | 'pdf';

export function SummarySection({ step, progress, onReplay, onComplete, onTaskDecisionChange, gender = null }: SummarySectionProps) {
  const copy = lessonGenderCopy(gender);
  const progressReport = useProgressReport();
  const [expandedResearch, setExpandedResearch] = useState<string | null>(null);
  const [accordionOpen, setAccordionOpen] = useState<Record<AccordionKey, boolean>>({
    learn: false,
    tasks: false,
    habits: false,
    research: false,
    pdf: false,
  });
  const toggleAccordion = (key: AccordionKey) => {
    setAccordionOpen((p) => ({ ...p, [key]: !p[key] }));
  };
  const [taskBusyId, setTaskBusyId] = useState<string | null>(null);
  const quizTotal = step.quiz_questions.length;
  const quizCorrect = progress.quiz_score ?? 0;
  const gameTotal = step.game_items.length;
  const gameCorrect = progress.game_score ?? 0;
  const overallScore = quizTotal + gameTotal > 0
    ? Math.round(((quizCorrect + gameCorrect) / (quizTotal + gameTotal)) * 100)
    : 0;

  const getScoreEmoji = (score: number) => {
    if (score >= 90) return '🏆';
    if (score >= 70) return '⭐';
    if (score >= 50) return '👍';
    return '💪';
  };

  const getScoreMessage = (score: number) => {
    if (score >= 90) return 'וואו — שליטה ממש מרשימה! אני גאה בך.';
    if (score >= 70) return 'מצוין! הבנת את רוב החומר, וזה בדיוק מה שרציתי.';
    if (score >= 50) return 'לא רע בכלל — בפעם הבאה נחזק עוד קצת יחד.';
    return 'בוא נצפה שוב וננסה יחד — אני איתך.';
  };

  const WEEKDAY_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'] as const;

  const getHabitFrequencyLabel = (frequency: 'daily' | 'weekly' | 'per_meal') => {
    if (frequency === 'daily') return 'יומי';
    if (frequency === 'weekly') return 'שבועי';
    return 'לפני ארוחה';
  };

  const glassPanelStyle: CSSProperties = {
    background:
      'linear-gradient(165deg, rgba(246,242,233,0.92) 0%, rgba(232,232,237,0.55) 38%, rgba(246,242,233,0.88) 100%)',
    backdropFilter: 'blur(28px) saturate(1.35)',
    WebkitBackdropFilter: 'blur(28px) saturate(1.35)',
    boxShadow:
      '0 32px 64px rgba(6,78,59,0.14), 0 0 0 1px rgba(16,185,129,0.12) inset, inset 0 1px 1px rgba(246,242,233,0.5)',
    border: '1px solid rgba(16,185,129,0.18)',
  };

  /** הפרדה ברורה בין כותרת לגוף — כמו כרטיסי הפיצ׳רים בעמוד הנחיתה, עם גוף זכוכית */
  const sectionStackClass = 'px-3 sm:px-6 space-y-7 sm:space-y-8 pb-1';

  const hasLearn = Boolean(step.summary_text);
  const hasTasks = step.tasks.length > 0;
  const hasHabits = step.habits.length > 0;
  const hasResearch = step.researches.length > 0;
  const hasPdf = Boolean(step.pdf_url);
  const timelineSectionCount =
    Number(hasLearn) + Number(hasTasks) + Number(hasHabits) + Number(hasResearch) + Number(hasPdf);

  return (
    <div className="pb-8 w-full max-w-full min-w-0">
      {/* פאנל זכוכית אחד לכל תוכן הסיכום */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-[28px] overflow-x-clip overflow-y-visible w-full max-w-full min-w-0"
        style={glassPanelStyle}
      >
        <div className="px-3 sm:px-6 pt-6 pb-3 flex flex-col items-center text-center">
          <MomentsHeroAvatar size={120} name="אלמוג" />
          <div
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full mt-5 mb-2"
            style={{
              background: 'rgba(6,78,59,0.08)',
              border: '1px solid rgba(16,185,129,0.22)',
            }}
          >
            <FileCheck className="w-4 h-4 text-primary-700 shrink-0" />
            <span className="text-sm font-black text-primary-900">סיכום השיעור</span>
          </div>
          <p className="text-sm text-primary-900/85 font-bold max-w-xs leading-relaxed">
            {copy.summaryLetsSummarize}
          </p>
        </div>

        {/* ציון — קופסה מעוגלת (לא רוחב מלא) */}
        <div className="px-3 sm:px-6 pb-4 pt-1">
          <div
            className="max-w-[min(100%,380px)] mx-auto rounded-[26px] overflow-hidden"
            style={{
              boxShadow:
                '0 16px 42px rgba(4,120,87,0.35), 0 0 0 1px rgba(246,242,233,0.35) inset, 0 0 32px rgba(52,211,153,0.25)',
            }}
          >
            <div
              className="px-5 sm:px-7 py-6 sm:py-8"
              style={{ background: 'linear-gradient(155deg, #065f46 0%, #047857 38%, #059669 65%, #34d399 100%)' }}
            >
              <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-center sm:gap-8">
                <LessonScoreRing percent={overallScore} />
                <div className="text-center sm:text-start flex flex-col items-center sm:items-end gap-2 min-w-0">
                  <div className="text-4xl sm:text-5xl leading-none drop-shadow-xs">{getScoreEmoji(overallScore)}</div>
                  <p className="text-on-dark/95 font-bold text-[15px] sm:text-base leading-snug max-w-[240px] sm:max-w-xs">
                    {getScoreMessage(overallScore)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className={`${sectionStackClass} pt-6 mb-5`}>
          <SummaryGlassSection
            title="מדדים מהשיעור"
            subtitle="שאלות, משחק והתחייבות"
            headerGradient="linear-gradient(145deg, #047857, #059669, #10b981)"
            icon={<FileCheck className="h-5 w-5 text-on-dark" strokeWidth={2.2} aria-hidden />}
          >
            <div className="flex flex-wrap justify-center gap-3 sm:gap-4 text-sm w-full">
              <div
                className="px-3 py-2.5 rounded-2xl flex-1 min-w-[calc(50%-6px)] sm:min-w-[120px] text-center border border-primary-900/10 shadow-xs"
                style={{
                  background: 'rgba(246,242,233,0.72)',
                  boxShadow: '0 4px 14px rgba(6,78,59,0.06), inset 0 1px 0 rgba(246,242,233,0.9)',
                }}
              >
                <span className="text-ink-600 block text-xs mb-0.5">שאלות</span>
                <strong className="text-primary-800 text-base">{quizCorrect}/{quizTotal}</strong>
              </div>
              <div
                className="px-3 py-2.5 rounded-2xl flex-1 min-w-[calc(50%-6px)] sm:min-w-[120px] text-center border border-primary-900/10 shadow-xs"
                style={{
                  background: 'rgba(246,242,233,0.68)',
                  boxShadow: '0 4px 14px rgba(6,78,59,0.06), inset 0 1px 0 rgba(246,242,233,0.88)',
                }}
              >
                <span className="text-ink-600 block text-xs mb-0.5">משחק</span>
                <strong className="text-accent-800 text-base">{gameCorrect}/{gameTotal}</strong>
              </div>
              {step.commitment && isCommitmentGateResolved(true, progress) && (
                <div
                  className="px-3 py-2.5 rounded-2xl flex-1 min-w-full sm:min-w-[120px] text-center border border-primary-900/10 shadow-xs"
                  style={{
                    background: progress.commitment_accepted
                      ? 'rgba(246,242,233,0.92)'
                      : 'rgba(246,242,233,0.92)',
                    boxShadow: '0 4px 14px rgba(6,78,59,0.06), inset 0 1px 0 rgba(246,242,233,0.85)',
                  }}
                >
                  {progress.commitment_accepted ? (
                    <Heart className="w-4 h-4 text-primary-600 inline mb-0.5" fill="currentColor" aria-hidden />
                  ) : (
                    <Heart className="w-4 h-4 text-accent-700 inline mb-0.5" fill="none" strokeWidth={2} aria-hidden />
                  )}
                  <span
                    className={`font-bold block text-sm ${progress.commitment_accepted ? 'text-primary-800' : 'text-accent-900'}`}
                  >
                    {progress.commitment_accepted ? 'התחייבות ✓' : 'בלי התחייבות בשלב זה'}
                  </span>
                </div>
              )}
            </div>
          </SummaryGlassSection>
        </div>

        {timelineSectionCount > 0 ? (() => {
          const nextTimeline = (() => {
            let v = 0;
            return () => ++v;
          })();
          return (
            <div className="px-3 sm:px-6 pb-1 pt-6">
              <div className="relative mx-auto w-full max-w-lg min-w-0">
                <div
                  className="pointer-events-none absolute inset-s-[27px] top-16 bottom-14 z-0 border-s-2 border-dashed border-primary-400/45"
                  aria-hidden
                />
                <div className="relative z-1 space-y-12 pt-2">
        {/* מה למדנו */}
        {step.summary_text && (
          <TimelineRailRow stepNum={nextTimeline()} accent="emerald">
            <AccordionSummarySection
              title="מה למדנו?"
              subtitle={copy.summaryLearnSubtitle}
              headerGradient="linear-gradient(145deg, #065f46, #047857, #059669)"
              icon={<BookOpen className="h-5 w-5 text-on-dark" strokeWidth={2.2} aria-hidden />}
              isOpen={accordionOpen.learn}
              onToggle={() => toggleAccordion('learn')}
            >
              <p
                className="m-0 text-[16px] sm:text-[17px] leading-[1.85] text-ink-700 wrap-anywhere wrap-break-word hyphens-auto antialiased"
                lang="he"
                style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
              >
                {step.summary_text}
              </p>
            </AccordionSummarySection>
          </TimelineRailRow>
        )}

        {/* Tasks */}
        {step.tasks.length > 0 && (
          <TimelineRailRow stepNum={nextTimeline()} accent="amber">
            <div className="w-full min-w-0 max-w-full overflow-x-clip">
            <AccordionSummarySection
              title="משימות לביצוע"
              subtitle="בחר מה מקובל עליך כרגע — אלמוג יזכור ויתאים את ההכוונה"
              headerGradient="linear-gradient(145deg, #b45309, #d97706, #f59e0b)"
              icon={<ListChecks className="h-5 w-5 text-on-dark" strokeWidth={2.2} aria-hidden />}
              isOpen={accordionOpen.tasks}
              onToggle={() => toggleAccordion('tasks')}
            >
            <div className="flex flex-col gap-5 w-full min-w-0">
              {step.tasks.map((task) => {
                const decision = progress.task_statuses?.[task.id];
                const status = decision?.status ?? 'pending';
                const taskEmoji = emojiFromWellnessText(
                  `${task.title} ${task.description ?? ''}`,
                  task.emoji || '✨'
                );
                const { schedule, times_per_day, weekly_day, meal_timing, meal_target } =
                  resolveTaskSchedule(task);
                const isRecurring = schedule !== 'one_time';
                const scheduleText = scheduleLabel(
                  schedule,
                  times_per_day,
                  weekly_day,
                  meal_timing,
                  meal_target
                );

                const ringGradient =
                  status === 'accepted'
                    ? 'linear-gradient(135deg, rgba(16,185,129,0.55), rgba(110,231,183,0.35), rgba(246,242,233,0.7))'
                    : status === 'rejected'
                      ? 'linear-gradient(135deg, rgba(251,113,133,0.5), rgba(253,186,116,0.35), rgba(246,242,233,0.65))'
                      : 'linear-gradient(135deg, rgba(246,242,233,0.95), rgba(207,208,214,0.4), rgba(232,232,237,0.5))';

                const innerBg =
                  status === 'accepted'
                    ? 'linear-gradient(180deg, rgba(246,242,233,0.72) 0%, rgba(232,232,237,0.38) 100%)'
                    : status === 'rejected'
                      ? 'linear-gradient(180deg, rgba(246,242,233,0.68) 0%, rgba(255,241,242,0.42) 100%)'
                      : 'linear-gradient(180deg, rgba(248,251,246,0.58) 0%, rgba(236,253,245,0.28) 100%)';

                const accentBar =
                  status === 'accepted'
                    ? 'linear-gradient(180deg, #059669, #34d399)'
                    : status === 'rejected'
                      ? 'linear-gradient(180deg, #e11d48, #fb7185)'
                      : 'linear-gradient(180deg, rgba(5,150,105,0.35), rgba(52,211,153,0.2))';

                return (
                  <div
                    key={task.id}
                    className="w-full max-w-full min-w-0 h-auto shrink-0 rounded-[24px] p-[1.5px]"
                    style={{ background: ringGradient }}
                  >
                    <div
                      className="rounded-[22px] overflow-hidden relative"
                      style={{
                        background: innerBg,
                        backdropFilter: 'blur(22px) saturate(1.25)',
                        WebkitBackdropFilter: 'blur(22px) saturate(1.25)',
                        boxShadow:
                          '0 18px 48px rgba(6,78,59,0.11), 0 0 0 1px rgba(246,242,233,0.5) inset, inset 0 1px 1px rgba(246,242,233,0.9)',
                      }}
                    >
                      <div
                        className="absolute inset-s-0 top-3 bottom-3 w-1 rounded-full opacity-90"
                        style={{ background: accentBar }}
                        aria-hidden
                      />
                          <div className="flex flex-row-reverse items-start gap-3.5 px-4 pt-4 pb-3 ps-5">
                            <div
                              className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[18px] text-[26px]"
                              style={{
                                background: 'linear-gradient(145deg, rgba(246,242,233,0.92), rgba(246,242,233,0.5))',
                                border: '1px solid rgba(246,242,233,0.85)',
                                boxShadow: '0 6px 20px rgba(6,78,59,0.08), inset 0 1px 0 rgba(246,242,233,0.95)',
                              }}
                              aria-hidden
                            >
                              {taskEmoji}
                            </div>
                            <div className="min-w-0 flex-1 text-start space-y-2">
                              <div className="flex items-center justify-end gap-2 flex-wrap">
                                {isRecurring ? (
                                  <span
                                    className="text-xs font-bold tracking-wide px-2 py-0.5 rounded-full border border-primary-400/45 text-primary-900"
                                    style={{
                                      background:
                                        'linear-gradient(135deg, rgba(232,232,237,0.95), rgba(207,208,214,0.4))',
                                      boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.7)',
                                    }}
                                  >
                                    תזמון · {scheduleText}
                                  </span>
                                ) : null}
                              </div>
                              <p
                                className="font-black text-[16px] sm:text-[17px] leading-snug text-ink-800 wrap-anywhere wrap-break-word tracking-tight"
                                style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
                              >
                                {task.title}
                              </p>
                              {task.description ? (
                                <p className="text-[13px] sm:text-[14px] text-ink-600 leading-relaxed wrap-anywhere wrap-break-word rounded-xl bg-background-card/45 px-3 py-2.5 border border-on-dark/55">
                                  {task.description}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 px-3 pb-3 pt-0">
                            <button
                              type="button"
                              disabled={taskBusyId === task.id}
                              onClick={async () => {
                                setTaskBusyId(task.id);
                                try {
                                  await Promise.resolve(onTaskDecisionChange(task.id, 'accepted'));
                                  progressReport.open('task_execution');
                                } finally {
                                  setTaskBusyId(null);
                                }
                              }}
                              className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-2 py-2.5 text-xs sm:text-xs font-black transition active:scale-[0.98] disabled:opacity-60 ${
                                status === 'accepted'
                                  ? 'bg-primary-600 text-on-dark shadow-lg ring-1 ring-on-dark/25'
                                  : 'border border-primary-400/45 bg-background-card/60 text-primary-900 hover:bg-primary-50/95'
                              }`}
                              style={{ backdropFilter: 'blur(8px)' }}
                            >
                              <Check className="h-4 w-4 shrink-0 opacity-95" strokeWidth={3} />
                              <span className="leading-tight">מקובל עליי</span>
                            </button>
                            <button
                              type="button"
                              disabled={taskBusyId === task.id}
                              onClick={() => void onTaskDecisionChange(task.id, 'rejected')}
                              className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-2 py-2.5 text-xs sm:text-xs font-black transition active:scale-[0.98] disabled:opacity-60 ${
                                status === 'rejected'
                                  ? 'bg-coral-700 text-on-dark shadow-lg shadow-coral-900/15 ring-1 ring-on-dark/20'
                                  : 'border border-coral-300/65 bg-background-card/55 text-coral-900 hover:bg-coral-50/95'
                              }`}
                              style={{ backdropFilter: 'blur(8px)' }}
                            >
                              <X className="h-4 w-4 shrink-0 opacity-95" strokeWidth={3} />
                              <span className="leading-tight">לא מקובל</span>
                            </button>
                          </div>

                          <div className="flex justify-end flex-wrap gap-2 border-t border-primary-900/[0.07] px-3 py-3 bg-background-card/12">
                            {status === 'accepted' && (
                              <span
                                className="text-xs sm:text-xs font-bold tracking-wide text-primary-900 bg-linear-to-r from-primary-50 to-secondary-50/90 border border-primary-300/50 rounded-full px-3 py-1.5 shadow-xs shadow-primary-900/5"
                                style={{ boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.65)' }}
                              >
                                נשמר · מקובל
                              </span>
                            )}
                            {status === 'rejected' && (
                              <span
                                className="text-xs sm:text-xs font-bold tracking-wide text-coral-900 bg-linear-to-r from-coral-50 to-energy-50/90 border border-coral-300/45 rounded-full px-3 py-1.5 shadow-xs shadow-coral-900/5"
                                style={{ boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.65)' }}
                              >
                                נשמר · לא מקובל כרגע
                              </span>
                            )}
                            {status === 'pending' && (
                              <span className="text-xs sm:text-xs font-semibold text-accent-950/95 bg-accent-100/85 border border-accent-300/55 rounded-full px-3 py-1.5 shadow-xs">
                                נא לבחור למעלה
                              </span>
                            )}
                            {status === 'accepted' && !isRecurring && decision?.execution_done && (
                              <span className="text-xs sm:text-xs font-bold text-secondary-900 bg-secondary-50/95 border border-secondary-300/50 rounded-full px-3 py-1.5 shadow-xs">
                                דווח: בוצע ✓
                              </span>
                            )}
                          </div>

                          {status === 'accepted' && isRecurring ? (
                            <div className="px-3 pb-3">
                              <TaskDailySlots task={task} stepId={step.id} />
                            </div>
                          ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
              <LessonTaskLevels stepId={step.id} />
            </AccordionSummarySection>
            </div>
          </TimelineRailRow>
        )}

        {/* Habits */}
        {step.habits.length > 0 && (
          <TimelineRailRow stepNum={nextTimeline()} accent="emerald">
            <AccordionSummarySection
              title="הרגלים חדשים"
              subtitle="אלו ההרגלים של השלב — אלמוג יתבסס עליהם בשיחות"
              headerGradient="linear-gradient(145deg, #047857, #10b981, #34d399)"
              icon={<Heart className="h-5 w-5 text-on-dark" strokeWidth={2.2} aria-hidden />}
              isOpen={accordionOpen.habits}
              onToggle={() => toggleAccordion('habits')}
            >
            <div className="flex flex-col gap-4 w-full min-w-0">
              {step.habits.map((habit) => {
                const habitEmoji = emojiFromWellnessText(
                  `${habit.title} ${habit.description ?? ''}`,
                  habit.emoji || '🌿'
                );
                const shortTitle =
                  habit.title.length > 42 ? `${habit.title.slice(0, 40)}…` : habit.title;
                return (
                  <div
                    key={habit.id}
                    className="w-full rounded-[22px] p-px shrink-0 overflow-hidden"
                    style={{
                      background:
                        'linear-gradient(135deg, rgba(16,185,129,0.5), rgba(207,208,214,0.35), rgba(248,251,246,0.55))',
                      boxShadow: '0 12px 36px rgba(6,78,59,0.1)',
                    }}
                  >
                    <div
                      className="flex flex-row-reverse min-h-[108px]"
                      style={{
                        backdropFilter: 'blur(20px)',
                        WebkitBackdropFilter: 'blur(20px)',
                      }}
                    >
                      <div
                        className="flex w-[32%] max-w-[130px] shrink-0 flex-col items-center justify-center gap-1 px-2 py-3 text-center"
                        style={{
                          background: 'linear-gradient(180deg, rgba(52,211,153,0.85) 0%, rgba(5,150,105,0.92) 100%)',
                          borderLeft: '1px solid rgba(246,242,233,0.35)',
                        }}
                      >
                        <span className="text-2xl drop-shadow-xs" aria-hidden>
                          {habitEmoji}
                        </span>
                        <span
                          className="text-xs font-black leading-tight text-on-dark/95 wrap-anywhere wrap-break-word px-0.5"
                          style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
                        >
                          {shortTitle}
                        </span>
                      </div>
                      <div
                        className="min-w-0 flex-1 px-4 py-3.5 flex flex-col justify-center text-start"
                        style={{
                          background: 'linear-gradient(180deg, rgba(246,242,233,0.78) 0%, rgba(240,253,250,0.5) 100%)',
                        }}
                      >
                        <p
                          className="font-black text-[16px] leading-snug text-ink-800 wrap-anywhere wrap-break-word"
                          style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
                        >
                          {habit.title}
                        </p>
                        {habit.description ? (
                          <p className="mt-2 border-t border-primary-900/8 pt-2 text-[13px] sm:text-[14px] leading-relaxed text-ink-600 wrap-anywhere wrap-break-word">
                            {habit.description}
                          </p>
                        ) : null}
                        <div className="mt-3 flex justify-start">
                          <span
                            className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide px-3 py-1.5 rounded-full border border-primary-400/35 text-primary-900"
                            style={{
                              background: 'linear-gradient(135deg, rgba(232,232,237,0.95), rgba(207,208,214,0.35))',
                              boxShadow: '0 4px 14px rgba(16,185,129,0.12), inset 0 1px 0 rgba(246,242,233,0.75)',
                            }}
                          >
                            תדירות · {getHabitFrequencyLabel(habit.frequency)}
                            {habit.frequency === 'weekly' &&
                            typeof habit.weekly_day === 'number' &&
                            habit.weekly_day >= 0 &&
                            habit.weekly_day <= 6
                              ? ` · יום ${WEEKDAY_HE[habit.weekly_day]}`
                              : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            </AccordionSummarySection>
          </TimelineRailRow>
        )}

        {/* Research accordion */}
        {step.researches.length > 0 && (
          <TimelineRailRow stepNum={nextTimeline()} accent="sky">
            <AccordionSummarySection
              title="מחקרים תומכים"
              subtitle="מקורות וממצאים לעיון"
              headerGradient="linear-gradient(145deg, #1d4ed8, #3b82f6, #60a5fa)"
              icon={<Award className="h-5 w-5 text-on-dark" strokeWidth={2.2} aria-hidden />}
              isOpen={accordionOpen.research}
              onToggle={() => toggleAccordion('research')}
            >
            <div className="space-y-3 w-full min-w-0">
              {step.researches.map((research) => (
                <ResearchItem
                  key={research.id}
                  research={research}
                  isExpanded={expandedResearch === research.id}
                  onToggle={() => setExpandedResearch(expandedResearch === research.id ? null : research.id)}
                />
              ))}
            </div>
            </AccordionSummarySection>
          </TimelineRailRow>
        )}

        {/* PDF Download */}
        {step.pdf_url && (
          <TimelineRailRow stepNum={nextTimeline()} accent="teal">
            <AccordionSummarySection
              title="חומר להורדה"
              subtitle="סיכום בקובץ PDF"
              headerGradient="linear-gradient(145deg, #0f766e, #14b8a6, #2dd4bf)"
              icon={<Download className="h-5 w-5 text-on-dark" strokeWidth={2.2} aria-hidden />}
              isOpen={accordionOpen.pdf}
              onToggle={() => toggleAccordion('pdf')}
            >
            <a
              href={step.pdf_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 p-4 rounded-2xl transition-all hover:scale-[1.01] border border-on-dark/55 shadow-md"
              style={{
                background: 'rgba(246,242,233,0.62)',
                backdropFilter: 'blur(14px)',
                WebkitBackdropFilter: 'blur(14px)',
                boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.85), 0 8px 24px rgba(6,78,59,0.08)',
              }}
            >
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)' }}>
                <Download className="w-5 h-5 text-coral-500" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[16px] font-bold text-ink-800" style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}>
                  הורד סיכום PDF
                </p>
                <p className="mt-0.5 text-[13px] text-ink-600">{step.pdf_name || 'סיכום השיעור'}</p>
              </div>
              <ExternalLink className="w-4 h-4 text-ink-500 shrink-0" />
            </a>
            </AccordionSummarySection>
          </TimelineRailRow>
        )}
                </div>
              </div>
            </div>
          );
        })() : null}

        {/* Action buttons */}
        <div className={`${sectionStackClass} pt-2 pb-6`}>
          <div
            className="max-w-lg mx-auto w-full rounded-[24px] overflow-hidden space-y-3 p-4"
            style={{
              border: '1px solid rgba(248,251,246,0.55)',
              background: 'linear-gradient(165deg, rgba(246,242,233,0.48) 0%, rgba(246,242,233,0.4) 100%)',
              backdropFilter: 'blur(22px)',
              WebkitBackdropFilter: 'blur(22px)',
              boxShadow: '0 14px 40px rgba(6,78,59,0.12), inset 0 1px 0 rgba(246,242,233,0.75)',
            }}
          >
          <p className="text-center text-xs font-bold text-primary-900/80">רוצה לעבור שוב? אני איתך.</p>
          <button
            type="button"
            onClick={onReplay}
            className="w-full py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all hover:scale-[1.01] active:scale-95"
            style={{
              background: 'linear-gradient(145deg, rgba(232,232,237,0.95), rgba(207,208,214,0.65))',
              color: '#065f46',
              border: '1.5px solid rgba(16,185,129,0.35)',
              boxShadow: '0 4px 16px rgba(6,78,59,0.1)',
            }}
          >
            <RotateCcw className="w-4 h-4" />
            <span>שחק שוב את השיעור</span>
          </button>

          {!progress.is_completed ? (
            <button
              type="button"
              onClick={onComplete}
              className="w-full py-4 rounded-2xl font-bold text-lg text-on-dark flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-95"
              style={{ background: 'linear-gradient(135deg, #047857, #10b981)', boxShadow: '0 6px 20px rgba(16,185,129,0.3)' }}
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>סיימתי! סמן כהושלם</span>
            </button>
          ) : (
            <Link
              href="/journey"
              className="w-full py-4 rounded-2xl font-bold text-lg text-on-dark flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-95"
              style={{ background: 'linear-gradient(135deg, #047857, #10b981)', boxShadow: '0 6px 20px rgba(16,185,129,0.3)' }}
            >
              <Sparkles className="w-5 h-5" />
              <span>חזרה למסע</span>
            </Link>
          )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function SummaryGlassSection({
  title,
  subtitle,
  headerGradient,
  icon,
  children,
}: {
  title: string;
  subtitle?: string;
  headerGradient: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="max-w-lg mx-auto w-full min-w-0 rounded-[24px] overflow-hidden"
      style={{
        border: '1px solid rgba(248,251,246,0.58)',
        boxShadow:
          '0 16px 48px rgba(6,78,59,0.13), 0 0 0 1px rgba(246,242,233,0.22) inset',
      }}
    >
      <div
        className="flex items-center gap-3 px-4 py-3.5 sm:px-5 sm:py-4"
        style={{
          background: headerGradient,
          boxShadow: 'inset 0 -1px 0 rgba(0,0,0,0.07)',
        }}
      >
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={{
            background: 'rgba(246,242,233,0.22)',
            border: '1px solid rgba(246,242,233,0.38)',
            boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.4)',
          }}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1 text-start">
          <h3
            className="text-[15px] sm:text-base font-black text-on-dark leading-snug"
            style={{ textShadow: '0 1px 2px rgba(0,0,0,0.14)' }}
          >
            {title}
          </h3>
          {subtitle ? (
            <p className="text-xs sm:text-xs font-semibold text-on-dark/90 mt-1 leading-relaxed">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      <div
        className="px-3.5 py-4 sm:px-4 sm:py-[18px]"
        style={{
          background:
            'linear-gradient(165deg, rgba(248,251,246,0.58) 0%, rgba(246,242,233,0.4) 52%, rgba(246,242,233,0.52) 100%)',
          backdropFilter: 'blur(24px) saturate(1.25)',
          WebkitBackdropFilter: 'blur(24px) saturate(1.25)',
          borderTop: '1px solid rgba(246,242,233,0.62)',
          boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.75)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

type TimelineAccent = 'emerald' | 'amber' | 'sky' | 'teal';

function timelineAccentStyle(accent: TimelineAccent): { gradient: string; shadow: string } {
  switch (accent) {
    case 'emerald':
      return {
        gradient: 'linear-gradient(155deg, #047857 0%, #059669 42%, #34d399 100%)',
        shadow: '0 8px 22px rgba(4,120,87,0.42)',
      };
    case 'amber':
      return {
        gradient: 'linear-gradient(155deg, #c2410c 0%, #ea580c 48%, #fbbf24 100%)',
        shadow: '0 8px 22px rgba(234,88,12,0.38)',
      };
    case 'sky':
      return {
        gradient: 'linear-gradient(155deg, #1e40af 0%, #2563eb 45%, #38bdf8 100%)',
        shadow: '0 8px 22px rgba(37,99,235,0.35)',
      };
    case 'teal':
      return {
        gradient: 'linear-gradient(155deg, #0f766e 0%, #14b8a6 50%, #5eead4 100%)',
        shadow: '0 8px 22px rgba(15,118,110,0.38)',
      };
  }
}

function TimelineStepBadge({ step, accent }: { step: number; accent: TimelineAccent }) {
  const { gradient, shadow } = timelineAccentStyle(accent);
  return (
    <span
      className="relative z-10 flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full text-[19px] font-black tabular-nums tracking-tight text-on-dark"
      style={{
        background: gradient,
        boxShadow: `${shadow}, 0 0 0 3px rgba(207,208,214,0.55)`,
        textShadow: '0 1px 2px rgba(0,0,0,0.18)',
      }}
      aria-hidden
    >
      {step}
    </span>
  );
}

function TimelineRailRow({
  stepNum,
  accent,
  children,
}: {
  stepNum: number;
  accent: TimelineAccent;
  children: ReactNode;
}) {
  return (
    <div dir="rtl" className="flex items-start gap-3 sm:gap-4">
      <div className="flex w-[58px] shrink-0 flex-col items-center pt-1 sm:w-[60px]">
        <TimelineStepBadge step={stepNum} accent={accent} />
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function AccordionSummarySection({
  title,
  subtitle,
  headerGradient,
  icon,
  isOpen,
  onToggle,
  children,
}: {
  title: string;
  subtitle?: string;
  headerGradient: string;
  icon: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const panelUid = useId().replace(/:/g, '');
  const btnId = `acc-h-${panelUid}`;
  const panelId = `acc-p-${panelUid}`;

  return (
    <div
      className="mx-auto w-full max-w-lg min-w-0 overflow-hidden rounded-[24px]"
      style={{
        border: '1px solid rgba(248,251,246,0.58)',
        boxShadow:
          '0 16px 48px rgba(6,78,59,0.13), 0 0 0 1px rgba(246,242,233,0.22) inset',
      }}
    >
      <button
        type="button"
        id={btnId}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex w-full flex-row-reverse items-center justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-4"
        style={{
          background: headerGradient,
          boxShadow: 'inset 0 -1px 0 rgba(0,0,0,0.07)',
        }}
      >
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-on-dark/95 transition-transform duration-200 ${isOpen ? '-rotate-180' : ''}`}
          strokeWidth={2.4}
          aria-hidden
        />
        <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              background: 'rgba(246,242,233,0.22)',
              border: '1px solid rgba(246,242,233,0.38)',
              boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.4)',
            }}
          >
            {icon}
          </div>
          <div className="min-w-0 flex-1 text-start">
            <h3
              className="text-[15px] font-black leading-snug text-on-dark sm:text-base"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.14)' }}
            >
              {title}
            </h3>
            {subtitle ? (
              <p className="mt-1 text-xs font-semibold leading-relaxed text-on-dark/90 sm:text-xs">{subtitle}</p>
            ) : null}
          </div>
        </div>
      </button>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            id={panelId}
            role="region"
            aria-labelledby={btnId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.4, 0, 0.2, 1] as const }}
            className="overflow-hidden"
          >
            <div
              className="px-4 py-5 sm:px-5 sm:py-6 text-[16px] sm:text-[17px] leading-relaxed text-ink-700 antialiased [&_p]:leading-[1.8] [&_li]:leading-relaxed"
              style={{
                fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
                background:
                  'linear-gradient(165deg, rgba(246,242,233,0.78) 0%, rgba(246,242,233,0.92) 40%, rgba(246,242,233,0.45) 100%)',
                backdropFilter: 'blur(24px) saturate(1.25)',
                WebkitBackdropFilter: 'blur(24px) saturate(1.25)',
                borderTop: '1px solid rgba(246,242,233,0.62)',
                boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.85)',
              }}
            >
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function LessonScoreRing({ percent }: { percent: number }) {
  const rid = useId().replace(/:/g, '');
  const gradId = `lessonScoreRingStroke-${rid}`;
  const trackId = `lessonScoreRingTrack-${rid}`;
  const r = 38;
  const c = 2 * Math.PI * r;
  const clamped = Math.min(100, Math.max(0, percent));
  const dashOffset = c - (clamped / 100) * c;

  return (
    <div
      className="relative h-[104px] w-[104px] shrink-0 rounded-full p-[3px]"
      style={{
        background: 'linear-gradient(145deg, #059669 0%, #10b981 55%, #34d399 100%)',
        boxShadow: '0 10px 32px rgba(4,120,87,0.35), inset 0 1px 0 rgba(246,242,233,0.25)',
      }}
    >
      <div className="relative flex h-full w-full items-center justify-center rounded-full bg-primary-950/50 p-1.5">
        <svg width={90} height={90} viewBox="0 0 100 100" className="-rotate-90 shrink-0" aria-hidden>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#6ee7b7" />
              <stop offset="55%" stopColor="#34d399" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
            <linearGradient id={trackId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(246,242,233,0.12)" />
              <stop offset="100%" stopColor="rgba(246,242,233,0.22)" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r={r} fill="none" stroke={`url(#${trackId})`} strokeWidth="8" />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-on-dark">
          <span className="text-2xl font-black leading-none tracking-tight drop-shadow-md">{clamped}%</span>
          <span className="text-xs font-bold text-primary-100 mt-0.5">התקדמות</span>
        </div>
      </div>
    </div>
  );
}

function ResearchItem({ research, isExpanded, onToggle }: { research: Research; isExpanded: boolean; onToggle: () => void }) {
  return (
    <div
      className="rounded-[18px] overflow-hidden border border-on-dark/70 ring-1 ring-primary-900/5"
      style={{
        background:
          'linear-gradient(165deg, rgba(246,242,233,0.62) 0%, rgba(239,246,255,0.48) 40%, rgba(246,242,233,0.45) 100%)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        boxShadow:
          '0 8px 28px rgba(6,78,59,0.08), inset 0 1px 0 rgba(246,242,233,0.85)',
      }}
    >
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-start gap-3 p-3.5 text-start transition-all hover:bg-background-card/25 active:bg-background-card/30"
      >
        <ChevronDown
          className={`w-4 h-4 text-primary-700/50 transition-transform shrink-0 mt-1 ${isExpanded ? 'rotate-180' : ''}`}
        />
        <div className="flex-1 min-w-0 dir-ltr text-left">
          <p
            className="text-[15px] font-bold text-ink-800 leading-snug wrap-break-word wrap-anywhere"
            lang="en"
          >
            {research.title}
          </p>
          <p className="mt-1 text-[13px] text-ink-500 wrap-break-word">
            {research.authors} ({research.year})
          </p>
        </div>
      </button>
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="px-3.5 pb-3.5 pt-0 border-t border-on-dark/40">
              <p className="mb-2 text-[13px] italic text-ink-500 dir-ltr text-left wrap-break-word" lang="en">
                {research.journal}
              </p>
              <p className="mb-2 text-[15px] leading-relaxed text-ink-700 dir-ltr text-left wrap-break-word hyphens-auto" lang="en">
                {research.finding}
              </p>
              {research.url && (
                <a
                  href={research.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-secondary-600 hover:text-secondary-700 font-semibold dir-ltr"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" /> צפה במחקר המלא
                </a>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
