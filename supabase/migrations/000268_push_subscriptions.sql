-- 000268: one Web Push subscription row per device endpoint.
--
-- Before: profiles.ai_context.web_push held a single subscription per user (last device wins) and the 404/410
-- cleanup rewrote the whole ai_context (lost update against every other ai_context writer).
-- Now (lib/push/subscriptions.ts): subscribe upserts by endpoint_hash, send reads every live row
-- (revoked_at is null) plus the legacy ai_context.web_push as a fallback (imported once, ON CONFLICT DO NOTHING),
-- and a dead endpoint is soft-revoked on its own row.
--  - endpoint_hash: sha256 of the endpoint URL (unique; a device that switches account moves with it)
--  - subscription: { endpoint, expirationTime, keys } — capability URL + keys; server-only (service_role),
--    to be registered as an encrypted column (field-registry) like profiles.ai_context was.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint_hash text not null,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0,
  revoked_at timestamptz,
  constraint push_subscriptions_endpoint_hash_key unique (endpoint_hash)
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;
create index if not exists idx_push_subscriptions_user_live
  on public.push_subscriptions (user_id, updated_at desc) where revoked_at is null;
