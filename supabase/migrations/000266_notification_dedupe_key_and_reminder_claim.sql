-- 000266: working notification dedupe + race-free reminder drain + pre-LLM send claims.
--
-- 1) notifications.dedupe_key. The 000099 trigger hashed metadata->>'source' / title / body. Those columns are
--    enc:v2 ciphertext with a random IV now, so every hash was unique and nothing was ever deduped. The key is
--    computed app-side instead (lib/notifications/deliver.ts: 'dk1:' + per-user HMAC of source + idempotency key,
--    or of the day-scoped normalized content), and enforced here by a unique index. The trigger keeps only
--    day_key and never hashes encrypted columns.
--    Legacy keys (md5 of ciphertext / raw idempotency strings, 000099) stay as history: the new unique index
--    covers only app keys ('dk1:' prefix), so it builds without touching existing rows.
create or replace function public.notifications_set_dedupe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.day_key := (coalesce(new.created_at, now()) at time zone 'Asia/Jerusalem')::date;
  -- dedupe_key is set by the app (keyed hash of plaintext); the encrypted columns are never hashed here
  return new;
end $$;
revoke execute on function public.notifications_set_dedupe() from public, anon, authenticated;

create unique index if not exists uq_notifications_user_dedupe_key
  on public.notifications (user_id, dedupe_key) where dedupe_key like 'dk1:%';

-- 2) scheduled_reminders claim. drain-reminders ran select pending → insert → mark sent from three concurrent
--    callers (cron, /almog-reminders/deliver, /api/v1/ai/sync-reminders on page view) → double sends.
--    claim_due_reminders atomically moves due rows to 'sending' (FOR UPDATE SKIP LOCKED); the drain releases
--    deferred rows back to 'pending', marks 'sent' / 'skipped', or 'failed' after too many attempts.
--    A 'sending' row whose claim is older than 15 minutes (crashed worker) is claimable again.
alter table public.scheduled_reminders add column if not exists claimed_at timestamptz;
alter table public.scheduled_reminders add column if not exists attempts integer not null default 0;
alter table public.scheduled_reminders drop constraint if exists scheduled_reminders_status_check;
alter table public.scheduled_reminders add constraint scheduled_reminders_status_check
  check (status in ('pending', 'sending', 'sent', 'cancelled', 'skipped', 'failed'));
create index if not exists idx_scheduled_reminders_sending
  on public.scheduled_reminders (claimed_at) where status = 'sending';

create or replace function public.claim_due_reminders(
  p_limit integer default 300,
  p_now timestamptz default now(),
  p_user_id uuid default null
) returns table (id uuid)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.scheduled_reminders r
     set status = 'sending', claimed_at = p_now, attempts = r.attempts + 1, updated_at = now()
   where r.id in (
     select s.id
       from public.scheduled_reminders s
      where s.fire_at <= p_now
        and (s.status = 'pending' or (s.status = 'sending' and s.claimed_at < p_now - interval '15 minutes'))
        and (p_user_id is null or s.user_id = p_user_id)
      order by s.fire_at
      limit greatest(1, least(coalesce(p_limit, 300), 500))
      for update skip locked
   )
  returning r.id;
end $$;
revoke all on function public.claim_due_reminders(integer, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(integer, timestamptz, uuid) to service_role;

-- 3) send claims: one row per (user, claim_key) taken BEFORE the LLM call, so a workflow retry / overlapping
--    cron tick does not pay for a second generation of the same check-in. claim_key is the same kind of
--    'dk1:' per-user HMAC as notifications.dedupe_key (no plaintext).
create table if not exists public.notification_send_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  claim_key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, claim_key)
);
alter table public.notification_send_claims enable row level security;
revoke all on public.notification_send_claims from public, anon, authenticated;
grant select, insert, delete on public.notification_send_claims to service_role;
create index if not exists idx_notification_send_claims_created on public.notification_send_claims (created_at);

create or replace function public.claim_notification_send(p_user_id uuid, p_claim_key text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_rows integer;
begin
  -- opportunistic cleanup: claims only matter for a day or two
  delete from public.notification_send_claims where created_at < now() - interval '7 days';
  insert into public.notification_send_claims (user_id, claim_key) values (p_user_id, p_claim_key)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end $$;
revoke all on function public.claim_notification_send(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_notification_send(uuid, text) to service_role;
