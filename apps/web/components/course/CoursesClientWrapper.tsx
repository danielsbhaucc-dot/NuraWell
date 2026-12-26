'use client';

import { motion } from 'framer-motion';
import { GraduationCap } from 'lucide-react';
import { AlmogScreenCoach } from '@/lib/module-api/agent/components-ai-AlmogScreenCoach';
import { CourseCard } from '../shared/CourseCard';
import type { CourseWithProgress, UserStats } from '../../lib/types/course';
import {
  guidesAlmogCoachBody,
  guidesAlmogCoachTitle,
  guidesContinueBanner,
  guidesPageGreeting,
  guidesPageSubtitle,
  guidesPageTitle,
  type ProfileGender,
} from '@/lib/module-api/auth-signup/lib-profile-personalized-copy';
import { hebrewActiveGuidesLabel } from '../../lib/text/hebrew-plural';
import { MemberPage, MemberPageHeader } from '@/components/shared/MemberPage';
import { LeafDivider, SectionTitle } from '@/components/shared/SectionTitle';
import { RevealList } from '@/components/shared/RevealList';

interface CoursesClientWrapperProps {
  enrolledCourses: CourseWithProgress[];
  availableCourses: CourseWithProgress[];
  stats: UserStats;
  firstName?: string;
  gender?: ProfileGender;
  almogNote?: string | null;
  nextPickTitle?: string | null;
}

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
};
const item = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: 0.38, ease: 'easeOut' as const } },
};

