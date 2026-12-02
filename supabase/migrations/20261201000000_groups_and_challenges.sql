-- Groups & Challenges tables, functions, triggers, RLS, and least-privilege grants

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  rules text not null default '',
  focus_category text,
  accent_color text not null default '#ff4f00',
  visibility text not null default 'public',
  owner_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint groups_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  constraint groups_name_length check (char_length(trim(name)) between 3 and 60),
  constraint groups_description_length check (char_length(description) <= 500),
  constraint groups_rules_length check (char_length(rules) <= 800),
  constraint groups_focus_category_check check (
    focus_category is null
    or focus_category in ('icon', 'small', 'sprite', 'medium', 'large', 'poster', 'custom')
  ),
  constraint groups_accent_hex check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  constraint groups_visibility_check check (visibility in ('public', 'invite_only')),
  constraint groups_owner_id_fkey foreign key (owner_id) references public.profiles(id) on delete cascade
);

create index if not exists idx_groups_created_at on public.groups (created_at desc);
create index if not exists idx_groups_owner_id on public.groups (owner_id);

create table if not exists public.group_members (
  group_id uuid not null,
  user_id uuid not null,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id),
  constraint group_members_role_check check (role in ('owner', 'moderator', 'member')),
  constraint group_members_group_id_fkey foreign key (group_id) references public.groups(id) on delete cascade,
  constraint group_members_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);

create index if not exists idx_group_members_user_id on public.group_members (user_id, joined_at desc);

create table if not exists public.group_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  user_id uuid not null,
  creation_id uuid,
  body text not null,
  created_at timestamptz not null default now(),
  constraint group_posts_body_length check (char_length(trim(body)) between 1 and 800),
  constraint group_posts_group_id_fkey foreign key (group_id) references public.groups(id) on delete cascade,
  constraint group_posts_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade,
  constraint group_posts_creation_id_fkey foreign key (creation_id) references public.creations(id) on delete set null
);

create index if not exists idx_group_posts_group_created on public.group_posts (group_id, created_at desc);
create index if not exists idx_group_posts_creation_id on public.group_posts (creation_id) where creation_id is not null;

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  prompt text not null,
  theme_tag text,
  canvas_preset text,
  palette_constraint text[] not null default '{}'::text[],
  group_id uuid,
  creator_id uuid not null,
  status text not null default 'active',
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint challenges_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  constraint challenges_title_length check (char_length(trim(title)) between 3 and 80),
  constraint challenges_prompt_length check (char_length(trim(prompt)) between 10 and 800),
  constraint challenges_theme_tag_length check (
    theme_tag is null or char_length(trim(theme_tag)) between 2 and 24
  ),
  constraint challenges_canvas_preset_check check (
    canvas_preset is null
    or canvas_preset in ('icon', 'small', 'sprite', 'medium', 'large', 'poster', 'custom')
  ),
  constraint challenges_palette_limit check (cardinality(palette_constraint) <= 16),
  constraint challenges_status_check check (status in ('draft', 'active', 'ended')),
  constraint challenges_dates_order check (ends_at > starts_at),
  constraint challenges_group_id_fkey foreign key (group_id) references public.groups(id) on delete set null,
  constraint challenges_creator_id_fkey foreign key (creator_id) references public.profiles(id) on delete cascade
);

create index if not exists idx_challenges_status_ends on public.challenges (status, ends_at desc);
create index if not exists idx_challenges_group_id on public.challenges (group_id) where group_id is not null;

create table if not exists public.challenge_entries (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null,
  creation_id uuid not null,
  user_id uuid not null,
  note text,
  created_at timestamptz not null default now(),
  unique (challenge_id, creation_id),
  constraint challenge_entries_note_length check (note is null or char_length(note) <= 240),
  constraint challenge_entries_challenge_id_fkey foreign key (challenge_id) references public.challenges(id) on delete cascade,
  constraint challenge_entries_creation_id_fkey foreign key (creation_id) references public.creations(id) on delete cascade,
  constraint challenge_entries_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);

create index if not exists idx_challenge_entries_challenge_created on public.challenge_entries (challenge_id, created_at desc);
create index if not exists idx_challenge_entries_creation_id on public.challenge_entries (creation_id);
create index if not exists idx_challenge_entries_user_id on public.challenge_entries (user_id);

