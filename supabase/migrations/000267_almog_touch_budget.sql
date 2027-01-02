-- 000267: atomic daily Almog touch budget (product promise: at most 3 user-facing touches a day).
--
-- gateAlmogUserFacingTouch used to count today's notifications and then send (check-then-act): parallel
-- workflows (check-in + habit checkpoint + companion in the same minute) all saw 2/3 and all sent.
-- consume_touch_budget takes one unit under the row lock of (user_id, day). p_floor is what the caller already
-- counted in notifications today, so touches written by paths that bypass the budget still count.
create table if not exists public.almog_touch_budget (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  used integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.almog_touch_budget enable row level security;
revoke all on public.almog_touch_budget from public, anon, authenticated;
grant select, insert, update, delete on public.almog_touch_budget to service_role;
create index if not exists idx_almog_touch_budget_day on public.almog_touch_budget (day);

-- returns the new used count, or null when the budget is exhausted (nothing consumed)
create or replace function public.consume_touch_budget(
  p_user_id uuid,
  p_day date,
  p_max integer default 3,
  p_floor integer default 0
) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_used integer;
begin
  if p_user_id is null or p_day is null or coalesce(p_max, 0) <= 0 then
    return null;
  end if;
  insert into public.almog_touch_budget as b (user_id, day, used)
  select p_user_id, p_day, greatest(coalesce(p_floor, 0), 0) + 1
   where greatest(coalesce(p_floor, 0), 0) < p_max
  on conflict (user_id, day) do update
     set used = greatest(b.used, coalesce(p_floor, 0)) + 1, updated_at = now()
   where greatest(b.used, coalesce(p_floor, 0)) < p_max
  returning b.used into v_used;
  -- old rows are useless after a couple of days
  if v_used is not null and random() < 0.01 then
    delete from public.almog_touch_budget where day < p_day - 7;
  end if;
  return v_used;
end $$;
revoke all on function public.consume_touch_budget(uuid, date, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_touch_budget(uuid, date, integer, integer) to service_role;

-- give one unit back when a consumed touch was not sent after all (dedupe hit, model declined to write)
create or replace function public.release_touch_budget(p_user_id uuid, p_day date)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.almog_touch_budget
     set used = greatest(used - 1, 0), updated_at = now()
   where user_id = p_user_id and day = p_day;
end $$;
revoke all on function public.release_touch_budget(uuid, date) from public, anon, authenticated;
grant execute on function public.release_touch_budget(uuid, date) to service_role;
