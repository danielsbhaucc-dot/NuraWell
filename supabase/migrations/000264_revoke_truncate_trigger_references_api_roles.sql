-- 000264: close TRUNCATE / TRIGGER / REFERENCES left on legacy tables for the API roles.
--
-- Weekly security review 2026-12-06. 000228 tightened default privileges so new tables
-- no longer inherit ALL for authenticated, and migration-hygiene enforces a revoke on every
-- new table. Tables created before that (70 in production) still grant authenticated
-- TRUNCATE, TRIGGER and REFERENCES. Row level security does not apply to TRUNCATE.
-- PostgREST never issues TRUNCATE and pg_graphql is not installed, so this was not
-- reachable from the API today; it is closed so no future path (a SECURITY INVOKER
-- function with dynamic SQL, a new extension) can turn it into a table wipe.
--
-- Only these three privileges are revoked. SELECT/INSERT/UPDATE/DELETE stay exactly as
-- they are (row access keeps being decided by the existing policies), so app and Almog
-- behaviour do not change. service_role is untouched.

do $$
declare r record;
begin
  for r in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('revoke truncate, trigger, references on table public.%I from public, anon, authenticated', r.relname);
  end loop;
end $$;

-- Fail the migration if anything is left.
do $$
declare left_over int;
begin
  select count(*) into left_over
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and (has_table_privilege('anon', c.oid, 'TRUNCATE')
      or has_table_privilege('authenticated', c.oid, 'TRUNCATE')
      or has_table_privilege('anon', c.oid, 'TRIGGER')
      or has_table_privilege('authenticated', c.oid, 'TRIGGER')
      or has_table_privilege('anon', c.oid, 'REFERENCES')
      or has_table_privilege('authenticated', c.oid, 'REFERENCES'));
  if left_over > 0 then
    raise exception '000264: % public tables still allow TRUNCATE/TRIGGER/REFERENCES for an API role', left_over;
  end if;
end $$;
