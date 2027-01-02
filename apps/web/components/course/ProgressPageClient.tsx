'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useProgressLiveRefresh } from '../../lib/journey/use-progress-live-refresh';
import {
  Clock,
  BookOpen,
  Flame,
  CheckCircle2,
  Video,
  Headphones,
  FileText,
  AlignLeft,
  Layers,
  Presentation,
  ListChecks,
  ChevronDown,
  ChevronLeft,
  AlertCircle,
} from 'lucide-react';
import { TaskHistoryStrip } from '../tasks/TaskHistoryStrip';
import { TaskHistoryCalendar } from '../tasks/TaskHistoryCalendar';
import { DayDetailPopup, type DayExecRow } from '../tasks/DayDetailPopup';
import { WeightTrendInsightCard } from './WeightTrendInsightCard';
import { SectionTitle } from '../shared/SectionTitle';
import { SectionTabs } from '@/components/shared/SectionTabs';
import { StatTile } from '@/components/shared/StatTile';
import { RevealList } from '../shared/RevealList';
import { AlmogAvatarChipWithNameTag } from '../journey/AlmogPresence';
import { formatHebrewRelative } from '../../lib/time/hebrew-relative';
import { usePersonalGreeting } from '../../lib/time/usePersonalGreeting';
import {
  progressPageAlmogHeroBody,
  progressPageGreeting,
  progressPartialDaysMessage,
  type ProfileGender,
} from '@/lib/module-api/auth-signup/lib-profile-personalized-copy';
import { hebrewDaysLabel } from '../../lib/text/hebrew-plural';

interface CourseStatItem {
  id: string;
  title: string;
  thumbnail: string | null;
  total: number;
  completed: number;
  progress: number;
}

interface ActivityItem {
  lesson_id: string;
  lesson_title: string;
  lesson_type: string;
  completed_at: string;
}

interface TaskHistoryDay {
  d: string;
  c: number;
  t: number;
  /** דיווחי "ניסיתי ונכשלתי" באותו יום — לצביעה בסגול */
  a?: number;
}

interface ProgressPageClientProps {
  /** weight tracking is opt-in: shown only to users who entered weight (habits lead the page) */
  showWeight?: boolean;
  userId: string;
  firstName?: string;
  gender?: ProfileGender;
  totalCompleted: number;
  totalEnrolled: number;
  totalTimeMinutes: number;
  currentStreak: number;
  courseStats: CourseStatItem[];
  recentActivity: ActivityItem[];
  journeyStepsTotal: number;
  journeyStepsCompleted: number;
  journeyTasksAccepted: number;
  journeyTasksReportedDone: number;
  journeyHabitChecks: number;
  taskHistoryDays?: TaskHistoryDay[];
  /** פירוט ביצועים לפי יום — ל-Popup בלחיצה על עיגול */
  taskHistoryByDay?: Record<string, DayExecRow[]>;
}

const lessonTypeIcon: Record<string, React.ElementType> = {
  video: Video,
  audio: Headphones,
  pdf: FileText,
  text: AlignLeft,
  mixed: Layers,
  presentation: Presentation,
};

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};
const item = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: 'easeOut' as const } },
};

/** קישור קטן מתחת לכותרת אזור */
function SectionLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="member-well inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-4 text-sm font-bold text-secondary-900"
    >
      {children}
      <ChevronLeft className="h-4 w-4" aria-hidden />
    </Link>
  );
}

function ProgressTrack({
  value,
  delay = 0,
  tone = 'primary',
}: {
  value: number;
  delay?: number;
  tone?: 'primary' | 'amber';
}) {
  const fill =
    tone === 'amber'
      ? 'linear-gradient(90deg, #d97706, #f59e0b)'
      : 'linear-gradient(90deg, #0f766e, #14b8a6)';

  return (
    <div className="h-2 rounded-full bg-primary-950/12 overflow-hidden">
      <motion.div
        className="h-full rounded-full"
        style={{ background: fill }}
        initial={{ width: 0 }}
        animate={{ width: `${value}%` }}
        transition={{ duration: 0.65, ease: 'easeOut' as const, delay }}
      />
    </div>
  );
}

