-- 000274: first-party signup funnel, aggregate only.
--
-- The cookies page promises no tracking, so nothing here identifies a person:
--   * funnel_daily holds one counter per (day, step) for anonymous page views (landing, register page).
--     No user id, no IP, no user agent, no cookie. Incremented by the proxy (service role) on a real page load.
--   * Everything after sign-up is computed on read from rows that already exist, as cohort counts by sign-up day
--     (Asia/Jerusalem): signed up (auth.users), email verified (email_confirmed_at), onboarding completed
--     (profiles.onboarding_completed), first chat message (ai_interactions role=user), active 7+ days after
--     sign-up (profiles.last_active_at). Only counts leave the function. Staff and synthetic accounts are excluded.

create table if not exists public.funnel_daily (
  day date not null,
  step text not null check (step in ('landing_view', 'register_view')),
  count bigint not null default 0 check (count >= 0),
  primary key (day, step)
);
alter table public.funnel_daily enable row level security;
revoke all on public.funnel_daily from public, anon, authenticated;
grant select, insert, update, delete on public.funnel_daily to service_role;

create or replace function public.funnel_increment(p_step text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.funnel_daily as f (day, step, count)
  values ((now() at time zone 'Asia/Jerusalem')::date, p_step, 1)
  on conflict (day, step) do update set count = f.count + 1;
$$;
revoke all on function public.funnel_increment(text) from public, anon, authenticated;
grant execute on function public.funnel_increment(text) to service_role;

-- Daily rows for the last p_days days (max 180). day7_active is null for cohorts younger than 7 days.
create or replace function public.funnel_report(p_days int default 30)
returns table (
  day date, landing_view bigint, register_view bigint, signed_up bigint, email_verified bigint,
  onboarding_completed bigint, first_chat bigint, day7_active bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select (now() at time zone 'Asia/Jerusalem')::date as today, greatest(1, least(coalesce(p_days, 30), 180)) as n
  ),
  days as (
    select generate_series(b.today - b.n + 1, b.today, interval '1 day')::date as d from bounds b
  ),
  cohort as (
    select u.id, u.email_confirmed_at, u.created_at, (u.created_at at time zone 'Asia/Jerusalem')::date as d
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.created_at >= (select (b.today - b.n)::timestamp at time zone 'Asia/Jerusalem' from bounds b)
      and coalesce(p.role, 'user') = 'user'
      and coalesce(u.raw_app_meta_data ->> 'synthetic', 'false') <> 'true'
  ),
  per_day as (
    select c.d,
      count(*) as signed_up,
      count(*) filter (where c.email_confirmed_at is not null) as email_verified,
      count(*) filter (where p.onboarding_completed) as onboarding_completed,
      count(*) filter (where exists (select 1 from public.ai_interactions a where a.user_id = c.id and a.role = 'user')) as first_chat,
      count(*) filter (where p.last_active_at >= c.created_at + interval '7 days') as day7_active
    from cohort c
    join public.profiles p on p.id = c.id
    group by c.d
  )
  select dd.d,
    coalesce((select f.count from public.funnel_daily f where f.day = dd.d and f.step = 'landing_view'), 0),
    coalesce((select f.count from public.funnel_daily f where f.day = dd.d and f.step = 'register_view'), 0),
    coalesce(pd.signed_up, 0), coalesce(pd.email_verified, 0), coalesce(pd.onboarding_completed, 0),
    coalesce(pd.first_chat, 0),
    case when dd.d <= (select b.today - 7 from bounds b) then coalesce(pd.day7_active, 0) end
  from days dd
  left join per_day pd on pd.d = dd.d
  order by dd.d;
$$;
revoke all on function public.funnel_report(int) from public, anon, authenticated;
grant execute on function public.funnel_report(int) to service_role;
