-- 000279: measurement for the churn / re-engagement layer (CHURN_REENGAGEMENT_SPEC §9).
--
-- notifications.metadata (which move / passive kind was sent) is sealed (enc:v2), so SQL cannot read it.
-- This migration adds two code-only logs and a report over them:
--   1. churn_touch_log: one row per re-engagement send (move:<move> or passive:<kind>), written by the senders;
--   2. engagement_status_log: one row per engagement_status change (written by updateEngagementStatuses);
--   3. churn_measurement(p_days): per touch, how many sends were followed by real activity (a chat message by
--      the user or a completed task) within 3 and 7 days, plus the spec's KPIs (reactivation, exit survey).
-- Only codes and counts leave the function: no message text, no user ids. Staff and synthetic accounts
-- (AI testers, e2e) are excluded, as in funnel_report (000274).

create table if not exists public.churn_touch_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  touch text not null constraint churn_touch_log_touch_chk check (touch ~ '^(move|passive):[a-z_]{1,40}$'),
  days_inactive integer constraint churn_touch_log_days_chk check (days_inactive is null or days_inactive >= 0),
  notification_id uuid references public.notifications (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_churn_touch_log_created on public.churn_touch_log (created_at desc);
create index if not exists idx_churn_touch_log_user on public.churn_touch_log (user_id, created_at desc);
create index if not exists idx_churn_touch_log_notification on public.churn_touch_log (notification_id);

comment on table public.churn_touch_log is
  'Re-engagement sends as codes (churn measurement, spec §9). No message text. service_role only.';

revoke all on public.churn_touch_log from public, anon, authenticated;
grant select, insert, delete on public.churn_touch_log to service_role;
alter table public.churn_touch_log enable row level security;
-- No policies: reached only through the server with service_role.

create table if not exists public.engagement_status_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  from_status text constraint engagement_status_log_from_chk
    check (from_status is null or from_status in ('active', 'slipping', 'at_risk', 'dormant', 'churned')),
  to_status text not null constraint engagement_status_log_to_chk
    check (to_status in ('active', 'slipping', 'at_risk', 'dormant', 'churned')),
  days_inactive integer constraint engagement_status_log_days_chk check (days_inactive is null or days_inactive >= 0),
  last_move text constraint engagement_status_log_move_chk check (last_move is null or last_move ~ '^[a-z_]{1,40}$'),
  created_at timestamptz not null default now()
);

create index if not exists idx_engagement_status_log_user on public.engagement_status_log (user_id, created_at desc);
create index if not exists idx_engagement_status_log_to on public.engagement_status_log (to_status, created_at desc);

comment on table public.engagement_status_log is
  'engagement_status transitions (churn measurement, spec §9). Codes only. service_role only.';

revoke all on public.engagement_status_log from public, anon, authenticated;
grant select, insert, delete on public.engagement_status_log to service_role;
alter table public.engagement_status_log enable row level security;
-- No policies: reached only through the server with service_role.

create or replace function public.churn_measurement(p_days integer default 60)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(7, least(coalesce(p_days, 60), 365));
  v_since timestamptz := now() - make_interval(days => v_days);
  v_by_touch jsonb;
  v_reactivation jsonb;
  v_survey jsonb;
  v_status jsonb;
