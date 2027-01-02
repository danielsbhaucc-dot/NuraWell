-- 000276: server-side plan entitlements for Almog chat (apps/web/lib/billing/entitlements.ts).
--
-- Limits come from the unified plan catalog (apps/web/lib/billing/catalog.ts): a daily message cap per Israeli
-- calendar day and a monthly AI spend cap (measured cost in ai_usage_events). Enforcement is switched in the app
-- (BILLING_ENFORCE); with it off these functions are never called.
--
-- chat_entitlement_consume checks the spend cap, then takes one message from today's counter under the row lock
-- of (user_id, day): parallel requests cannot both take the last message (no count-then-act, no scan of the
-- encrypted chat rows). p_day / p_month_start are computed by the caller in Asia/Jerusalem.

create table if not exists public.ai_chat_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  messages integer not null default 0 check (messages >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.ai_chat_daily_usage enable row level security;
revoke all on public.ai_chat_daily_usage from public, anon, authenticated;
grant select, insert, update, delete on public.ai_chat_daily_usage to service_role;

-- allowed=false → nothing consumed; reason 'spend_cap' | 'daily_limit'. p_daily_limit null = no daily cap,
-- p_budget_usd null = no spend cap.
create or replace function public.chat_entitlement_consume(
  p_user uuid,
  p_day date,
  p_daily_limit integer,
  p_month_start timestamptz,
  p_budget_usd numeric
) returns table (allowed boolean, reason text, used integer, spend_usd numeric)
language plpgsql security definer set search_path = '' as $$
declare
  v_spend numeric := 0;
  v_used integer;
begin
  if p_user is null or p_day is null then
    raise exception 'chat_entitlement_consume: p_user and p_day are required';
  end if;
  if p_budget_usd is not null then
    select coalesce(sum(e.cost_usd), 0) into v_spend
      from public.ai_usage_events e
     where e.user_id = p_user and e.created_at >= coalesce(p_month_start, date_trunc('month', now()));
    if v_spend >= p_budget_usd then
      select coalesce(max(d.messages), 0) into v_used from public.ai_chat_daily_usage d where d.user_id = p_user and d.day = p_day;
      return query select false, 'spend_cap'::text, v_used, v_spend;
      return;
    end if;
  end if;
  if p_daily_limit is not null and p_daily_limit <= 0 then
    return query select false, 'daily_limit'::text, 0, v_spend;
    return;
  end if;
  insert into public.ai_chat_daily_usage as d (user_id, day, messages)
  values (p_user, p_day, 1)
  on conflict (user_id, day) do update
     set messages = d.messages + 1, updated_at = now()
   where p_daily_limit is null or d.messages < p_daily_limit
  returning d.messages into v_used;
  if v_used is null then
    select coalesce(max(d.messages), 0) into v_used from public.ai_chat_daily_usage d where d.user_id = p_user and d.day = p_day;
    return query select false, 'daily_limit'::text, v_used, v_spend;
    return;
  end if;
  -- first message of the day: drop this user's counters older than ~5 weeks (tiny, PK-indexed)
  if v_used = 1 then
    delete from public.ai_chat_daily_usage d where d.user_id = p_user and d.day < p_day - 35;
  end if;
  return query select true, null::text, v_used, v_spend;
end $$;
revoke all on function public.chat_entitlement_consume(uuid, date, integer, timestamptz, numeric) from public, anon, authenticated;
grant execute on function public.chat_entitlement_consume(uuid, date, integer, timestamptz, numeric) to service_role;

-- Measured AI spend (USD) of one user since an instant. Uses ai_usage_events_user_idx (user_id, created_at desc).
create or replace function public.ai_spend_since_usd(p_user uuid, p_since timestamptz)
returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(e.cost_usd), 0)
    from public.ai_usage_events e
   where e.user_id = p_user and e.created_at >= p_since;
$$;
revoke all on function public.ai_spend_since_usd(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_spend_since_usd(uuid, timestamptz) to service_role;
