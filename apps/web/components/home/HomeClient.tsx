'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { BookOpen, ListChecks, Route } from 'lucide-react';
import { SectionHeader } from '@/components/ui';
import { SosButton } from '@/lib/module-api/agent/components-ai-SosButton';
import { SosCheckIn } from '@/lib/module-api/agent/components-ai-SosCheckIn';
import { SosMemoryCard, type SosContextPayload } from '@/lib/module-api/agent/components-ai-SosMemoryCard';
import { buildAlmogGreeting, type GreetingTaskState } from '@/lib/module-api/agent/lib-ai-almog-greeting';
import type { DailyStepView } from '@/lib/module-api/agent/lib-ai-daily-step-core';
import type { PartOfDay } from '@/lib/module-api/agent/lib-ai-momentum-psychology';
import type { OnboardingGender } from '@/lib/module-api/auth-signup/lib-onboarding-types';
import { useActionHub } from '@/lib/module-api/journey/components-action-hub-ActionHubProvider';
import { useProgressReport } from '@/lib/module-api/journey/components-progress-report-ProgressReportProvider';
import type { PendingTaskTodayRow } from '@/lib/module-api/journey/lib-journey-journey-report-parse';
import type { UserScheduleProfile } from '@/lib/module-api/journey/lib-journey-pick-next-task-for-now';
import { hasAnyTakenTasks, type AlmogTodayRow, type UserTaskSnapshotCounts } from '@/lib/module-api/journey/lib-tasks-user-task-ssot';
import { dispatchOpenAlmogChatWithPrefill, dispatchOpenAlmogChatWithTaskReport } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import { fetchUserTaskSnapshot, invalidateUserTaskSnapshotCache } from '../../lib/client/user-task-snapshot';
import { hebrewActiveGuidesLabel } from '../../lib/text/hebrew-plural';
import { DailyStepCard } from './DailyStepCard';
import { DashboardBriefCard } from './DashboardBriefCard';
import { HomeGreeting } from './HomeGreeting';
import { HomeRow } from './HomeRow';
import { ProgramOrchestratorGate } from './ProgramOrchestratorGate';
import { QuickAccessGrid } from './QuickAccessGrid';
import { TodayTasksPopup } from './TodayTasksPopup';

export type HomeStats = { activeCoursesCount: number; avgProgress: number; totalLessonsCompleted: number };

interface HomeClientProps {
  firstName: string;
  gender?: OnboardingGender | '';
  stats: HomeStats;
  /** the light of the page follows the hour; decided on the server so it never flashes */
  daypart: PartOfDay;
  /** 0 = Sunday, Israel time */
  weekday: number;
  simplifiedDashboard?: boolean;
  dailyStep?: DailyStepView | null;
  /** RSC: "אלמוג שם לב" */
  insights?: ReactNode;
  /** RSC: SOS memory fetched with the page (no client round-trip) */
  sosInitial?: SosContextPayload | null;
}

type Tasks = { counts: UserTaskSnapshotCounts; journey: PendingTaskTodayRow[]; almog: AlmogTodayRow[]; schedule: UserScheduleProfile };

const list = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } };
const item = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] as const } } };

