import { decMeasurementResult, decProfileResult } from '@/lib/crypto/pii-fields';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '../../../lib/supabase/server';
import { ProfilePageClient } from '../../../components/profile/ProfilePageClient';
import { resolveDisplayWeightKg } from '../../../lib/profile/profile-field-ssot';
import { splitGuideEnrollments, type GuideCourseRow, type GuideEnrollmentRow } from '@/lib/module-api/journey/lib-guides-access';
import { CurrentPlanCard } from '@/lib/module-api/billing/components-billing-CurrentPlanCard';
import { isDemoAccessActiveForUser } from '../../../lib/demo-access/server';

export const metadata: Metadata = {
  title: 'הפרופיל שלי',
  description: 'נהל את הפרופיל האישי שלך ב-NuraWell',
};

export default async function ProfilePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: rawProfile } = await supabase
    .from('profiles')
    .select(
      'id, full_name, role, avatar_url, created_at, streak_days, onboarding_completed, goal_weight_kg, current_weight_kg, height_cm, activity_level, gender, wake_up_time, sleep_time, meal_count, meal_schedule, main_goal, main_obstacle, main_obstacle_detail, weakest_time_of_day, plan'
    )
    .eq('id', user.id)
    .single().then(decProfileResult(user.id));

  const profile = rawProfile as {
    id: string;
    full_name: string | null;
    role: string;
    avatar_url: string | null;
    created_at: string;
    streak_days: number | null;
    onboarding_completed: boolean | null;
    goal_weight_kg: number | null;
    current_weight_kg: number | null;
    height_cm: number | null;
    activity_level: string | null;
    gender: 'male' | 'female' | null;
    wake_up_time: string | null;
    sleep_time: string | null;
    meal_count: number | null;
    meal_schedule: Array<{ time?: string }> | null;
    main_goal: string | null;
    main_obstacle: string | null;
    main_obstacle_detail: string | null;
    weakest_time_of_day: string | null;
  } | null;

  const mealTimes = Array.isArray(profile?.meal_schedule)
    ? profile.meal_schedule.map((m) => String(m.time ?? '').slice(0, 5)).filter(Boolean)
    : [];

  const [{ data: rawStats }, { data: rawEnrollments }, { data: latestMeasurement }] =
    await Promise.all([
      supabase
        .from('lesson_progress')
        .select('lesson_id, is_completed')
        .eq('user_id', user.id),
      supabase
        .from('enrollments')
        .select('course_id, is_active, access_type, trial_ends_at, course:courses(is_published, unlock_at)')
        .eq('user_id', user.id)
        .eq('is_active', true),
      supabase
        .from('user_measurements')
        .select('weight_kg')
        .eq('user_id', user.id)
        .order('measured_at', { ascending: false })
        .limit(1)
        .maybeSingle().then(decMeasurementResult(user.id)),
    ]);

  const stats = rawStats as { lesson_id: string; is_completed: boolean }[] | null;
  const totalCompleted = (stats || []).filter(s => s.is_completed).length;
  const enrolledCount = splitGuideEnrollments<GuideCourseRow, GuideEnrollmentRow & { course: GuideCourseRow | GuideCourseRow[] | null }>(
    rawEnrollments as (GuideEnrollmentRow & { course: GuideCourseRow | GuideCourseRow[] | null })[] | null
  ).open.length;

  const latestKg =
    typeof (latestMeasurement as { weight_kg?: number } | null)?.weight_kg === 'number'
      ? (latestMeasurement as { weight_kg: number }).weight_kg
      : null;
  const displayWeightKg = resolveDisplayWeightKg(profile?.current_weight_kg, latestKg);

  const profileForClient =
    profile == null
      ? null
      : {
          ...profile,
          current_weight_kg: displayWeightKg,
        };

  const isDemoAccess = await isDemoAccessActiveForUser(user.id);

  return (
    <ProfilePageClient
      profile={profileForClient}
      email={user.email ?? ''}
      totalCompleted={totalCompleted}
      enrolledCount={enrolledCount}
      isDemoAccess={isDemoAccess}
      rhythm={{
        wake_up_time: profile?.wake_up_time ? String(profile.wake_up_time).slice(0, 5) : null,
        sleep_time: profile?.sleep_time ? String(profile.sleep_time).slice(0, 5) : null,
        meal_count: typeof profile?.meal_count === 'number' ? profile.meal_count : mealTimes.length,
        meal_times: mealTimes,
      }}
      planCard={<CurrentPlanCard userId={user.id} appMetadata={user.app_metadata ?? null} />}
    />
  );
}
