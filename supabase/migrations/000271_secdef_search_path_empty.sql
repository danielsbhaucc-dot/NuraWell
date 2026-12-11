-- 000271: SECURITY DEFINER functions still pinned to `search_path = public` → `search_path = ''`.
--
-- Audit 2026-12-11. `public` on a definer's path lets any object that shadows an unqualified name (or a
-- pg_temp object, which is searched first when pg_temp is not listed) run with the owner's rights.
-- Each final definition was read from the migrations:
--   * body already fully schema-qualified → ALTER FUNCTION … SET search_path = '' (body unchanged);
--   * body with unqualified names → CREATE OR REPLACE with qualified names, same signature and behaviour.
-- purge_expired_personal_data and notify_quality_daily are re-created in 000272 / here respectively.
-- insert/claim_ops_auth_ticket were dropped in 000142; the guarded loop skips functions that do not exist.

do $$
declare sig text;
begin
  foreach sig in array array[
    'public.admin_has_passkey()',                 -- 000232: public.parent_session_ok / profiles / admin_passkeys
    'public.rate_limit_consume(text, integer)',   -- 000145: public.rate_limit_buckets, extensions.digest
    'public.health_consent_withdrawn(uuid)',      -- 000146: public.user_consents
    'public.trg_measurements_health_guard()',     -- 000146: public.health_consent_withdrawn
    'public.trg_profiles_health_guard()',
    'public.trg_memories_health_guard()',
    'public.increment_notification_count(uuid)',  -- 000032: auth.uid(), public.profiles
    'public.touch_last_responded_at(uuid)',
    'public.challenge_public_stats()',            -- 000072: public.challenge_enrollments
    'public.insert_ops_auth_ticket(text, text, timestamp with time zone)',
    'public.claim_ops_auth_ticket(uuid)'
  ] loop
    if to_regprocedure(sig) is not null then
      execute format('alter function %s set search_path = %L', sig, '');
    end if;
  end loop;
end
$$;

-- Unqualified bodies → re-created with qualified names.

create or replace function public.restore_pii_placeholders(p_text text, p_user_id uuid)
returns text
language plpgsql
stable security definer
set search_path = ''
as $function$
declare
  v_first text;
  v_out text;
begin
  if p_text is null or p_text !~ '\[' then
    return p_text;
  end if;
  if p_user_id is not null then
    select case when full_name like 'enc:%' then null
                else nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') end
      into v_first from public.profiles where id = p_user_id;
  end if;
  v_out := regexp_replace(
    p_text,
    '\[\[?\s*(PERSON_NAME|USER_FIRST_NAME|USER_FULL_NAME|FIRST_NAME|FIRSTNAME|NAME|USER|שם)\s*\]\]?',
    coalesce(v_first, ''), 'gi');
  v_out := regexp_replace(
    v_out,
    '\[\[?\s*(ADDRESS|USER_ADDRESS|USER_PHONE|PHONE|USER_EMAIL|EMAIL|USER_ID|כתובת)\s*\]\]?',
    '', 'gi');
  -- any other bracket token ([[PERSON]], [[PERSON_2]], [[USER_LAST_NAME]], [[USER_EMAIL_2]] ...) is dropped
  v_out := regexp_replace(v_out, '\[\[\s*[A-Z][A-Z0-9_]*\s*\]\]', '', 'g');
  v_out := regexp_replace(v_out, '[ \t]{2,}', ' ', 'g');
  v_out := regexp_replace(v_out, ' +([.,!?;:])', '\1', 'g');
  return v_out;
end;
$function$;

create or replace function public.trg_restore_pii_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.title := public.restore_pii_placeholders(new.title, new.user_id);
  new.body := public.restore_pii_placeholders(new.body, new.user_id);
  return new;
end; $$;

create or replace function public.trg_restore_pii_ai_interactions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'assistant' then
    new.content := public.restore_pii_placeholders(new.content, new.user_id);
  end if;
  return new;
end; $$;

create or replace function public.trg_restore_pii_chat_sessions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.title := public.restore_pii_placeholders(new.title, new.user_id);
  new.summary := public.restore_pii_placeholders(new.summary, new.user_id);
  new.preview_text := public.restore_pii_placeholders(new.preview_text, new.user_id);
  return new;
end; $$;

create or replace function public.trg_restore_pii_periodic_summaries()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.ai_insight := public.restore_pii_placeholders(new.ai_insight, new.user_id);
  return new;
end; $$;

create or replace function public.trg_restore_pii_generic()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  col text;
  v text;
begin
  foreach col in array tg_argv loop
    execute format('select ($1).%I::text', col) into v using new;
    if v is not null and v ~ '\[' then
      new := jsonb_populate_record(new, jsonb_build_object(col, public.restore_pii_placeholders(v, new.user_id)));
    end if;
  end loop;
  return new;
end $$;

create or replace function public.notify_quality_daily(p_days int default 30)
returns table (day date, notifications int, lint_fix int, lint_reject int, qc_edit int, qc_reject int, sweep_fix int)
language sql stable security definer set search_path = '' as $$
  with d as (
    select generate_series((now() at time zone 'Asia/Jerusalem')::date - greatest(1, least(p_days, 120)) + 1,
                           (now() at time zone 'Asia/Jerusalem')::date, interval '1 day')::date as dd
  ),
  n as (
    select (created_at at time zone 'Asia/Jerusalem')::date as dd, count(*)::int as c
    from public.notifications where type = 'ai_message' and created_at > now() - make_interval(days => p_days + 1) group by 1
  ),
  e as (
    select (created_at at time zone 'Asia/Jerusalem')::date as dd, stage, count(*)::int as c
    from public.notify_quality_events where created_at > now() - make_interval(days => p_days + 1) group by 1, 2
  )
  select d.dd, coalesce(n.c, 0),
    coalesce(sum(e.c) filter (where e.stage = 'lint_fix'), 0)::int,
    coalesce(sum(e.c) filter (where e.stage = 'lint_reject'), 0)::int,
    coalesce(sum(e.c) filter (where e.stage = 'qc_edit'), 0)::int,
    coalesce(sum(e.c) filter (where e.stage = 'qc_reject'), 0)::int,
    coalesce(sum(e.c) filter (where e.stage = 'sweep_fix'), 0)::int
  from d left join n on n.dd = d.dd left join e on e.dd = d.dd
  group by d.dd, n.c order by d.dd;
$$;

-- Grants unchanged in intent: definer helpers are service_role only (trigger functions need no EXECUTE).
-- challenge_public_stats stays public (000090: intentionally callable by anon/authenticated).
do $$
declare sig text;
begin
  foreach sig in array array[
    'public.restore_pii_placeholders(text, uuid)',
    'public.notify_quality_daily(integer)',
    'public.trg_restore_pii_notifications()',
    'public.trg_restore_pii_ai_interactions()',
    'public.trg_restore_pii_chat_sessions()',
    'public.trg_restore_pii_periodic_summaries()',
    'public.trg_restore_pii_generic()'
  ] loop
    if to_regprocedure(sig) is not null then
      execute format('revoke all on function %s from public, anon, authenticated', sig);
      execute format('grant execute on function %s to service_role', sig);
    end if;
  end loop;
end
$$;
