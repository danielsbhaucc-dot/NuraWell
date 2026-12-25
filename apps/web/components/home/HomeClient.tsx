'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ChevronLeft,
  GraduationCap,
  Sparkles,
} from 'lucide-react';
import { AlmogHeroHeader } from './DolevHeroHeader';
import { DashboardBriefCard } from './DashboardBriefCard';
import { ProgramOrchestratorGate } from './ProgramOrchestratorGate';
import { QuickAccessGrid } from './QuickAccessGrid';
import { DailyStepCard } from './DailyStepCard';
import { HomeSectionDivider } from './HomeSectionDivider';
import { TodayTasksPopup } from './TodayTasksPopup';
import { SosButton } from '@/lib/module-api/agent/components-ai-SosButton';
import { SosMemoryCard, type SosContextPayload } from '@/lib/module-api/agent/components-ai-SosMemoryCard';
import { buildAlmogGreeting, type GreetingTaskState } from '@/lib/module-api/agent/lib-ai-almog-greeting';
import {
  type PendingTaskTodayRow,
} from '@/lib/module-api/journey/lib-journey-journey-report-parse';
import { dispatchOpenAlmogChatWithPrefill, dispatchOpenAlmogChatWithTaskReport } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import { buildTaskReportHintFromPendingRow } from '@/lib/module-api/agent/lib-ai-task-report-hint';
import { useProgressReport } from '@/lib/module-api/journey/components-progress-report-ProgressReportProvider';
import { useActionHub } from '@/lib/module-api/journey/components-action-hub-ActionHubProvider';
import {
  pickNextTaskForNow,
  type UserScheduleProfile,
} from '@/lib/module-api/journey/lib-journey-pick-next-task-for-now';
import type { DailyStepView } from '@/lib/module-api/agent/lib-ai-daily-step-core';
import { fetchUserTaskSnapshot, invalidateUserTaskSnapshotCache } from '../../lib/client/user-task-snapshot';
import {
  hasAnyTakenTasks,
  type AlmogTodayRow,
  type UserTaskSnapshotCounts,
} from '@/lib/module-api/journey/lib-tasks-user-task-ssot';

import { hebrewActiveGuidesLabel } from '../../lib/text/hebrew-plural';

export type HomeStats = {
  activeCoursesCount: number;
  avgProgress: number;
  totalLessonsCompleted: number;
};

interface HomeClientProps {
  firstName: string;
  stats: HomeStats;
  simplifiedDashboard?: boolean;
  /** 0 = Sunday, Israel time */
  weekday: number;
  /** "צעד קטן להיום", chosen on the server from the live plan */
  dailyStep?: DailyStepView | null;
  /** RSC: "אלמוג שם לב" */
  insights?: React.ReactNode;
  /** RSC — SOS memory fetched server-side with the page (no client round-trip). */
  sosInitial?: SosContextPayload | null;
}

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.07, delayChildren: 0.05 } },
};
const item = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: 'easeOut' as const } },
};

