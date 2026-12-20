-- 000282: Almog as an autonomous agent — one log of everything Almog DID on its own (or in chat) for a user.
--
-- Every agent action (added a task, scheduled a reminder/follow-up, changed a task level, set the goal, sent a
-- proactive message) writes one row here. The row carries what is needed to UNDO it, so "autonomous" never means
-- "irreversible": the user sees the list in settings ("מה אלמוג עשה בשבילך") and can undo any reversible action.
--
-- summary / reason / undo may quote the user's plan or goal → sealed enc:v2 by the server fetch wrapper
-- (field-registry + FIELD_V2_TABLES; reject trigger in 000283). kind / origin / status are codes. service_role only.

create table if not exists public.almog_agent_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null constraint almog_agent_actions_kind_chk
    check (kind in ('add_task', 'schedule_reminder', 'schedule_followup', 'change_task_level', 'set_goal', 'send_message')),
  -- where the decision was made: the chat (tool call), the background agent cycle, or an auto-applied proposal
  origin text not null constraint almog_agent_actions_origin_chk
    check (origin in ('chat', 'agent_cycle', 'auto_proposal', 'orchestrator')),
  status text not null default 'done' constraint almog_agent_actions_status_chk
    check (status in ('done', 'undone', 'failed')),
  summary text not null,
  reason text,
  -- ids / previous values needed to undo (sealed)
  undo jsonb,
  reversible boolean not null default true,
  -- one agent cycle may do 0..N actions; groups them for the ops view
  cycle_id uuid,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_almog_agent_actions_user on public.almog_agent_actions (user_id, created_at desc);
create index if not exists idx_almog_agent_actions_created on public.almog_agent_actions (created_at desc);

comment on table public.almog_agent_actions is
  'Almog agent action log (autonomous + chat tool actions) with undo data. summary/reason/undo sealed enc:v2. service_role only.';

revoke all on public.almog_agent_actions from public, anon, authenticated;
grant select, insert, update, delete on public.almog_agent_actions to service_role;
alter table public.almog_agent_actions enable row level security;
-- No policies: reached only through the server with service_role.

-- The background agent cycle visits users oldest-first (rotation), like program_state_updated_at for the orchestrator.
alter table public.profiles add column if not exists agent_cycle_at timestamptz;
create index if not exists idx_profiles_agent_cycle_at on public.profiles (agent_cycle_at asc nulls first)
  where onboarding_completed = true;
