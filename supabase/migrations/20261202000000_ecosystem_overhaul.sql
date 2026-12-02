-- PXLB Ecosystem Overhaul migration
-- Additive & hardening changes for:
--   1. Public creator follow stats & paginated follower/following lists (via safe SECURITY DEFINER RPCs)
--   2. Creation-owner comment moderation (hide/restore unwanted comments on own creations via SECURITY DEFINER RPC)
--   3. Group invitations (`group_invites`), moderator invite-only joining vs owner role management, and editable group posts
--   4. Scalable SQL count/preview RPCs for group and challenge directories

-- 1. Profile follow stats & paginated follow lists
-- Preserves `follows_select_own` table RLS while exposing public follower/following totals
-- and public profile summaries cleanly without raw table scans.
create or replace function public.get_profile_follow_stats(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  followers_count integer := 0;
  following_count integer := 0;
begin
  if p_user_id is null then
    return jsonb_build_object('follower_count', 0, 'following_count', 0);
  end if;

  select count(*)::integer into followers_count
  from public.follows
  where following_id = p_user_id;

  select count(*)::integer into following_count
  from public.follows
  where follower_id = p_user_id;

  return jsonb_build_object(
    'follower_count', followers_count,
    'following_count', following_count
  );
end;
$$;

revoke all on function public.get_profile_follow_stats(uuid) from public;
grant execute on function public.get_profile_follow_stats(uuid) to anon, authenticated;

create or replace function public.list_profile_follows(
  p_user_id uuid,
  p_kind text,
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  avatar_config jsonb,
  bio text,
  followed_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  safe_limit integer := greatest(1, least(coalesce(p_limit, 30), 60));
  safe_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if p_user_id is null then
    return;
  end if;

  if p_kind = 'followers' then
    return query
    select
      p.id,
      p.username,
      p.display_name,
      p.avatar_url,
      p.avatar_config,
      p.bio,
      f.created_at as followed_at
    from public.follows f
    join public.profiles p on p.id = f.follower_id
    where f.following_id = p_user_id
    order by f.created_at desc
    limit safe_limit
    offset safe_offset;
  elsif p_kind = 'following' then
    return query
    select
      p.id,
      p.username,
      p.display_name,
      p.avatar_url,
      p.avatar_config,
      p.bio,
      f.created_at as followed_at
    from public.follows f
    join public.profiles p on p.id = f.following_id
    where f.follower_id = p_user_id
    order by f.created_at desc
    limit safe_limit
    offset safe_offset;
  end if;
end;
$$;

revoke all on function public.list_profile_follows(uuid, text, integer, integer) from public;
grant execute on function public.list_profile_follows(uuid, text, integer, integer) to anon, authenticated;

-- 2. Creation-owner comment moderation (hide/restore comments on their own published creations)
-- Keeps `comments` column grants untouched (`status` still cannot be updated directly by members).
create or replace function public.owner_set_comment_status(
  p_comment_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  target_creation_id uuid;
  creation_owner_id uuid;
  comment_author_id uuid;
begin
  if uid is null then
    return jsonb_build_object('error', 'not_authenticated');
  end if;

  if p_status not in ('published', 'hidden') then
    return jsonb_build_object('error', 'invalid_input');
  end if;

  select c.creation_id, c.user_id, cr.user_id
    into target_creation_id, comment_author_id, creation_owner_id
  from public.comments c
  join public.creations cr on cr.id = c.creation_id
  where c.id = p_comment_id;

  if target_creation_id is null then
    return jsonb_build_object('error', 'not_found');
  end if;

  if creation_owner_id <> uid and not public.is_admin() then
    return jsonb_build_object('error', 'forbidden');
  end if;

  update public.comments
  set status = p_status,
      updated_at = now()
  where id = p_comment_id;

  return jsonb_build_object(
    'ok', true,
    'creation_id', target_creation_id,
    'status', p_status
  );
end;
$$;

revoke all on function public.owner_set_comment_status(uuid, text) from public;
grant execute on function public.owner_set_comment_status(uuid, text) to authenticated;

-- 3. Group invitations (`group_invites`) & role management fixes
create table if not exists public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  invited_user_id uuid not null references public.profiles (id) on delete cascade,
  inviter_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint group_invites_no_self check (invited_user_id <> inviter_id)
);

create unique index if not exists group_invites_pending_uidx
  on public.group_invites (group_id, invited_user_id)
  where status = 'pending';

create index if not exists group_invites_invited_user_idx
  on public.group_invites (invited_user_id, status, created_at desc);

create index if not exists group_invites_group_idx
  on public.group_invites (group_id, status, created_at desc);

alter table public.group_invites enable row level security;

drop policy if exists group_invites_select_involved on public.group_invites;
create policy group_invites_select_involved
  on public.group_invites for select
  to authenticated
  using (
    invited_user_id = auth.uid()
    or public.is_group_manager(group_id, auth.uid())
  );

drop policy if exists group_invites_insert_manager on public.group_invites;
create policy group_invites_insert_manager
  on public.group_invites for insert
  to authenticated
  with check (
    inviter_id = auth.uid()
    and invited_user_id <> auth.uid()
    and status = 'pending'
    and public.is_group_manager(group_id, auth.uid())
  );

drop policy if exists group_invites_update_involved on public.group_invites;
create policy group_invites_update_involved
  on public.group_invites for update
  to authenticated
  using (
    invited_user_id = auth.uid()
    or public.is_group_manager(group_id, auth.uid())
  )
  with check (
    (invited_user_id = auth.uid() and status in ('accepted', 'declined'))
    or (public.is_group_manager(group_id, auth.uid()) and status = 'revoked')
  );

revoke all on table public.group_invites from anon, authenticated;
grant select on table public.group_invites to authenticated;
grant insert (group_id, invited_user_id, inviter_id) on table public.group_invites to authenticated;
grant update (status, responded_at) on table public.group_invites to authenticated;

-- Allow invitees to view the invite-only group metadata while they hold a pending invite
create or replace function public.has_pending_group_invite(target_group_id uuid, target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.group_invites gi
    where gi.group_id = target_group_id
      and gi.invited_user_id = target_user_id
      and gi.status = 'pending'
  );
$$;

revoke all on function public.has_pending_group_invite(uuid, uuid) from public;
grant execute on function public.has_pending_group_invite(uuid, uuid) to anon, authenticated;

drop policy if exists groups_select_visible on public.groups;
create policy groups_select_visible
  on public.groups for select
  to anon, authenticated
  using (
    visibility = 'public'
    or owner_id = auth.uid()
    or public.is_group_member(id, auth.uid())
    or public.has_pending_group_invite(id, auth.uid())
  );

-- Atomic RPC for accepting/declining a group invitation (works for both public and invite_only groups)
create or replace function public.respond_group_invite(
  p_invite_id uuid,
  p_decision text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  inv record;
  group_slug text;
begin
  if uid is null then
    return jsonb_build_object('error', 'not_authenticated');
  end if;

  if p_decision not in ('accepted', 'declined') then
    return jsonb_build_object('error', 'invalid_input');
  end if;

  select gi.id, gi.group_id, gi.invited_user_id, gi.status, g.slug
    into inv
  from public.group_invites gi
  join public.groups g on g.id = gi.group_id
  where gi.id = p_invite_id;

  if inv.id is null then
    return jsonb_build_object('error', 'not_found');
  end if;

  if inv.invited_user_id <> uid then
    return jsonb_build_object('error', 'forbidden');
  end if;

  if inv.status <> 'pending' then
    return jsonb_build_object('error', 'invalid_input');
  end if;

  update public.group_invites
  set status = p_decision,
      responded_at = now()
  where id = p_invite_id;

  if p_decision = 'accepted' then
    insert into public.group_members (group_id, user_id, role)
    values (inv.group_id, uid, 'member')
    on conflict (group_id, user_id) do nothing;
  end if;

  group_slug := inv.slug;
  return jsonb_build_object(
    'ok', true,
    'decision', p_decision,
    'group_id', inv.group_id,
    'slug', group_slug
  );
end;
$$;

revoke all on function public.respond_group_invite(uuid, text) from public;
grant execute on function public.respond_group_invite(uuid, text) to authenticated;

-- Tighten group_members insert policy: moderators can add regular members; only owners can add moderators directly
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
      and role = 'member'
    )
    or (
      exists (
        select 1 from public.groups g
        where g.id = group_id and g.owner_id = auth.uid()
      )
      and role in ('member', 'moderator')
    )
  );

-- 4. Group post editing (`updated_at` + author update policy + grants)
alter table public.group_posts
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists on_group_post_updated_touch on public.group_posts;
create trigger on_group_post_updated_touch
  before update on public.group_posts
  for each row execute function public.touch_community_updated_at();

drop policy if exists group_posts_update_author on public.group_posts;
create policy group_posts_update_author
  on public.group_posts for update
  to authenticated
  using (
    auth.uid() = user_id
    and public.is_group_member(group_id, auth.uid())
  )
  with check (
    auth.uid() = user_id
    and public.is_group_member(group_id, auth.uid())
  );

grant update (body, updated_at) on table public.group_posts to authenticated;

-- 5. Scalable directory aggregate RPCs (eliminate JS full-row scanning)
create or replace function public.list_group_stats(p_group_ids uuid[])
returns table (
  group_id uuid,
  member_count integer,
  post_count integer
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    g.id as group_id,
    coalesce((select count(*)::integer from public.group_members gm where gm.group_id = g.id), 0) as member_count,
    coalesce((select count(*)::integer from public.group_posts gp where gp.group_id = g.id), 0) as post_count
  from public.groups g
  where g.id = any(p_group_ids);
$$;

revoke all on function public.list_group_stats(uuid[]) from public;
grant execute on function public.list_group_stats(uuid[]) to anon, authenticated;

create or replace function public.list_challenge_stats(p_challenge_ids uuid[])
returns table (
  challenge_id uuid,
  entry_count integer
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    ce.challenge_id,
    count(*)::integer as entry_count
  from public.challenge_entries ce
  join public.creations c on c.id = ce.creation_id
  where ce.challenge_id = any(p_challenge_ids)
    and c.status = 'published'
    and c.archived_at is null
  group by ce.challenge_id;
$$;

revoke all on function public.list_challenge_stats(uuid[]) from public;
grant execute on function public.list_challenge_stats(uuid[]) to anon, authenticated;
