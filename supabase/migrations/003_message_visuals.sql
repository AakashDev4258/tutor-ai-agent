-- ============================================================================
-- Tutor AI Agent - 003_message_visuals.sql
-- Adds structured visual columns (reference_images, diagrams, intent) and
-- owner update policy on public.messages.
-- ============================================================================

alter table public.messages
  add column if not exists reference_images jsonb,
  add column if not exists diagrams jsonb,
  add column if not exists intent text;

drop policy if exists "messages_update_own" on public.messages;
create policy "messages_update_own"
  on public.messages for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