export function HomeClient({
  firstName,
  stats,
  simplifiedDashboard = false,
  weekday,
  dailyStep = null,
  insights,
  sosInitial = null,
}: HomeClientProps) {
  const router = useRouter();
  const progressReport = useProgressReport();
  const actionHub = useActionHub();
  const [taskLoading, setTaskLoading] = useState(true);
  const [tasksPopupOpen, setTasksPopupOpen] = useState(false);
  const [todayTasks, setTodayTasks] = useState<PendingTaskTodayRow[]>([]);
  const [almogOpen, setAlmogOpen] = useState<AlmogTodayRow[]>([]);
  const [userSchedule, setUserSchedule] = useState<UserScheduleProfile | undefined>(undefined);
  const [snapshotCounts, setSnapshotCounts] = useState<UserTaskSnapshotCounts | null>(null);
  const [taskCounts, setTaskCounts] = useState({
    accepted: 0,
    done: 0,
    pending: 0,
    dueToday: 0,
  });
  const [taskLoadError, setTaskLoadError] = useState(false);

  const refreshTasks = useCallback(async () => {
    setTaskLoading(true);
    setTaskLoadError(false);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const json = await fetchUserTaskSnapshot({ signal: controller.signal });
      if (!json?.counts) {
        setTaskLoadError(true);
        return;
      }
      const { unified, journey, almog } = json.counts;
      setSnapshotCounts(json.counts);
      setTaskCounts({
        accepted: journey.accepted + almog.active,
        done: unified.doneToday,
        pending: unified.pendingToday,
        dueToday: unified.dueToday,
      });
      setTodayTasks(json.journey_today ?? []);
      setAlmogOpen(json.almog_open ?? []);
      setUserSchedule((json.user_schedule as UserScheduleProfile | undefined) ?? {});
    } catch {
      setTaskLoadError(true);
    } finally {
      window.clearTimeout(timeoutId);
      setTaskLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTasks();
  }, [refreshTasks]);

  /** after any completion: fresh counts (not the 4s cache) and a fresh daily step from the server */
  const refreshAll = useCallback(() => {
    invalidateUserTaskSnapshotCache();
    void refreshTasks();
    router.refresh();
  }, [refreshTasks, router]);

  const focusTasks = useMemo(
    () =>
      todayTasks
        .filter((t) => !t.done)
        .map((t) => ({ id: t.id, title: t.title, emoji: t.emoji, stepTitle: t.stepTitle, stepId: t.stepId, pendingSlots: t.pendingSlots })),
    [todayTasks]
  );
  const stepTarget = dailyStep?.target;
  const stepSlot =
    stepTarget?.type === 'journey'
      ? focusTasks.find((t) => t.id === stepTarget.taskId && t.stepId === stepTarget.stepId)?.pendingSlots[0]
      : undefined;

  const nextTask = useMemo(
    () => pickNextTaskForNow(todayTasks, userSchedule ?? {}),
    [todayTasks, userSchedule]
  );

  const greeting = useMemo(() => {
    const taken = snapshotCounts ? hasAnyTakenTasks(snapshotCounts) : taskCounts.accepted > 0;
    const taskState: GreetingTaskState = taskLoading
      ? 'loading'
      : !taken
        ? 'fresh'
        : taskCounts.pending > 0
          ? 'pending'
          : 'done';

    const pendingTasks = nextTask
      ? [
          {
            title: nextTask.title,
            emoji: nextTask.emoji,
            slotLabel: nextTask.timeHint,
          },
        ]
      : [
          ...todayTasks.filter((t) => !t.done).map((t) => ({ title: t.title, emoji: t.emoji })),
          ...almogOpen.map((t) => ({ title: t.title, emoji: '🌿' })),
        ];

    return buildAlmogGreeting({
      // the step card already tells the streak when it is about one
      topStreak: dailyStep?.kind === 'streak' ? 0 : dailyStep?.topStreak,
      firstName,
      taskState,
      pendingCount: taskCounts.pending,
      doneCount: taskCounts.done,
      dueToday: taskCounts.dueToday,
      pendingTasks,
    });
  }, [taskCounts, taskLoading, firstName, todayTasks, nextTask, almogOpen, snapshotCounts, dailyStep]);

  const bubbleContent = useMemo(() => {
    return (
      <>
        {greeting.lead}
        {greeting.featuredTask ? (
          <FeaturedTaskChip
            title={greeting.featuredTask.title}
            emoji={greeting.featuredTask.emoji}
            slotLabel={greeting.featuredTask.slotLabel}
          />
        ) : null}
        {greeting.highlight ? (
          <>
            <br />
            <span
              style={{
                display: 'inline-block',
                marginTop: greeting.featuredTask ? '6px' : '0',
                marginBottom: '4px',
                fontSize: '13px',
                fontWeight: 600,
                color: 'rgba(246,242,233,0.88)',
                lineHeight: 1.5,
              }}
            >
              {greeting.highlight}
            </span>
          </>
        ) : null}
      </>
    );
  }, [greeting]);

  const chatCta = useMemo(() => {
    if (!greeting.chatPrefill || !greeting.chatCtaLabel) return undefined;
    const firstPending = nextTask
      ? todayTasks.find((t) => t.id === nextTask.taskId && !t.done)
      : todayTasks.find((t) => !t.done);
    return {
      label: greeting.chatCtaLabel,
      prefill: greeting.chatPrefill,
      hint: firstPending
        ? buildTaskReportHintFromPendingRow(firstPending, 'home_hero')
        : undefined,
    };
  }, [greeting, todayTasks, nextTask]);

  const taskProgress = useMemo(() => {
    if (!greeting.showProgress || !greeting.progressTotal) return undefined;
    return {
      done: greeting.progressDone ?? 0,
      total: greeting.progressTotal,
    };
  }, [greeting]);

  const taskPreview = useMemo(
    () =>
      nextTask
        ? { title: nextTask.title, hint: nextTask.timeHint, emoji: nextTask.emoji }
        : null,
    [nextTask]
  );

  return (
    <div
      data-ssot-due-today={taskCounts.dueToday}
      data-ssot-almog-active={snapshotCounts?.almog.active ?? ''}
      data-ssot-unified-active={snapshotCounts?.unified.active ?? ''}
      data-ssot-unified-rejected={snapshotCounts?.unified.rejected ?? ''}
    >
      <h1 className="sr-only">בית</h1>
      <div
        className="-mt-16 relative overflow-hidden pt-16"
        style={{
          background:
            'linear-gradient(155deg, #0b4a5c 0%, #0a7177 32%, #0d9488 64%, #10a583 86%, #2fc492 100%)',
          boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.2)',
          isolation: 'isolate',
        }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-2/3"
          style={{
            background: 'linear-gradient(180deg, rgba(246,242,233,0.22) 0%, rgba(246,242,233,0) 100%)',
          }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-s-16 -top-12 h-48 w-48 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(246,242,233,0.28), transparent 68%)' }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute -bottom-10 -inset-e-16 h-56 w-56 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(45,212,191,0.45), transparent 70%)' }}
        />
        <div className="relative z-10 px-5 pb-8 pt-3">
          <AlmogHeroHeader
            firstName={firstName}
            bubbleContent={bubbleContent}
            mentorTag={greeting.mentorTag}
            contentLoading={taskLoading}
            chatCta={chatCta}
            taskProgress={taskProgress}
            taskBadge={{
              pending: taskCounts.pending,
              done: taskCounts.done,
              accepted: taskCounts.accepted,
              dueToday: taskCounts.dueToday,
              // the featured task is already in the bubble — badge shows counts only (was a duplicate)
              previewTitle: null,
              previewHint: null,
              previewEmoji: null,
              loading: taskLoading,
            }}
            onTaskBadgeClick={() => setTasksPopupOpen(true)}
          />
        </div>
      </div>

      <div
        className="home-sheet relative z-3 -mt-7 min-h-[55vh] rounded-t-[28px] border-t border-on-dark/50 px-4 pb-6 pt-6"
      >
        <motion.div variants={container} initial="hidden" animate="show" className="mx-auto max-w-lg space-y-3">
          <ProgramOrchestratorGate onAccepted={refreshAll} />

          <div className="space-y-3">
          <HomeSectionDivider title="היום שלך" subtitle="משימות ומה שמחכה לך היום" />

          {dailyStep ? (
            <motion.div variants={item} className="home-part">
              <DailyStepCard step={dailyStep} weekday={weekday} pendingSlot={stepSlot} onChanged={refreshAll} />
            </motion.div>
          ) : null}

          {/* משימות */}
          <motion.div variants={item} className="home-part">
            <button
              type="button"
              onClick={() => setTasksPopupOpen(true)}
              className="w-full text-start"
            >
              <motion.div
                dir="rtl"
                className="glass-surface-home relative flex flex-row-reverse gap-3.5 items-center p-4"
                style={{ borderRadius: '22px' }}
              >
                <div
                  className="flex-shrink-0 flex flex-col items-center justify-center"
                  style={{
                    width: '58px',
                    height: '58px',
                    background: 'linear-gradient(145deg, #047857, #10b981)',
                    borderRadius: '18px',
                    boxShadow: '0 4px 12px rgba(4,120,87,0.2)',
                  }}
                >
                  <span style={{ fontSize: '22px', fontWeight: 900, color: '#f6f2e9', lineHeight: 1 }}>
                    {taskLoading ? '…' : taskCounts.done}
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--color-on-dark)', fontWeight: 600 }}>
                    מתוך{' '}
                    {taskLoading
                      ? '…'
                      : taskCounts.dueToday > 0
                        ? taskCounts.dueToday
                        : taskCounts.accepted > 0
                          ? taskCounts.accepted
                          : 0}
                  </span>
                </div>
                <div className="relative text-start" style={{ flex: 1 }}>
                  <p
                    style={{
                      fontSize: '15px',
                      fontWeight: 800,
                      color: '#022c22',
                      fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
                    }}
                  >
                    המשימות שלי
                  </p>
                  <p style={{ fontSize: '14px', color: 'var(--color-ink-soft)', margin: '2px 0 8px' }}>
                    {taskLoading
                      ? 'רגע, טוען…'
                      : taskLoadError
                        ? 'לא הצלחנו לטעון משימות, נסו שוב בעוד רגע'
                        : !(snapshotCounts && hasAnyTakenTasks(snapshotCounts))
                          ? 'עוד לא לקחנו משימות, בואו נתחיל ביחד'
                          : taskCounts.dueToday === 0
                            ? 'אין משימה פתוחה להיום, מחר נמשיך 🌱'
                            : taskCounts.pending === 1
                              ? 'משימה אחת מחכה לך היום'
                              : taskCounts.pending > 0
                              ? `${taskCounts.pending} משימות מחכות לך היום`
                              : 'סיימת את כל מה שלהיום! גאה בך'}
                  </p>
                  {(taskCounts.dueToday > 0 || taskCounts.accepted > 0) && (
                    <div className="flex gap-1">
                      {Array.from({
                        length: Math.min(taskCounts.dueToday || taskCounts.accepted, 8),
                      }).map((_, i) => (
                        <div
                          key={i}
                          style={{
                            height: '6px',
                            flex: 1,
                            borderRadius: '10px',
                            background:
                              i < taskCounts.done
                                ? 'linear-gradient(90deg, #14b8a6, #5eead4)'
                                : 'rgba(6,78,59,0.12)',
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
                <ChevronLeft className="relative w-5 h-5 text-primary-800/45 shrink-0" aria-hidden />
              </motion.div>
            </button>
          </motion.div>

          {insights ? <motion.div variants={item} className="home-part">{insights}</motion.div> : null}

          {!simplifiedDashboard && (
            <motion.div variants={item} className="home-part">
              <DashboardBriefCard onOpenTasks={() => actionHub.open()} firstName={firstName} />
            </motion.div>
          )}

          </div>

          <div className="space-y-3">
          <HomeSectionDivider title="רגע קשה?" subtitle="אלמוג כאן, בלי שיפוט" />
          <motion.div variants={item} className="home-part">
            <SosButton
              firstName={firstName}
              focusTasks={focusTasks}
              onChanged={refreshAll}
            />
          </motion.div>

          <motion.div variants={item} className="home-part">
            <SosMemoryCard initial={sosInitial} />
          </motion.div>
          </div>

          <div className="space-y-3">
          <HomeSectionDivider title="עוד בשבילך" subtitle="מדריכים וקיצורי דרך" />

          {/* מדריכים — מוסתר במצב רגשי רגיש (מטריקות מורכבות) */}
          {!simplifiedDashboard && stats.activeCoursesCount > 0 && (
            <motion.div variants={item} className="home-part">
              <Link href="/guides" prefetch className="block">
                <div
                  className="glass-surface flex gap-3.5 items-center p-4"
                  style={{
                    borderRadius: '22px',
                  }}
                >
                  <div
                    className="flex-shrink-0 flex flex-col items-center justify-center"
                    style={{
                      width: '50px',
                      height: '50px',
                      background: 'linear-gradient(145deg, #F5A623, #FBBF24)',
                      borderRadius: '16px',
                      boxShadow: '0 4px 14px rgba(245,166,35,0.45)',
                    }}
                  >
                    <span style={{ fontSize: '18px', fontWeight: 900, color: '#f6f2e9', lineHeight: 1 }}>
                      {stats.avgProgress}%
                    </span>
                  </div>
                  <div>
                    <p
                      style={{
                        fontSize: '14px',
                        fontWeight: 800,
                        color: '#78350F',
                        fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
                      }}
                    >
                      {hebrewActiveGuidesLabel(stats.activeCoursesCount)}
                    </p>
                    <p style={{ fontSize: '14px', color: 'var(--color-accent-800)', marginTop: '2px' }}>
                      כבר סיימת {stats.totalLessonsCompleted} פרקים, ממשיכים?
                    </p>
                  </div>
                  <ChevronLeft className="w-5 h-5 text-accent-800/35 shrink-0 ms-auto" aria-hidden />
                </div>
              </Link>
            </motion.div>
          )}

          <motion.div variants={item} className="home-part">
            <QuickAccessGrid
              simplifiedDashboard={simplifiedDashboard}
              onOpenTasks={() => setTasksPopupOpen(true)}
            />
          </motion.div>
          </div>

          {stats.activeCoursesCount === 0 && (
            <motion.div variants={item} className="text-center py-10">
              <div className="relative w-20 h-20 mx-auto mb-5">
                <div
                  className="absolute inset-0 rounded-3xl"
                  style={{
                    background: 'linear-gradient(145deg, #047857, #10b981)',
                    boxShadow: '0 8px 32px rgba(4,120,87,0.25)',
                  }}
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <GraduationCap className="w-9 h-9 text-on-dark" />
                </div>
              </div>
              <h3
                className="text-xl font-black mb-2"
                style={{ color: '#1A1730', fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
              >
                בואו נתחיל את המסע
              </h3>
              <p className="text-sm max-w-[240px] mx-auto leading-relaxed mb-4" style={{ color: 'var(--color-ink-faint)' }}>
                קופצים למסע, ואני אפתח לך את המדריכים ברגע שהם מוכנים בשבילך
              </p>
              <Link
                href="/journey"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-on-dark"
                style={{ background: 'linear-gradient(145deg, #047857, #10b981)' }}
              >
                <Sparkles className="w-4 h-4" />
                למסע שלי
              </Link>
            </motion.div>
          )}
        </motion.div>
      </div>

      {tasksPopupOpen ? (
        <TodayTasksPopup
          open={tasksPopupOpen}
          firstName={firstName}
          tasks={todayTasks}
          almogTasks={almogOpen}
          doneCount={taskCounts.done}
          pendingCount={taskCounts.pending}
          userSchedule={userSchedule}
          onClose={() => setTasksPopupOpen(false)}
          onMarkDone={() => {
            setTasksPopupOpen(false);
            progressReport.open('task_execution');
          }}
          onAlmogMarked={refreshAll}
          onOpenChat={(prefill, hint) => {
            if (hint) dispatchOpenAlmogChatWithTaskReport(prefill, hint);
            else dispatchOpenAlmogChatWithPrefill(prefill);
          }}
        />
      ) : null}
    </div>
  );
}

/** תגית משימה מודרנית בתוך בועת אלמוג */
export function FeaturedTaskChip({
  title,
  emoji,
  slotLabel,
}: {
  title: string;
  emoji?: string;
  slotLabel?: string;
}) {
  return (
    <span
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '8px',
        marginTop: '8px',
        padding: '8px 10px',
        borderRadius: '12px',
        background: 'linear-gradient(135deg, rgba(255,217,125,0.22), rgba(246,242,233,0.1))',
        border: '1px solid rgba(255,217,125,0.35)',
        boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.2)',
      }}
    >
      {emoji ? (
        <span style={{ fontSize: '16px', lineHeight: 1.2, flexShrink: 0 }} aria-hidden>
          {emoji}
        </span>
      ) : null}
      <span style={{ minWidth: 0, flex: 1 }}>
        <span
          style={{
            display: 'block',
            fontSize: '13px',
            fontWeight: 800,
            color: '#f6f2e9',
            lineHeight: 1.4,
            wordBreak: 'break-word',
          }}
        >
          {title}
        </span>
        {slotLabel ? (
          <span
            style={{
              display: 'inline-block',
              marginTop: '3px',
              fontSize: '10px',
              fontWeight: 700,
              color: 'rgba(246,242,233,0.78)',
              background: 'rgba(246,242,233,0.12)',
              borderRadius: '999px',
              padding: '2px 8px',
            }}
          >
            {slotLabel}
          </span>
        ) : null}
      </span>
    </span>
  );
}
