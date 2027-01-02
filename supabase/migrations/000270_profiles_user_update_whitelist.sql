-- 000270: profiles — the end user may update only the columns the app writes with the user's own client.
--
-- Audit 2026-12-11. The policy "Users can update own profile" (000001) allows UPDATE of the user's own row,
-- and authenticated held the table-level UPDATE privilege, so `REVOKE UPDATE (role, is_active)` (000032) did
-- nothing: a signed-in user could PATCH /rest/v1/profiles and set accepted_policy_version,
-- onboarding_completed, health_data_consent_at, parental_consent_at, safety_screening, notify_paused_until,
-- plan, post_sub_retention… (consent, onboarding, safety and billing state the server must own).
--
-- Whitelist = every column written through a user (anon-key + JWT) client in apps/web, found by tracing
-- every `.from('profiles').update(...)` caller (2026-12-11):
--   app/api/v1/profile (full_name, gender, updated_at) · profile/avatar (avatar_url, updated_at)
--   profile/private-field (full_name, current_weight_kg, goal_weight_kg, wake_up_time, sleep_time, updated_at)
--   profile/rhythm (wake_up_time, sleep_time, meal_count, meal_schedule, updated_at)
--   ai/onboarding-chat (gender, main_goal, weakest_time_of_day, main_obstacle, main_obstacle_detail)
--   ai/chat (gender; current_weight_kg via chat-weight-intent) · ai_context (memory, guardian settings,
--   churn feedback, session roll-up, nudge settings, push subscribe, dashboard brief)
--   lib/actions/mark-welcome-seen (almog_welcome_seen_at, dolev_welcome_seen_at) · proxy.ts (last_active_at)
-- Everything else (consent, onboarding completion, plan, retention, notification state, role) is written
-- only with the service-role client or by SECURITY DEFINER functions/triggers, which need no column grant.
-- A column added later is NOT user-writable until it is added here on purpose.

revoke update on table public.profiles from anon, authenticated;
grant update (
  ai_context, almog_welcome_seen_at, avatar_url, current_weight_kg, dolev_welcome_seen_at, full_name, gender,
  goal_weight_kg, last_active_at, main_goal, main_obstacle, main_obstacle_detail, meal_count, meal_schedule,
  sleep_time, updated_at, wake_up_time, weakest_time_of_day
) on table public.profiles to authenticated;

-- Defense in depth: the existing guard trigger (000032) now also refuses server-owned columns whenever the
-- statement runs with an end-user JWT (auth.uid() is not null), whatever grants exist. service_role
-- (auth.uid() is null) is unaffected. role/is_active keep the old rule (admin only).
-- SECURITY DEFINER RPCs called by users (increment_notification_count, touch_last_responded_at, streak
-- trigger) only touch notification_count / last_responded_at / streak_days, which stay allowed here.
create or replace function public.profiles_block_role_self_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if (new.role is distinct from old.role) or (new.is_active is distinct from old.is_active) then
    if not public.is_admin() then
      raise exception using
        errcode = '42501',
        message = 'profiles.role/is_active can only be modified by an administrator';
    end if;
  end if;

  if (new.accepted_policy_version is distinct from old.accepted_policy_version)
     or (new.privacy_accepted_at is distinct from old.privacy_accepted_at)
     or (new.terms_accepted_at is distinct from old.terms_accepted_at)
     or (new.health_data_consent_at is distinct from old.health_data_consent_at)
     or (new.parental_consent_at is distinct from old.parental_consent_at)
     or (new.admin_transcript_access_at is distinct from old.admin_transcript_access_at)
     or (new.onboarding_completed is distinct from old.onboarding_completed)
     or (new.safety_screening is distinct from old.safety_screening)
     or (new.notify_paused_until is distinct from old.notify_paused_until)
     or (new.notify_test_opt_in is distinct from old.notify_test_opt_in)
     or (new.plan is distinct from old.plan)
     or (new.post_sub_retention is distinct from old.post_sub_retention)
     or (new.post_sub_retention_at is distinct from old.post_sub_retention_at)
     or (new.engagement_status is distinct from old.engagement_status)
  then
    raise exception using
      errcode = '42501',
      message = 'profiles: consent, onboarding, safety, notification and plan fields are server-owned';
  end if;

  return new;
end;
$$;

revoke all on function public.profiles_block_role_self_update() from public, anon, authenticated;
grant execute on function public.profiles_block_role_self_update() to service_role;

drop trigger if exists profiles_block_role_self_update on public.profiles;
create trigger profiles_block_role_self_update
  before update on public.profiles
  for each row execute function public.profiles_block_role_self_update();