-- Helper functions (security definer avoids RLS recursion on group_members)
create or replace function public.is_group_member(gid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when uid is null then false
    else exists (
      select 1 from public.group_members gm
      where gm.group_id = gid and gm.user_id = uid
    )
  end;
$$;

create or replace function public.is_group_manager(gid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when uid is null then false
    else exists (
      select 1 from public.group_members gm
      where gm.group_id = gid and gm.user_id = uid and gm.role in ('owner', 'moderator')
    )
  end;
$$;

create or replace function public.can_view_group(gid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.groups g
    where g.id = gid
      and (
        g.visibility = 'public'
        or g.owner_id = uid
        or public.is_group_member(g.id, uid)
      )
  );
$$;

create or replace function public.handle_new_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.group_members (group_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict (group_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_group_created_add_owner on public.groups;
create trigger on_group_created_add_owner
  after insert on public.groups
  for each row execute function public.handle_new_group();

create or replace function public.touch_community_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists on_group_updated_touch on public.groups;
create trigger on_group_updated_touch
  before update on public.groups
  for each row execute function public.touch_community_updated_at();

drop trigger if exists on_challenge_updated_touch on public.challenges;
create trigger on_challenge_updated_touch
  before update on public.challenges
  for each row execute function public.touch_community_updated_at();

-- Enable RLS
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_posts enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_entries enable row level security;

-- Policies: groups
drop policy if exists groups_select_visible on public.groups;
create policy groups_select_visible
  on public.groups for select
  to anon, authenticated
  using (
    visibility = 'public'
    or owner_id = auth.uid()
    or public.is_group_member(id, auth.uid())
  );

drop policy if exists groups_insert_own on public.groups;
create policy groups_insert_own
  on public.groups for insert
  to authenticated
  with check (auth.uid() = owner_id);

drop policy if exists groups_update_owner on public.groups;
create policy groups_update_owner
  on public.groups for update
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists groups_delete_owner on public.groups;
create policy groups_delete_owner
  on public.groups for delete
  to authenticated
  using (auth.uid() = owner_id);

-- Policies: group_members
drop policy if exists group_members_select_visible on public.group_members;
create policy group_members_select_visible
  on public.group_members for select
  to anon, authenticated
  using (public.can_view_group(group_id, auth.uid()));

drop policy if exists group_members_insert_join on public.group_members;
create policy group_members_insert_join
  on public.group_members for insert
  to authenticated
  with check (
    (
      auth.uid() = user_id
      and role = 'member'
      and exists (
        select 1 from public.groups g
        where g.id = group_id and g.visibility = 'public'
      )
    )
    or (
      public.is_group_manager(group_id, auth.uid())
      and role in ('member', 'moderator')
    )
  );

drop policy if exists group_members_update_owner on public.group_members;
create policy group_members_update_owner
  on public.group_members for update
  to authenticated
  using (
    exists (
      select 1 from public.groups g
      where g.id = group_id and g.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.groups g
      where g.id = group_id and g.owner_id = auth.uid()
    )
    and role in ('member', 'moderator')
  );

drop policy if exists group_members_delete_self_or_owner on public.group_members;
create policy group_members_delete_self_or_owner
  on public.group_members for delete
  to authenticated
  using (
    (auth.uid() = user_id and role <> 'owner')
    or (
      user_id <> auth.uid()
      and exists (
        select 1 from public.groups g
        where g.id = group_id and g.owner_id = auth.uid()
      )
    )
  );

-- Policies: group_posts
drop policy if exists group_posts_select_visible on public.group_posts;
create policy group_posts_select_visible
  on public.group_posts for select
  to anon, authenticated
  using (public.can_view_group(group_id, auth.uid()));

drop policy if exists group_posts_insert_member on public.group_posts;
create policy group_posts_insert_member
  on public.group_posts for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.is_group_member(group_id, auth.uid())
    and (
      creation_id is null
      or exists (
        select 1 from public.creations c
        where c.id = creation_id
          and c.user_id = auth.uid()
          and c.status = 'published'
          and c.archived_at is null
      )
    )
  );

drop policy if exists group_posts_delete_author_or_manager on public.group_posts;
create policy group_posts_delete_author_or_manager
  on public.group_posts for delete
  to authenticated
  using (
    auth.uid() = user_id
    or public.is_group_manager(group_id, auth.uid())
  );

-- Policies: challenges
drop policy if exists challenges_select_visible on public.challenges;
create policy challenges_select_visible
  on public.challenges for select
  to anon, authenticated
  using (
    (
      status in ('active', 'ended')
      and (group_id is null or public.can_view_group(group_id, auth.uid()))
    )
    or auth.uid() = creator_id
  );

drop policy if exists challenges_insert_creator on public.challenges;
create policy challenges_insert_creator
  on public.challenges for insert
  to authenticated
  with check (
    auth.uid() = creator_id
    and (group_id is null or public.is_group_manager(group_id, auth.uid()))
  );

drop policy if exists challenges_update_creator on public.challenges;
create policy challenges_update_creator
  on public.challenges for update
  to authenticated
  using (auth.uid() = creator_id)
  with check (auth.uid() = creator_id);

drop policy if exists challenges_delete_creator on public.challenges;
create policy challenges_delete_creator
  on public.challenges for delete
  to authenticated
  using (auth.uid() = creator_id);

-- Policies: challenge_entries
drop policy if exists challenge_entries_select_visible on public.challenge_entries;
create policy challenge_entries_select_visible
  on public.challenge_entries for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.challenges ch
      where ch.id = challenge_id
        and ch.status in ('active', 'ended')
        and (ch.group_id is null or public.can_view_group(ch.group_id, auth.uid()))
    )
  );

drop policy if exists challenge_entries_insert_member on public.challenge_entries;
create policy challenge_entries_insert_member
  on public.challenge_entries for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.creations c
      where c.id = creation_id
        and c.user_id = auth.uid()
        and c.status = 'published'
        and c.archived_at is null
    )
    and exists (
      select 1 from public.challenges ch
      where ch.id = challenge_id
        and ch.status = 'active'
        and ch.starts_at <= now()
        and ch.ends_at >= now()
        and (ch.group_id is null or public.is_group_member(ch.group_id, auth.uid()))
    )
  );

