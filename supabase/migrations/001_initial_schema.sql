-- ============================================================================
-- Tutor AI Agent - Supabase PostgreSQL Schema, RLS Policies & Storage Buckets
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Shared updated_at trigger function
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Student',
  email text not null default '',
  avatar_url text not null default '',
  education_level text not null default 'University',
  preferred_language text not null default 'English',
  learning_preferences jsonb not null default '{
    "subjects": ["Computer Networks", "Calculus III"],
    "learningGoals": "Build mastery through structured study plans and active recall.",
    "preferredStyle": "Step-by-step & clear",
    "tier": "Free",
    "persona": "Adaptive Tutor",
    "dailyGoalMinutes": 120,
    "learningProfile": {
      "educationLevel": "University",
      "strengths": [],
      "weaknesses": [],
      "recommendedFocus": "Complete a diagnostic assessment or start chatting to build your profile."
    }
  }'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 2. conversations
-- ----------------------------------------------------------------------------
create table if not exists public.conversations (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  subject text not null default 'General Studies' check (char_length(subject) between 1 and 100),
  project_id text,
  pinned boolean not null default false,
  last_message_preview text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversations_user_updated
  on public.conversations (user_id, updated_at desc);

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

alter table public.conversations enable row level security;

drop policy if exists "conversations_select_own" on public.conversations;
create policy "conversations_select_own"
  on public.conversations for select
  using (auth.uid() = user_id);

drop policy if exists "conversations_insert_own" on public.conversations;
create policy "conversations_insert_own"
  on public.conversations for insert
  with check (auth.uid() = user_id);

drop policy if exists "conversations_update_own" on public.conversations;
create policy "conversations_update_own"
  on public.conversations for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "conversations_delete_own" on public.conversations;
create policy "conversations_delete_own"
  on public.conversations for delete
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 3. messages
-- ----------------------------------------------------------------------------
create table if not exists public.messages (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '' check (char_length(content) <= 50000),
  attachments jsonb not null default '[]'::jsonb,
  study_blocks jsonb,
  follow_up_prompt text,
  quiz jsonb,
  agent_name text,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created
  on public.messages (conversation_id, created_at asc);

create index if not exists idx_messages_user_id
  on public.messages (user_id);

alter table public.messages enable row level security;

drop policy if exists "messages_select_own" on public.messages;
create policy "messages_select_own"
  on public.messages for select
  using (auth.uid() = user_id);

drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own"
  on public.messages for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own"
  on public.messages for delete
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 4. assessments
-- ----------------------------------------------------------------------------
create table if not exists public.assessments (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  questions jsonb not null default '[]'::jsonb,
  answers jsonb not null default '[]'::jsonb,
  score numeric(5,2) not null check (score >= 0 and score <= 100),
  strengths jsonb not null default '[]'::jsonb,
  weaknesses jsonb not null default '[]'::jsonb,
  summary text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_assessments_user_created
  on public.assessments (user_id, created_at desc);

alter table public.assessments enable row level security;

drop policy if exists "assessments_select_own" on public.assessments;
create policy "assessments_select_own"
  on public.assessments for select
  using (auth.uid() = user_id);

drop policy if exists "assessments_insert_own" on public.assessments;
create policy "assessments_insert_own"
  on public.assessments for insert
  with check (auth.uid() = user_id);

drop policy if exists "assessments_delete_own" on public.assessments;
create policy "assessments_delete_own"
  on public.assessments for delete
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 5. study_plans
-- ----------------------------------------------------------------------------
create table if not exists public.study_plans (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Personalized Study Plan',
  subjects jsonb not null default '[]'::jsonb,
  tasks jsonb not null default '[]'::jsonb,
  examination_date text not null default '',
  daily_minutes integer not null default 90 check (daily_minutes between 15 and 720),
  schedule_summary text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_plans_user_updated
  on public.study_plans (user_id, updated_at desc);

drop trigger if exists trg_study_plans_updated_at on public.study_plans;
create trigger trg_study_plans_updated_at
  before update on public.study_plans
  for each row execute function public.set_updated_at();

alter table public.study_plans enable row level security;

drop policy if exists "study_plans_select_own" on public.study_plans;
create policy "study_plans_select_own"
  on public.study_plans for select
  using (auth.uid() = user_id);

drop policy if exists "study_plans_insert_own" on public.study_plans;
create policy "study_plans_insert_own"
  on public.study_plans for insert
  with check (auth.uid() = user_id);

drop policy if exists "study_plans_update_own" on public.study_plans;
create policy "study_plans_update_own"
  on public.study_plans for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "study_plans_delete_own" on public.study_plans;
create policy "study_plans_delete_own"
  on public.study_plans for delete
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6. exam_attempts
-- ----------------------------------------------------------------------------
create table if not exists public.exam_attempts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  topic text not null default '',
  mode text not null default 'quiz' check (mode in ('quiz', 'mock-exam')),
  duration_minutes integer not null default 10 check (duration_minutes between 1 and 300),
  questions jsonb not null default '[]'::jsonb,
  answers jsonb not null default '[]'::jsonb,
  score numeric(5,2) not null check (score >= 0 and score <= 100),
  total_points numeric(7,2) not null default 100,
  weak_topics jsonb not null default '[]'::jsonb,
  feedback text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_exam_attempts_user_created
  on public.exam_attempts (user_id, created_at desc);

alter table public.exam_attempts enable row level security;

drop policy if exists "exam_attempts_select_own" on public.exam_attempts;
create policy "exam_attempts_select_own"
  on public.exam_attempts for select
  using (auth.uid() = user_id);

drop policy if exists "exam_attempts_insert_own" on public.exam_attempts;
create policy "exam_attempts_insert_own"
  on public.exam_attempts for insert
  with check (auth.uid() = user_id);

drop policy if exists "exam_attempts_delete_own" on public.exam_attempts;
create policy "exam_attempts_delete_own"
  on public.exam_attempts for delete
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 7. student_progress
-- ----------------------------------------------------------------------------
create table if not exists public.student_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null default 'Overall',
  completed_topics jsonb not null default '[]'::jsonb,
  performance jsonb not null default '{}'::jsonb,
  study_sessions integer not null default 0 check (study_sessions >= 0),
  learning_streak_days integer not null default 1 check (learning_streak_days >= 0),
  weak_topics jsonb not null default '[]'::jsonb,
  history_points jsonb not null default '[]'::jsonb,
  recommendations jsonb not null default '[]'::jsonb,
  planner_notification text not null default '',
  updated_at timestamptz not null default now(),
  unique (user_id, subject)
);

create index if not exists idx_student_progress_user
  on public.student_progress (user_id);

drop trigger if exists trg_student_progress_updated_at on public.student_progress;
create trigger trg_student_progress_updated_at
  before update on public.student_progress
  for each row execute function public.set_updated_at();

alter table public.student_progress enable row level security;

drop policy if exists "student_progress_select_own" on public.student_progress;
create policy "student_progress_select_own"
  on public.student_progress for select
  using (auth.uid() = user_id);

drop policy if exists "student_progress_insert_own" on public.student_progress;
create policy "student_progress_insert_own"
  on public.student_progress for insert
  with check (auth.uid() = user_id);

drop policy if exists "student_progress_update_own" on public.student_progress;
create policy "student_progress_update_own"
  on public.student_progress for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 8. user_preferences
-- ----------------------------------------------------------------------------
create table if not exists public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  font_family text not null default '''Courier New'', Courier, monospace',
  font_size text not null default 'md' check (font_size in ('sm', 'md', 'lg', 'xl')),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  accent_color text not null default 'purple' check (accent_color in ('purple', 'indigo', 'violet')),
  chat_wallpaper text not null default 'rain' check (chat_wallpaper in ('rain', 'dark', 'purple', 'icons', 'custom')),
  custom_wallpaper_url text,
  chat_bubble_style text not null default 'rounded' check (chat_bubble_style in ('rounded', 'sharp')),
  persona text not null default 'Adaptive Tutor',
  active_plugins jsonb not null default '["socratic","planner"]'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_preferences_updated_at on public.user_preferences;
create trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

alter table public.user_preferences enable row level security;

drop policy if exists "user_preferences_select_own" on public.user_preferences;
create policy "user_preferences_select_own"
  on public.user_preferences for select
  using (auth.uid() = user_id);

drop policy if exists "user_preferences_insert_own" on public.user_preferences;
create policy "user_preferences_insert_own"
  on public.user_preferences for insert
  with check (auth.uid() = user_id);

drop policy if exists "user_preferences_update_own" on public.user_preferences;
create policy "user_preferences_update_own"
  on public.user_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 9. Supporting Workspace Tables (Projects, Artifacts, Code Snippets)
-- ----------------------------------------------------------------------------
create table if not exists public.study_projects (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  course_code text not null default 'STUDY',
  description text not null default '',
  syllabus_notes text not null default '',
  session_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_projects_user_updated
  on public.study_projects (user_id, updated_at desc);

drop trigger if exists trg_study_projects_updated_at on public.study_projects;
create trigger trg_study_projects_updated_at
  before update on public.study_projects
  for each row execute function public.set_updated_at();

alter table public.study_projects enable row level security;

drop policy if exists "study_projects_all_own" on public.study_projects;
create policy "study_projects_all_own"
  on public.study_projects for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.study_artifacts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  kind text not null check (kind in ('study-plan', 'flashcards', 'cheatsheet')),
  subject text not null default 'General Studies',
  content text not null default '',
  cards jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_artifacts_user_created
  on public.study_artifacts (user_id, created_at desc);

alter table public.study_artifacts enable row level security;

drop policy if exists "study_artifacts_all_own" on public.study_artifacts;
create policy "study_artifacts_all_own"
  on public.study_artifacts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.code_snippets (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  filename text not null,
  language text not null default 'text',
  subject text not null default 'Programming',
  description text not null default '',
  code text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_code_snippets_user_created
  on public.code_snippets (user_id, created_at desc);

alter table public.code_snippets enable row level security;

drop policy if exists "code_snippets_all_own" on public.code_snippets;
create policy "code_snippets_all_own"
  on public.code_snippets for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 10. Auto-provision student profile, preferences, and progress on signup
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, 'Student'), '@', 1)),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.student_progress (user_id, subject)
  values (new.id, 'Overall')
  on conflict (user_id, subject) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 11. Private Storage Buckets & Ownership RLS Policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'student-uploads',
    'student-uploads',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'text/html', 'text/css', 'text/javascript', 'application/json']
  ),
  (
    'chat-wallpapers',
    'chat-wallpapers',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'profile-avatars',
    'profile-avatars',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "student_storage_select_own" on storage.objects;
create policy "student_storage_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id in ('student-uploads', 'chat-wallpapers', 'profile-avatars')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "student_storage_insert_own" on storage.objects;
create policy "student_storage_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('student-uploads', 'chat-wallpapers', 'profile-avatars')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "student_storage_update_own" on storage.objects;
create policy "student_storage_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id in ('student-uploads', 'chat-wallpapers', 'profile-avatars')
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id in ('student-uploads', 'chat-wallpapers', 'profile-avatars')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "student_storage_delete_own" on storage.objects;
create policy "student_storage_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('student-uploads', 'chat-wallpapers', 'profile-avatars')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Enable Supabase Realtime replication for live conversation & message sync
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.conversations;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.messages;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.study_plans;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.student_progress;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