function jerusalemTodayKey(): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatTime(minutes: number): string {
  if (minutes < 60) return `${minutes} דק'`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}ש' ${m}ד'` : `${h} שעות`;
}

export function ProgressPageClient({
  showWeight = false,
  userId,
  firstName = 'חבר',
  gender = null,
  totalCompleted,
  totalEnrolled,
  totalTimeMinutes,
  currentStreak,
  courseStats,
  recentActivity,
  journeyStepsTotal,
  journeyStepsCompleted,
  journeyTasksAccepted,
  journeyTasksReportedDone,
  journeyHabitChecks,
  taskHistoryDays,
  taskHistoryByDay = {},
}: ProgressPageClientProps) {
  const router = useRouter();
  const [popupDateKey, setPopupDateKey] = useState<string | null>(null);
  const todayKey = jerusalemTodayKey();
  const greeting = usePersonalGreeting();
  const heroSeed = useMemo(
    () => new Date().getDate() + currentStreak + totalCompleted,
    [currentStreak, totalCompleted]
  );
  const almogHeroBody = progressPageAlmogHeroBody(gender, firstName, heroSeed);

  useProgressLiveRefresh(userId, () => router.refresh());

  const journeyPct =
    journeyStepsTotal > 0 ? Math.round((journeyStepsCompleted / journeyStepsTotal) * 100) : 0;
  const taskFollowPct =
    journeyTasksAccepted > 0 ? Math.round((journeyTasksReportedDone / journeyTasksAccepted) * 100) : 0;

  const historyDays = taskHistoryDays ?? [];
  const activeDaysCount = historyDays.filter((d) => d.t > 0 && d.c >= d.t).length;
  const partialDaysCount = historyDays.filter((d) => d.t > 0 && d.c > 0 && d.c < d.t).length;
  const showDailySection = historyDays.length > 0;
  const partialDaysMessage = progressPartialDaysMessage(partialDaysCount);

  const stats = [
    {
      label: 'פרקים הושלמו',
      value: String(totalCompleted),
      icon: CheckCircle2,
      iconBg: 'rgba(20,184,166,0.12)',
      iconColor: '#0f766e',
    },
    {
      label: 'מדריכים פעילים',
      value: String(totalEnrolled),
      icon: BookOpen,
      iconBg: 'rgba(99,102,241,0.10)',
      iconColor: '#6366f1',
    },
    {
      label: 'זמן למידה',
      value: formatTime(totalTimeMinutes),
      icon: Clock,
      iconBg: 'rgba(139,92,246,0.10)',
      iconColor: '#7c3aed',
    },
    {
      label: 'רצף ימים',
      value: hebrewDaysLabel(currentStreak),
      icon: Flame,
      iconBg: 'rgba(249,115,22,0.10)',
      iconColor: '#ea580c',
    },
  ];

  return (
    <div className="min-h-full" dir="rtl">
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="member-hero isolate -mt-16 relative overflow-hidden pt-16"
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

        <div className="relative z-10 mx-auto max-w-136 px-4 pb-14 pt-5">
          <div className="flex items-start gap-3">
            <div className="shrink-0">
              <AlmogAvatarChipWithNameTag size={92} nameTagVariant="prominent" />
            </div>
            <div className="min-w-0 flex-1 text-start">
              <p
                className="font-display text-sm font-bold text-on-dark leading-tight"
              >
                {progressPageGreeting(firstName)}
              </p>
              {greeting.occasionGreeting ? (
                <p
                  className="mt-1 text-xs font-bold leading-relaxed"
                  style={{
                    color:
                      greeting.tone === 'festive'
                        ? '#FFD97D'
                        : greeting.tone === 'solemn'
                          ? 'rgba(246,242,233,0.78)'
                          : 'rgba(246,242,233,0.92)',
                    fontStyle: greeting.tone === 'solemn' ? 'italic' : 'normal',
                  }}
                >
                  {greeting.occasionGreeting}
                </p>
              ) : (
                <p className="mt-1 text-xs font-semibold text-on-dark/80">
                  {greeting.timeGreeting.replace(/,$/, '')}
                </p>
              )}
              <h1
                className="mt-2 font-display text-2xl font-black text-on-dark tracking-tight"
              >
                ההתקדמות שלי
              </h1>
              <p
                className="mt-1.5 text-sm font-medium leading-relaxed text-on-dark"
              >
                {almogHeroBody}
              </p>
            </div>
          </div>
        </div>
      </motion.header>

      <div className="member-sheet relative z-3 -mt-7 rounded-t-[28px] border-t border-on-dark/50 px-4 pb-10 pt-4">
        <div className="mx-auto max-w-lg space-y-6">
        <SectionTabs
          label="אזורי ההתקדמות"
          tabs={[
            {
              id: 'overview',
              label: 'מבט כללי',
              panel: (
                <>
        <section>
          <SectionTitle title="במבט אחד" subtitle="המספרים שלך עד היום" />
          <motion.div
            variants={container}
            initial="hidden"
            animate="show"
            className="grid grid-cols-2 gap-3"
          >
            {stats.map((s) => (
              <motion.div
                key={s.label}
                variants={item}
              >
                <StatTile icon={s.icon} iconBg={s.iconBg} iconColor={s.iconColor} value={s.value} label={s.label} />
              </motion.div>
            ))}
          </motion.div>
        </section>

        <section>
          <SectionTitle
            title="המסע שלי"
            subtitle={`${journeyStepsCompleted} מתוך ${journeyStepsTotal || 0} צעדים, ${journeyTasksReportedDone} מתוך ${journeyTasksAccepted || 0} משימות שדווחו`}
            action={<SectionLink href="/journey">למסע</SectionLink>}
          />

          <motion.section
            variants={item}
            initial="hidden"
            animate="show"
            className="crystal-surface rounded-[22px] p-4"
          >
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex justify-between text-sm font-semibold text-ink-soft">
                  <span className="tabular-nums text-ink">{journeyPct}%</span>
                  <span>התקדמות במסע</span>
                </div>
                <ProgressTrack value={journeyPct} />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-sm font-semibold text-ink-soft">
                  <span className="tabular-nums text-ink">{taskFollowPct}%</span>
                  <span className="inline-flex items-center gap-1">
                    <ListChecks className="h-3.5 w-3.5 text-accent-600" />
                    ביצוע משימות שאישרת
                  </span>
                </div>
                <ProgressTrack value={taskFollowPct} delay={0.08} tone="amber" />
              </div>
            </div>

            {journeyHabitChecks > 0 ? (
              <p className="mt-4 text-xs font-medium text-ink-faint text-right">
                סימוני הרגלים: {journeyHabitChecks}
              </p>
            ) : null}
          </motion.section>
        </section>

        {showDailySection ? (
          <section>
            <SectionTitle
              title="מעקב יומי"
              subtitle={`${activeDaysCount} ימים מלאים ב-30 הימים האחרונים`}
              action={<SectionLink href="/progress/history">היסטוריה מפורטת</SectionLink>}
            />

            <motion.section
              variants={item}
              initial="hidden"
              animate="show"
              className="crystal-surface rounded-[22px] p-4"
            >
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-start text-sm font-bold text-ink-soft">
                    השבוע האחרון
                  </p>
                  <TaskHistoryStrip
                    days={historyDays.slice(-7)}
                    todayKey={todayKey}
                    activeKey={popupDateKey}
                    onSelect={setPopupDateKey}
                  />
                </div>

                <details className="group member-well rounded-2xl">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-bold text-primary-900 [&::-webkit-details-marker]:hidden">
                    <span>חודש לאחור</span>
                    <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="px-3 pb-3">
                    <TaskHistoryCalendar
                      days={historyDays.slice(-28)}
                      todayKey={todayKey}
                      activeKey={popupDateKey}
                      onSelect={setPopupDateKey}
                    />
                  </div>
                </details>

                <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 pt-1 text-xs font-medium text-ink-faint">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-secondary-500" />
                    הושלם
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-accent-500" />
                    חלקי
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-iris-500" />
                    ניסיתי
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-secondary-300" />
                    פתוח
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-coral-300" />
                    פספוס
                  </span>
                </div>

                {partialDaysCount > 0 ? (
                  <div
                    className="progress-partial-info-box flex items-start gap-2.5 rounded-2xl px-4 py-3 text-right"
                    role="note"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent-800"
                      strokeWidth={2.4}
                      aria-hidden
                    />
                    <p className="text-sm font-semibold leading-relaxed text-accent-900">
                      {partialDaysMessage}
                    </p>
                  </div>
                ) : null}
              </div>
            </motion.section>
          </section>
        ) : (
          <section>
            <SectionTitle title="מעקב יומי" subtitle="ציר זמן מפורט לפי תאריך ושעה" />
            <motion.section
              variants={item}
              initial="hidden"
              animate="show"
              className="crystal-surface flex flex-wrap items-center justify-between gap-3 rounded-[22px] p-4"
            >
              <SectionLink href="/progress/history">פתיחה</SectionLink>
              <div className="min-w-0 text-right">
                <p className="text-sm font-black text-ink">היסטוריית משימות</p>
                <p className="mt-0.5 text-xs text-ink-faint">הביצוע שלך יופיע כאן</p>
              </div>
            </motion.section>
          </section>
        )}
                </>
              ),
            },
            ...(showWeight
              ? [
                  {
                    id: 'weight',
                    label: 'משקל',
                    panel: (
          <section>
            <SectionTitle title="מעקב משקל" subtitle="לא חובה, רק למי שבחר לעקוב" />
            <WeightTrendInsightCard />
          </section>
                    ),
                  },
                ]
              : []),
            ...(courseStats.length > 0 || recentActivity.length > 0
              ? [
                  {
                    id: 'guides',
                    label: 'מדריכים',
                    panel: (
                      <>
        {courseStats.length > 0 && (
          <section>
            <SectionTitle title="מדריכים" subtitle="ההתקדמות בכל מדריך" />
            <RevealList limit={3} noun="מדריכים">
              {courseStats.map((course) => (
                <div key={course.id}>
                  <Link
                    href={`/guides/${course.id}`}
                    className="crystal-surface flex items-center gap-3 rounded-[22px] p-4 transition hover:opacity-95"
                  >
                    <div className="h-11 w-11 flex-shrink-0 overflow-hidden rounded-xl border border-forest-950/4 bg-forest-950/4">
                      {course.thumbnail ? (
                        <Image
                          src={course.thumbnail}
                          alt={course.title}
                          width={44}
                          height={44}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <BookOpen className="h-5 w-5 text-ink-faint" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 text-right">
                      <p className="mb-2 line-clamp-1 text-sm font-bold text-ink">{course.title}</p>
                      <ProgressTrack value={course.progress} />
                      <div className="mt-1.5 flex items-center justify-between text-xs font-medium text-ink-faint">
                        <span className="tabular-nums text-ink">{course.progress}%</span>
                        <span>
                          {course.completed}/{course.total} פרקים
                        </span>
                      </div>
                    </div>
                  </Link>
                </div>
              ))}
            </RevealList>
          </section>
        )}

        {recentActivity.length > 0 && (
          <section>
            <SectionTitle title="פעילות אחרונה" subtitle="מה הושלם לאחרונה" />
            <RevealList limit={3} noun="פעולות">
              {recentActivity.map((a, idx) => {
                const IconComp = lessonTypeIcon[a.lesson_type] ?? AlignLeft;
                return (
                  <div key={`${a.lesson_id}-${idx}`}>
                    <Link
                      href={`/lessons/${a.lesson_id}`}
                      className="crystal-surface flex items-center gap-3 rounded-[22px] p-4 transition hover:opacity-95"
                    >
                      <IconComp className="h-4 w-4 flex-shrink-0 text-ink-faint" />
                      <div className="min-w-0 flex-1 text-start">
                        <p className="line-clamp-1 text-sm font-semibold text-ink">{a.lesson_title}</p>
                        <p className="mt-0.5 text-xs text-ink-faint">
                          הושלם · {formatHebrewRelative(a.completed_at)}
                        </p>
                      </div>
                      <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-secondary-600" />
                    </Link>
                  </div>
                );
              })}
            </RevealList>
          </section>
        )}
                      </>
                    ),
                  },
                ]
              : []),
          ]}
        />

        {totalCompleted === 0 && courseStats.length === 0 && (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="crystal-surface rounded-[22px] px-4 py-10 text-center"
          >
            <div className="mb-3 flex justify-center">
              <AlmogAvatarChipWithNameTag size={64} />
            </div>
            <h3 className="mb-2 font-display text-lg font-black text-ink">
              כאן יופיע הסיכום שלך
            </h3>
            <p className="mx-auto mb-6 max-w-xs text-sm leading-relaxed text-ink-faint">
              אחרי הפרק הראשון או הצעד הראשון במסע, הנתונים יתעדכנו כאן לבד.
            </p>
            <Link
              href="/home"
              className="inline-flex items-center justify-center rounded-2xl px-6 py-3 font-bold text-on-dark member-hero"
            >
              למדריכים
            </Link>
          </motion.div>
        )}
        </div>
      </div>

      <DayDetailPopup
        open={Boolean(popupDateKey)}
        dateKey={popupDateKey}
        todayKey={todayKey}
        rows={popupDateKey ? (taskHistoryByDay[popupDateKey] ?? []) : []}
        onClose={() => setPopupDateKey(null)}
      />
    </div>
  );
}
