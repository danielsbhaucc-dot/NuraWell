-- 000265: legacy RLS admin branches → the hardened public.is_admin().
--
-- Audit 2026-12-11. 000232 hardened public.is_admin() (parent session required, demo-access
-- sessions blocked, IAM permission nurawell/admin.access). About 14 policies from the early
-- migrations (000002, 000003, 000010, 000023, 000025, 000027, 000028, 000037, 000045, 000068)
-- still inline the old check:
--     EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
-- so staff whose IAM grant was revoked (but profiles.role is still 'admin'), or a demo guest of an
-- admin, keep PostgREST read/write on every user's notifications, journey answers, ai_interactions…
--
-- This rewrites ONLY that EXISTS sub-expression to public.is_admin() inside each policy, so an
-- owner branch such as `auth.uid() = user_id OR <admin>` is preserved exactly. A policy whose
-- deparsed text does not match the expected shape is left untouched and reported with NOTICE
-- (fix it by hand). Idempotent: policies already using is_admin() are not matched.

do $$
declare
  r record;
  pat constant text :=
    'EXISTS \(\s*SELECT 1\s+FROM (public\.)?profiles\s+WHERE \(\(profiles\.id = auth\.uid\(\)\) AND \(profiles\.role = ''admin''::[a-z_ ]+\)\)\)';
  pat_rev constant text :=
    'EXISTS \(\s*SELECT 1\s+FROM (public\.)?profiles\s+WHERE \(\(profiles\.role = ''admin''::[a-z_ ]+\) AND \(profiles\.id = auth\.uid\(\)\)\)\)';
  new_qual text;
  new_check text;
  stmt text;
begin
  for r in
    select schemaname, tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') ~* 'role = ''admin''' or coalesce(with_check, '') ~* 'role = ''admin''')
  loop
    new_qual := regexp_replace(regexp_replace(r.qual, pat, 'public.is_admin()', 'gi'), pat_rev, 'public.is_admin()', 'gi');
    new_check := regexp_replace(regexp_replace(r.with_check, pat, 'public.is_admin()', 'gi'), pat_rev, 'public.is_admin()', 'gi');

    if coalesce(new_qual, '') ~* 'role = ''admin''' or coalesce(new_check, '') ~* 'role = ''admin''' then
      raise notice '000265: % on %.% has an admin check of an unexpected shape, left unchanged',
        r.policyname, r.schemaname, r.tablename;
      continue;
    end if;

    stmt := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if new_qual is not null then
      stmt := stmt || format(' using (%s)', new_qual);
    end if;
    if new_check is not null then
      stmt := stmt || format(' with check (%s)', new_check);
    end if;
    execute stmt;
    raise notice '000265: % on %.% now uses public.is_admin()', r.policyname, r.schemaname, r.tablename;
  end loop;
end
$$;