export function HomeClient({ firstName, gender = '', stats, daypart, weekday, simplifiedDashboard = false, dailyStep = null, insights, sosInitial = null }: HomeClientProps) {
  const router = useRouter();
  const progressReport = useProgressReport();
  const actionHub = useActionHub();
  const [tasks, setTasks] = useState<Tasks | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [tasksPopupOpen, setTasksPopupOpen] = useState(false);

  const loadTasks = useCallback(async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    const json = await fetchUserTaskSnapshot({ signal: controller.signal }).catch(() => null);
    window.clearTimeout(timer);
    setLoadError(!json?.counts);
    if (json?.counts) {
      setTasks({ counts: json.counts, journey: json.journey_today ?? [], almog: json.almog_open ?? [], schedule: (json.user_schedule as UserScheduleProfile | undefined) ?? {} });
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  /** after any completion: fresh counts (not the 4s cache) and a fresh daily step from the server */
  const refresh = useCallback(() => {
    invalidateUserTaskSnapshotCache();
    void loadTasks();
    router.refresh();
  }, [loadTasks, router]);

  const day = tasks?.counts.unified;
  const taken = tasks ? hasAnyTakenTasks(tasks.counts) : false;
  const done = day?.doneToday ?? 0;
  const pending = day?.pendingToday ?? 0;
  const due = day?.dueToday ?? 0;

  const line = useMemo(() => {
    if (!tasks && !loadError) return null;
    const taskState: GreetingTaskState = !taken ? 'fresh' : pending > 0 ? 'pending' : due > 0 ? 'done' : 'fresh';
    return buildAlmogGreeting({ taskState, pendingCount: pending, doneCount: done, topStreak: dailyStep?.topStreak });
  }, [tasks, loadError, taken, pending, done, due, dailyStep?.topStreak]);

  const openJourney = useMemo(() => (tasks?.journey ?? []).filter((t) => !t.done), [tasks]);
  const focusTasks = useMemo(
    () => openJourney.map((t) => ({ id: t.id, title: t.title, emoji: t.emoji, stepTitle: t.stepTitle, stepId: t.stepId, pendingSlots: t.pendingSlots })),
    [openJourney]
  );
  const stepTarget = dailyStep?.target;
  const stepSlot = stepTarget?.type === 'journey' ? openJourney.find((t) => t.id === stepTarget.taskId && t.stepId === stepTarget.stepId)?.pendingSlots[0] : undefined;

  const tasksLine = loadError
    ? 'הרשימה לא נטענה. לחיצה תנסה שוב.'
    : !tasks
      ? 'בודק מה פתוח היום'
      : !taken
        ? 'עוד לא בחרת משימות. אפשר להתחיל מאחת.'
        : pending === 1
          ? 'אחת פתוחה להיום'
          : pending > 0
            ? `${pending} פתוחות להיום`
            : due > 0
              ? 'הכול בוצע להיום'
              : 'אין משימה להיום';

  return (
    <div
      className="home-scene -mt-16 min-h-dvh pt-16"
      data-daypart={daypart}
      data-ssot-due-today={due}
      data-ssot-almog-active={tasks?.counts.almog.active ?? ''}
      data-ssot-unified-active={day?.active ?? ''}
      data-ssot-unified-rejected={day?.rejected ?? ''}
    >
      <HomeGreeting firstName={firstName} line={line} done={done} total={due} onOpenTasks={() => setTasksPopupOpen(true)} />

      <motion.div variants={list} initial="hidden" animate="show" className="mx-auto max-w-lg space-y-3 px-4 pb-8">
        <ProgramOrchestratorGate onAccepted={refresh} />

        {dailyStep ? (
          <motion.div variants={item}>
            <DailyStepCard step={dailyStep} weekday={weekday} pendingSlot={stepSlot} onChanged={refresh} />
          </motion.div>
        ) : null}

        <motion.div variants={item} className="space-y-3">
          <SosCheckIn events={sosInitial?.recent_events ?? []} />
          <SosButton firstName={firstName} gender={gender} focusTasks={focusTasks} memory={sosInitial?.memory ?? []} onChanged={refresh} />
        </motion.div>

        <motion.div variants={item}>
          <HomeRow icon={ListChecks} accent="var(--hs-teal)" title="המשימות שלי" onClick={() => (loadError ? refresh() : setTasksPopupOpen(true))}>
            {tasksLine}
          </HomeRow>
        </motion.div>

        {!simplifiedDashboard ? (
          <motion.div variants={item} className="space-y-3">
            <DashboardBriefCard onOpenTasks={() => actionHub.open()} />
            {insights}
          </motion.div>
        ) : null}

        <motion.div variants={item}>
          <SosMemoryCard initial={sosInitial} />
        </motion.div>

        <motion.div variants={item} className="space-y-3 pt-4">
          <SectionHeader title="להמשיך מכאן" />
          {!simplifiedDashboard && stats.activeCoursesCount > 0 ? (
            <HomeRow icon={BookOpen} accent="var(--hs-amber)" title={hebrewActiveGuidesLabel(stats.activeCoursesCount)} href="/guides">
              {stats.totalLessonsCompleted > 0 ? `${stats.totalLessonsCompleted === 1 ? 'פרק אחד מאחוריך' : `${stats.totalLessonsCompleted} פרקים מאחוריך`}, ${stats.avgProgress}% בממוצע` : 'הפרק הראשון מחכה'}
            </HomeRow>
          ) : stats.activeCoursesCount === 0 ? (
            <HomeRow icon={Route} accent="var(--hs-amber)" title="הצעד הראשון במסע" href="/journey">
              המדריכים נפתחים לך לאורך הדרך
            </HomeRow>
          ) : null}
          <QuickAccessGrid
            simplifiedDashboard={simplifiedDashboard}
            onOpenTasks={() => setTasksPopupOpen(true)}
          />
        </motion.div>
      </motion.div>

      {tasksPopupOpen ? (
        <TodayTasksPopup
          tasks={tasks?.journey ?? []}
          almogTasks={tasks?.almog ?? []}
          doneCount={done}
          pendingCount={pending}
          userSchedule={tasks?.schedule}
          onClose={() => setTasksPopupOpen(false)}
          onReport={() => {
            setTasksPopupOpen(false);
            progressReport.open('task_execution');
          }}
          onChanged={refresh}
          onOpenChat={(prefill, hint) => (hint ? dispatchOpenAlmogChatWithTaskReport(prefill, hint) : dispatchOpenAlmogChatWithPrefill(prefill))}
        />
      ) : null}
    </div>
  );
}
