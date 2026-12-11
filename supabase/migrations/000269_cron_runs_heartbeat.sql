-- 000269: cron heartbeat + least-recently-touched helper for the proactive jobs.
--
-- 1) cron_runs: every authorized run of a scheduled job writes one row (lib/notifications/cron-heartbeat.ts).
--    The QStash schedules live outside the repo; when one is deleted/paused or its URL breaks, the job just
--    stops and nobody notices. cron_jobs_overdue lists jobs with no run in more than 2x their interval.
--    Rows hold job names, timings and numeric counts only (no user data).
create table if not exists public.cron_runs (
  id bigint generated always as identity primary key,
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean not null default false,
  status integer,
  duration_ms integer,
  counts jsonb not null default '{}'::jsonb
);
alter table public.cron_runs enable row level security;
revoke all on public.cron_runs from public, anon, authenticated;
grant select, insert, delete on public.cron_runs to service_role;
create index if not exists idx_cron_runs_job_started on public.cron_runs (job, started_at desc);

create or replace function public.record_cron_run(
  p_job text,
  p_started_at timestamptz,
  p_ok boolean,
  p_status integer,
  p_duration_ms integer,
  p_counts jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cron_runs (job, started_at, finished_at, ok, status, duration_ms, counts)
  values (left(p_job, 120), coalesce(p_started_at, now()), now(), coalesce(p_ok, false), p_status, p_duration_ms,
          case when jsonb_typeof(p_counts) = 'object' then p_counts else '{}'::jsonb end);
  -- keep ~60 days of history
  if random() < 0.02 then
    delete from public.cron_runs where started_at < now() - interval '60 days';
  end if;
end $$;
revoke all on function public.record_cron_run(text, timestamptz, boolean, integer, integer, jsonb) from public, anon, authenticated;
grant execute on function public.record_cron_run(text, timestamptz, boolean, integer, integer, jsonb) to service_role;

-- p_expected: {"<job>": <interval minutes>, ...}. Returns the jobs whose last run (any outcome) is older than
-- 2x their interval or that never ran, plus whether the last run succeeded.
create or replace function public.cron_jobs_overdue(p_expected jsonb, p_now timestamptz default now())
returns table (job text, interval_minutes integer, last_started_at timestamptz, last_ok boolean, minutes_since integer)
language sql stable security definer set search_path = '' as $$
  select e.key as job,
         e.value::integer as interval_minutes,
         l.started_at as last_started_at,
         l.ok as last_ok,
         case when l.started_at is null then null
              else floor(extract(epoch from (p_now - l.started_at)) / 60)::integer end as minutes_since
    from jsonb_each_text(coalesce(p_expected, '{}'::jsonb)) e
    left join lateral (
      select r.started_at, r.ok
        from public.cron_runs r
       where r.job = e.key
       order by r.started_at desc
       limit 1
    ) l on true
   where l.started_at is null
      or l.started_at < p_now - make_interval(mins => 2 * e.value::integer)
   order by e.key
$$;
revoke all on function public.cron_jobs_overdue(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.cron_jobs_overdue(jsonb, timestamptz) to service_role;

-- 2) last Almog touch per user, for fair (least-recently-touched first) ordering of the master batches.
create or replace function public.last_ai_touch_by_user(p_user_ids uuid[])
returns table (user_id uuid, last_touch_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select u.id as user_id,
         (select max(n.created_at) from public.notifications n
           where n.user_id = u.id and n.type = 'ai_message') as last_touch_at
    from unnest(coalesce(p_user_ids, '{}'::uuid[])) as u(id)
$$;
revoke all on function public.last_ai_touch_by_user(uuid[]) from public, anon, authenticated;
grant execute on function public.last_ai_touch_by_user(uuid[]) to service_role;