export function CoursesClientWrapper({
  enrolledCourses,
  availableCourses,
  stats,
  firstName = 'חבר',
  gender = null,
  almogNote = null,
  nextPickTitle = null,
}: CoursesClientWrapperProps) {
  const isEmpty = enrolledCourses.length === 0 && availableCourses.length === 0;
  const totalSegments = enrolledCourses.length > 0 ? Math.max(enrolledCourses.length, 6) : 6;
  const continueBanner = guidesContinueBanner(gender);
  const coachPrompt = nextPickTitle
    ? `תעזור לי להמשיך ב"${nextPickTitle}" או לבחור מדריך אחר שמתאים לי עכשיו.`
    : 'תעזור לי לבחור באיזה מדריך או פרק להמשיך עכשיו לפי ההתקדמות שלי.';

  return (
    <MemberPage>
        <MemberPageHeader title={guidesPageTitle()} subtitle={`${guidesPageGreeting(firstName)} ${guidesPageSubtitle(gender)}`} icon={<GraduationCap className="h-6 w-6" />} />

        {enrolledCourses.length > 0 && (
          <section>
          <SectionTitle title="איפה עצרנו" subtitle="ההתקדמות שלך בכל המדריכים" />
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.05 }}
            className="crystal-surface flex gap-3 items-center p-4 rounded-[22px]"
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
              <span style={{ fontSize: '24px', fontWeight: 900, color: '#f6f2e9', lineHeight: 1 }}>
                {stats.avgProgress}
              </span>
              <span style={{ fontSize: '12px', color: '#f6f2e9', fontWeight: 700 }}>%</span>
            </div>
            <div style={{ flex: 1 }}>
              <p
                style={{
                  fontSize: '16px',
                  fontWeight: 800,
                  color: 'var(--color-ink)',
                  fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
                }}
              >
                {hebrewActiveGuidesLabel(stats.activeCoursesCount)}
              </p>
              <p style={{ fontSize: '14px', color: 'var(--color-ink-soft)', margin: '2px 0 8px' }}>
                {stats.totalLessonsCompleted} פרקים הושלמו
              </p>
              <div className="flex gap-1">
                {Array.from({ length: totalSegments }).map((_, i) => {
                  const course = enrolledCourses[i];
                  const isDone = course && course.progress === 100;
                  const isActive = course && course.progress > 0 && course.progress < 100;
                  return (
                    <div
                      key={i}
                      style={{
                        height: '6px',
                        flex: 1,
                        borderRadius: '10px',
                        background: isDone
                          ? 'linear-gradient(90deg, #14b8a6, #5eead4)'
                          : isActive
                            ? 'linear-gradient(90deg, #047857, #34d399)'
                            : 'rgba(11,74,92,0.16)',
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </motion.div>
          </section>
        )}

        <LeafDivider />

        <div>
          <AlmogScreenCoach
            title={guidesAlmogCoachTitle(firstName)}
            body={guidesAlmogCoachBody(gender, firstName, almogNote)}
            prompt={coachPrompt}
            cta={gender === 'female' ? 'בחרי איתי המשך' : gender === 'male' ? 'בחר איתי המשך' : 'בואו נבחר יחד המשך'}
            tone="amber"
          />
        </div>

        {enrolledCourses.length > 0 && <LeafDivider />}

        {enrolledCourses.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="crystal-surface flex items-center gap-3 p-4 rounded-[22px]"
          >
            <div
              className="flex-shrink-0 flex flex-col items-center justify-center"
              style={{
                width: '58px',
                height: '58px',
                background: 'linear-gradient(145deg, #F5A623, #FBBF24)',
                borderRadius: '16px',
                boxShadow: '0 4px 14px rgba(245,166,35,0.45)',
              }}
            >
              <span style={{ fontSize: '20px', fontWeight: 900, color: '#451a03', lineHeight: 1 }}>
                {enrolledCourses.length}
              </span>
              <span style={{ fontSize: '12px', color: '#451a03', fontWeight: 700 }}>מדריכים</span>
            </div>
            <div>
              <p
                style={{
                  fontSize: '16px',
                  fontWeight: 800,
                  color: '#78350F',
                  fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
                }}
              >
                {continueBanner.title}
              </p>
              <p style={{ fontSize: '14px', color: '#92400e', marginTop: '2px' }}>{continueBanner.subtitle}</p>
            </div>
          </motion.div>
        )}

        {enrolledCourses.length > 0 && (
          <section>
            <SectionTitle title="בלמידה" subtitle="המדריכים שכבר פתוחים אצלך" />
            <RevealList limit={4} noun="מדריכים">
              {enrolledCourses.map((course, i) => (
                <div key={course.id}>
                  <CourseCard course={course} progress={course.progress} isEnrolled={true} accentIndex={i} />
                </div>
              ))}
            </RevealList>
          </section>
        )}

        {availableCourses.length > 0 && (
          <section>
            <SectionTitle title="מדריכים נוספים" subtitle="אפשר להתחיל בכל זמן" />
            <RevealList limit={4} noun="מדריכים">
              {availableCourses.map((course, i) => (
                <div key={course.id}>
                  <CourseCard course={course} progress={0} isEnrolled={false} accentIndex={enrolledCourses.length + i} />
                </div>
              ))}
            </RevealList>
          </section>
        )}

        {isEmpty && (
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.2 }}
            className="text-center py-20"
          >
            <div className="relative w-24 h-24 mx-auto mb-6">
              <div
                className="absolute inset-0 rounded-3xl"
                style={{
                  background: 'linear-gradient(145deg, #047857, #10b981)',
                  boxShadow: '0 8px 32px rgba(4,120,87,0.25)',
                }}
              />
              <div className="absolute inset-0 flex items-center justify-center">
                <GraduationCap className="w-10 h-10 text-on-dark" />
              </div>
            </div>
            <h3
              className="text-2xl font-black mb-2"
              style={{ color: 'var(--color-ink)', fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
            >
              אין מדריכים עדיין
            </h3>
            <p className="text-sm max-w-[220px] mx-auto leading-relaxed" style={{ color: 'var(--color-ink-faint)' }}>
              המנהל יפתח עבורך גישה למדריכים בקרוב
            </p>
          </motion.div>
        )}
    </MemberPage>
  );
}
