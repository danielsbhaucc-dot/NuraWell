-- 000280: which Almog lane (crisis/truth/reassure/spar/empathy/routine/spam) each chat turn took,
-- for the Ops routing panel. Numbers and labels only: no user id, no text (same as the rest of the table).
alter table public.chat_perf_timings add column if not exists lane text;
create index if not exists idx_chat_perf_timings_lane on public.chat_perf_timings(lane, created_at desc);