drop policy if exists challenge_entries_delete_own_or_host on public.challenge_entries;
create policy challenge_entries_delete_own_or_host
  on public.challenge_entries for delete
  to authenticated
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.challenges ch
      where ch.id = challenge_id and ch.creator_id = auth.uid()
    )
  );

-- Explicit least-privilege grants
revoke all on table public.groups from anon, authenticated;
revoke all on table public.group_members from anon, authenticated;
revoke all on table public.group_posts from anon, authenticated;
revoke all on table public.challenges from anon, authenticated;
revoke all on table public.challenge_entries from anon, authenticated;

grant select on table public.groups to anon, authenticated;
grant insert (slug, name, description, rules, focus_category, accent_color, visibility, owner_id)
  on table public.groups to authenticated;
grant update (name, description, rules, focus_category, accent_color, visibility)
  on table public.groups to authenticated;
grant delete on table public.groups to authenticated;

grant select on table public.group_members to anon, authenticated;
grant insert (group_id, user_id, role) on table public.group_members to authenticated;
grant update (role) on table public.group_members to authenticated;
grant delete on table public.group_members to authenticated;

grant select on table public.group_posts to anon, authenticated;
grant insert (group_id, user_id, creation_id, body) on table public.group_posts to authenticated;
grant delete on table public.group_posts to authenticated;

grant select on table public.challenges to anon, authenticated;
grant insert (slug, title, prompt, theme_tag, canvas_preset, palette_constraint, group_id, creator_id, status, starts_at, ends_at)
  on table public.challenges to authenticated;
grant update (title, prompt, theme_tag, canvas_preset, palette_constraint, status, ends_at)
  on table public.challenges to authenticated;
grant delete on table public.challenges to authenticated;

grant select on table public.challenge_entries to anon, authenticated;
grant insert (challenge_id, creation_id, user_id, note) on table public.challenge_entries to authenticated;
grant delete on table public.challenge_entries to authenticated;

grant execute on function public.is_group_member(uuid, uuid) to anon, authenticated;
grant execute on function public.is_group_manager(uuid, uuid) to anon, authenticated;
grant execute on function public.can_view_group(uuid, uuid) to anon, authenticated;