begin
  -- 1. every re-engagement send in the window and whether real activity followed it
  with real_users as (
    select p.id
    from public.profiles p
    join auth.users u on u.id = p.id
    where coalesce(p.role, 'user') = 'user'
      and coalesce(u.raw_app_meta_data ->> 'synthetic', 'false') <> 'true'
  ),
  sends as (
    select t.user_id, t.created_at, t.touch
    from public.churn_touch_log t
    join real_users ru on ru.id = t.user_id
    where t.created_at >= v_since
  ),
  scored as (
    select
      s.touch,
      s.created_at as sent_at,
      s.created_at <= now() - interval '3 days' as matured_3d,
      s.created_at <= now() - interval '7 days' as matured_7d,
      least(
        (select min(a.created_at) from public.ai_interactions a
          where a.user_id = s.user_id and a.role = 'user'
            and a.created_at > s.created_at and a.created_at <= s.created_at + interval '7 days'),
        (select min(e.completed_at) from public.journey_task_executions e
          where e.user_id = s.user_id
            and e.completed_at > s.created_at and e.completed_at <= s.created_at + interval '7 days')
      ) as returned_at
    from sends s
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.sent desc, t.touch), '[]'::jsonb)
  into v_by_touch
  from (
    select
      touch,
      count(*) as sent,
      count(*) filter (where matured_3d) as matured_3d,
      count(*) filter (where matured_3d and returned_at <= sent_at + interval '3 days') as returned_3d,
      count(*) filter (where matured_7d) as matured_7d,
      count(*) filter (where matured_7d and returned_at is not null) as returned_7d
    from scored
    group by touch
  ) t;

  -- 2. reactivation (spec §9.1): users who left 'active' for an inactive status, and how many came back
  with real_users as (
    select p.id
    from public.profiles p
    join auth.users u on u.id = p.id
    where coalesce(p.role, 'user') = 'user'
      and coalesce(u.raw_app_meta_data ->> 'synthetic', 'false') <> 'true'
  ),
  left_active as (
    select distinct on (l.user_id) l.user_id, l.to_status, l.created_at
    from public.engagement_status_log l
    join real_users ru on ru.id = l.user_id
    where l.created_at >= v_since and l.to_status in ('at_risk', 'dormant', 'churned')
    order by l.user_id, l.created_at
  ),
  came_back as (
    select la.user_id, la.to_status, la.created_at as left_at,
      (select min(r.created_at) from public.engagement_status_log r
        where r.user_id = la.user_id and r.to_status = 'active' and r.created_at > la.created_at) as back_at
    from left_active la
  )
  select jsonb_build_object(
    'went_inactive', (select count(*) from came_back),
    'reactivated', (select count(back_at) from came_back),
    'reactivated_7d', (select count(*) from came_back where back_at <= left_at + interval '7 days'),
    'by_status', coalesce((
      select jsonb_object_agg(to_status, jsonb_build_object('went', went, 'back', back))
      from (select to_status, count(*) as went, count(back_at) as back from came_back group by to_status) s
    ), '{}'::jsonb)
  )
  into v_reactivation;

  -- 3. exit survey response rate
  with real_users as (
    select p.id
    from public.profiles p
    join auth.users u on u.id = p.id
    where coalesce(p.role, 'user') = 'user'
      and coalesce(u.raw_app_meta_data ->> 'synthetic', 'false') <> 'true'
  )
  select jsonb_build_object(
    'sent', (select count(*) from public.churn_touch_log t join real_users ru on ru.id = t.user_id
              where t.created_at >= v_since and t.touch = 'move:breakup_survey'),
    'answered', (select count(*) from public.churn_feedback f join real_users ru on ru.id = f.user_id
                  where f.created_at >= v_since),
    'by_reason', coalesce((
      select jsonb_object_agg(r.reason, r.c)
      from (select f.reason, count(*) as c from public.churn_feedback f join real_users ru on ru.id = f.user_id
            where f.created_at >= v_since group by f.reason) r
    ), '{}'::jsonb)
  )
  into v_survey;

  -- 4. where everyone stands now
  with real_users as (
    select p.id
    from public.profiles p
    join auth.users u on u.id = p.id
    where coalesce(p.role, 'user') = 'user'
      and coalesce(u.raw_app_meta_data ->> 'synthetic', 'false') <> 'true'
  )
  select coalesce(jsonb_object_agg(s.k, s.c), '{}'::jsonb)
  into v_status
  from (
    select coalesce(p.engagement_status, 'unknown') as k, count(*) as c
    from public.profiles p join real_users ru on ru.id = p.id
    group by 1
  ) s;

  return jsonb_build_object(
    'days', v_days,
    'generated_at', now(),
    'by_touch', v_by_touch,
    'reactivation', v_reactivation,
    'survey', v_survey,
    'status_now', v_status
  );
end;
$$;

revoke all on function public.churn_measurement(integer) from public, anon, authenticated;
grant execute on function public.churn_measurement(integer) to service_role;
