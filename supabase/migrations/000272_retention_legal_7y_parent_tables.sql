-- 000272: retention gaps + site_settings policy.
--
-- 1) purge_expired_personal_data: re-created with search_path = '' and schema-qualified names (000271
--    rule), plus the records that had no expiry at all:
--      * parent_session_grants  — 30 days after the grant expired (operational sign-in state);
--      * parent_signup_claims   — 90 days after creation (sealed e-mail + nonce of a sign-up attempt);
--      * consent_evidence (+ attestations, blobs), consent_history, legal_access_log — 7 years
--        (limitation period + tax records; 2555 days, the same figure as log_retention_policy() in 000181).
--        consent_evidence is a per-user hash chain, so a user's chain is removed only when ALL of that
--        user's records are older than 7 years: no chain is ever cut in the middle.
--    The app (cron/master) now calls it with p_include_user_content = true by default, so read
--    notifications are deleted after 180 days, as the privacy policy says.
-- 2) The append-only guards keep refusing every UPDATE/DELETE/TRUNCATE, except a DELETE of a row older
--    than 7 years inside this function (GUC legal.retention_purge set transaction-locally). The reseal
--    path of 000225 is unchanged.
-- 3) site_settings_update_admin had WITH CHECK (true) → the hardened public.is_admin() on both sides.

create or replace function public.trg_consent_evidence_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE'
     and coalesce(current_setting('legal.retention_purge', true), '') = 'on'
     and (to_jsonb(old) ->> 'created_at')::timestamptz < now() - interval '2555 days' then
    return old;
  end if;
  raise exception 'consent evidence is append-only' using errcode = '42501';
end $$;

create or replace function public.legal_append_only_guard() returns trigger
language plpgsql set search_path = '' as $$
declare c text; nj jsonb; oj jsonb; changed int := 0; born timestamptz;
begin
  if tg_op = 'DELETE' and coalesce(current_setting('legal.retention_purge', true), '') = 'on' then
    -- an attestation (TSA / OTS upgrade…) can be newer than its record: its age is the record's age
    if tg_table_name = 'consent_evidence_attestations' then
      select e.created_at into born from public.consent_evidence e where e.id = (to_jsonb(old) ->> 'record_id')::uuid;
    else
      born := (to_jsonb(old) ->> 'created_at')::timestamptz;
    end if;
    if born < now() - interval '2555 days' then
      return old;
    end if;
  end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('legal.reseal', true), '') = 'on' then
    nj := to_jsonb(new); oj := to_jsonb(old);
    foreach c in array public.legal_reseal_cols(tg_table_name) loop
      if (nj -> c) is distinct from (oj -> c) then
        if coalesce(oj ->> c, '') ~ '^enc:v[12]:' then raise exception 'legal reseal: % already sealed', c; end if;
        if coalesce(nj ->> c, '') !~ '^enc:v2:' then raise exception 'legal reseal: % must become enc:v2', c; end if;
        changed := changed + 1;
      end if;
    end loop;
    if changed = 1 and (nj - public.legal_reseal_cols(tg_table_name)) = (oj - public.legal_reseal_cols(tg_table_name)) then
      return new;
    end if;
  end if;
  raise exception 'consent evidence is append-only' using errcode = '42501';
end $$;

