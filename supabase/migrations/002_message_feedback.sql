-- ============================================================================
-- Message Feedback & Report Storage (Protected by User Ownership RLS)
-- ============================================================================

create table if not exists public.message_feedback (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id text not null default '',
  message_id text not null default '',
  category text not null check (char_length(category) between 1 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  message_excerpt text not null default '' check (char_length(message_excerpt) <= 600),
  created_at timestamptz not null default now()
);

create index if not exists idx_message_feedback_user_created
  on public.message_feedback (user_id, created_at desc);

alter table public.message_feedback enable row level security;

drop policy if exists "message_feedback_select_own" on public.message_feedback;
create policy "message_feedback_select_own"
  on public.message_feedback for select
  using (auth.uid() = user_id);

drop policy if exists "message_feedback_insert_own" on public.message_feedback;
create policy "message_feedback_insert_own"
  on public.message_feedback for insert
  with check (auth.uid() = user_id);
