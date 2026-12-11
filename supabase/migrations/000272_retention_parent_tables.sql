-- 000272: retention gaps + site_settings policy.
--
-- 1) purge_expired_personal_data: re-created with search_path = '' and schema-qualified names (000271
--    rule), plus records that had no expiry: parent_session_grants (30 days after the grant expired) and
--    parent_signup_claims (90 days after creation). Legal evidence (consent_evidence*, consent_history,
--    legal_access_log) is NOT purged automatically: it stays append-only until a lawyer-reviewed policy exists
--    (compliance task from 000262).
--    The app (cron/master) now calls it with p_include_user_content = true by default, so read
--    notifications are deleted after 180 days, as the privacy policy says.
-- 2) site_settings_update_admin had WITH CHECK (true) -> the hardened public.is_admin() on both sides.
create or replace function public.purge_expired_personal_data(p_include_user_content boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare r jsonb := '{}'::jsonb; n int;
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