create or replace function public.purge_expired_personal_data(p_include_user_content boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare r jsonb := '{}'::jsonb; n int; legal_cutoff timestamptz := now() - interval '2555 days';
begin
  -- security / auth artifacts
  delete from public.webauthn_challenges where expires_at < now() - interval '1 day'; get diagnostics n = row_count; r := r || jsonb_build_object('webauthn_challenges', n);
  delete from public.ops_handoff_tokens where expires_at < now() - interval '1 day'; get diagnostics n = row_count; r := r || jsonb_build_object('ops_handoff_tokens', n);
  delete from public.ops_login_requests where created_at < now() - interval '30 days'; get diagnostics n = row_count; r := r || jsonb_build_object('ops_login_requests', n);
  delete from public.demo_access_sessions where expires_at < now() - interval '30 days'; get diagnostics n = row_count; r := r || jsonb_build_object('demo_access_sessions', n);
  delete from public.parent_session_grants where expires_at < now() - interval '30 days'; get diagnostics n = row_count; r := r || jsonb_build_object('parent_session_grants', n);
  delete from public.parent_signup_claims where created_at < now() - interval '90 days'; get diagnostics n = row_count; r := r || jsonb_build_object('parent_signup_claims', n);
  -- IP addresses: keep 30 days, then strip; audit rows kept 24 months (2017 regs)
  update public.admin_audit_log set ip = null where ip is not null and created_at < now() - interval '30 days'; get diagnostics n = row_count; r := r || jsonb_build_object('admin_audit_ip_stripped', n);
  delete from public.admin_audit_log where created_at < now() - interval '730 days'; get diagnostics n = row_count; r := r || jsonb_build_object('admin_audit_log', n);
  delete from public.ops_security_events where created_at < now() - interval '730 days'; get diagnostics n = row_count; r := r || jsonb_build_object('ops_security_events', n);
  -- diagnostics
  delete from public.error_events where created_at < now() - interval '30 days'; get diagnostics n = row_count; r := r || jsonb_build_object('error_events', n);
  delete from public.chat_perf_timings where created_at < now() - interval '90 days'; get diagnostics n = row_count; r := r || jsonb_build_object('chat_perf_timings', n);
  delete from public.gideon_outbox where status <> 'pending' and created_at < now() - interval '30 days'; get diagnostics n = row_count; r := r || jsonb_build_object('gideon_outbox', n);
  delete from public.pending_almog_commitment_jobs where processed and created_at < now() - interval '7 days'; get diagnostics n = row_count; r := r || jsonb_build_object('pending_almog_commitment_jobs', n);
  if p_include_user_content then
    delete from public.pending_chat_logs where processed and created_at < now() - interval '7 days'; get diagnostics n = row_count; r := r || jsonb_build_object('pending_chat_logs', n);
    delete from public.notifications where is_read and created_at < now() - interval '180 days'; get diagnostics n = row_count; r := r || jsonb_build_object('notifications', n);
  end if;

  -- legal evidence: 7 years (whole per-user consent chains only)
  perform set_config('legal.retention_purge', 'on', true);
  -- users whose whole consent chain is past the cutoff (the newest record decides)
  delete from public.consent_evidence_attestations a
    using public.consent_evidence e
    where a.record_id = e.id
      and e.user_id in (select x.user_id from public.consent_evidence x group by x.user_id having max(x.created_at) < legal_cutoff);
  get diagnostics n = row_count; r := r || jsonb_build_object('consent_evidence_attestations', n);
  delete from public.consent_evidence e
    where e.user_id in (select x.user_id from public.consent_evidence x group by x.user_id having max(x.created_at) < legal_cutoff);
  get diagnostics n = row_count; r := r || jsonb_build_object('consent_evidence', n);
  delete from public.consent_evidence_blobs b
    where b.created_at < legal_cutoff
      and not exists (select 1 from public.consent_evidence e where e.user_id = b.user_id);
  get diagnostics n = row_count; r := r || jsonb_build_object('consent_evidence_blobs', n);
  delete from public.consent_history where created_at < legal_cutoff; get diagnostics n = row_count; r := r || jsonb_build_object('consent_history', n);
  delete from public.legal_access_log where created_at < legal_cutoff; get diagnostics n = row_count; r := r || jsonb_build_object('legal_access_log', n);
  perform set_config('legal.retention_purge', 'off', true);
  return r;
end $$;

revoke all on function public.purge_expired_personal_data(boolean) from public, anon, authenticated;
grant execute on function public.purge_expired_personal_data(boolean) to service_role;

-- site_settings: an admin UPDATE must also produce a row an admin may write (no WITH CHECK (true)).
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_settings' and policyname = 'site_settings_update_admin') then
    alter policy "site_settings_update_admin" on public.site_settings
      using (( select public.is_admin() as is_admin ))
      with check (( select public.is_admin() as is_admin ));
  end if;
end
$$;
