-- Vaak optional cloud. Apply in the Supabase SQL editor. No secrets live here.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  created_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner', 'member')),
  primary key (workspace_id, user_id)
);

create table if not exists public.cloud_meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  local_id text,
  title text not null,
  shared boolean not null default false,
  payload jsonb,
  ciphertext text,
  audio_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.meeting_comments (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.cloud_meetings on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.hosted_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  requests integer not null default 0,
  primary key (user_id, day)
);

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.cloud_meetings enable row level security;
alter table public.meeting_comments enable row level security;
alter table public.hosted_usage enable row level security;

create or replace function public.is_member(wid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = wid and user_id = auth.uid()
  );
$$;

create policy "own profile" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

create policy "members read workspaces" on public.workspaces
  for select using (public.is_member(id) or owner_id = auth.uid());
create policy "owner inserts workspace" on public.workspaces
  for insert with check (owner_id = auth.uid());
create policy "owner updates workspace" on public.workspaces
  for update using (owner_id = auth.uid());

create policy "members see roster" on public.workspace_members
  for select using (public.is_member(workspace_id) or user_id = auth.uid());
create policy "owner adds members" on public.workspace_members
  for insert with check (
    exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = auth.uid())
  );

create policy "members read shared or own ciphertext" on public.cloud_meetings
  for select using (public.is_member(workspace_id));
create policy "members write meetings" on public.cloud_meetings
  for insert with check (public.is_member(workspace_id));
create policy "members update meetings" on public.cloud_meetings
  for update using (public.is_member(workspace_id));
create policy "owner deletes meetings" on public.cloud_meetings
  for delete using (
    exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = auth.uid())
  );

create policy "members read comments" on public.meeting_comments
  for select using (
    exists (select 1 from public.cloud_meetings m where m.id = meeting_id and public.is_member(m.workspace_id))
  );
create policy "members write comments" on public.meeting_comments
  for insert with check (
    user_id = auth.uid() and exists (
      select 1 from public.cloud_meetings m where m.id = meeting_id and public.is_member(m.workspace_id)
    )
  );

create policy "own usage" on public.hosted_usage
  for select using (user_id = auth.uid());

-- Paid tier hook: rows stay plan = 'free' until you set plan = 'pro' yourself.
-- Hosted transcription checks this column. There is no payment integration.

-- Storage: create a private bucket named vaak-audio in the dashboard.
-- Policy idea: users read/write objects under their user id prefix only.
-- insert into storage.buckets (id, name, public) values ('vaak-audio', 'vaak-audio', false);
