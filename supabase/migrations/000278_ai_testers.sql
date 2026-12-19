-- 000278: AI tester agents (Ops → סוכני AI).
--
-- An AI agent (a scheduled task in Grok, ChatGPT, Claude, ...) plays a customer for a set period and reports back.
-- Each agent gets its own ordinary customer account (role 'user', never staff) and a long-lived demo link
-- (demo_access_links) that lands on /tester. Nothing here calls a model: the thread and the agent's memory are
-- plain rows, read and written through the server (service_role only).
--
-- Content in these tables is synthetic: the persona and messages are written by staff or by the AI agent playing
-- a made-up customer, never by a real person (see column-classification.ts).

-- Where a demo link lands after a claim (null = the app home). Same-origin path only.
alter table public.demo_access_links
  add column if not exists landing_path text
  constraint demo_access_links_landing_path_chk
  check (landing_path is null or (landing_path ~ '^/[A-Za-z0-9/_-]{0,120}$' and landing_path !~ '^//'));

-- A paused link refuses new claims until resumed (the token and URL stay the same).
alter table public.demo_access_links add column if not exists paused_at timestamptz;

create table if not exists public.ai_testers (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint ai_testers_name_len check (char_length(btrim(name)) between 1 and 60),
  persona text not null default '' constraint ai_testers_persona_len check (char_length(persona) <= 4000),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  link_id uuid references public.demo_access_links (id) on delete set null,
  status text not null default 'active' constraint ai_testers_status_chk check (status in ('active', 'paused', 'ended')),
  daily_message_cap integer not null default 40 constraint ai_testers_cap_chk check (daily_message_cap between 1 and 500),
  monthly_budget_usd numeric(8, 2) not null default 3 constraint ai_testers_budget_chk check (monthly_budget_usd > 0 and monthly_budget_usd <= 200),
  memory text not null default '' constraint ai_testers_memory_len check (char_length(memory) <= 8000),
  memory_updated_at timestamptz,
  last_seen_at timestamptz,
  ends_at timestamptz not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_testers_created_at on public.ai_testers (created_at desc);

comment on table public.ai_testers is
  'AI agents playing customers for feedback (Ops → סוכני AI). service_role only; user_id is an ordinary customer account.';

create table if not exists public.ai_tester_messages (
  id uuid primary key default gen_random_uuid(),
  tester_id uuid not null references public.ai_testers (id) on delete cascade,
  direction text not null constraint ai_tester_messages_direction_chk check (direction in ('to_agent', 'from_agent')),
  kind text not null default 'message' constraint ai_tester_messages_kind_chk check (kind in ('message', 'bug', 'ux', 'idea', 'praise', 'daily')),
  body text not null constraint ai_tester_messages_body_len check (char_length(btrim(body)) between 1 and 6000),
  page_path text constraint ai_tester_messages_page_len check (page_path is null or char_length(page_path) <= 300),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists idx_ai_tester_messages_thread on public.ai_tester_messages (tester_id, created_at desc);
create index if not exists idx_ai_tester_messages_unread on public.ai_tester_messages (tester_id) where read_at is null;

comment on table public.ai_tester_messages is
  'Thread between staff and an AI tester agent: staff messages (to_agent) and agent reports (from_agent). service_role only.';

revoke all on public.ai_testers from public, anon, authenticated;
revoke all on public.ai_tester_messages from public, anon, authenticated;
grant select, insert, update, delete on public.ai_testers to service_role;
grant select, insert, update, delete on public.ai_tester_messages to service_role;

alter table public.ai_testers enable row level security;
alter table public.ai_tester_messages enable row level security;
-- No policies: reached only through the server with service_role.
