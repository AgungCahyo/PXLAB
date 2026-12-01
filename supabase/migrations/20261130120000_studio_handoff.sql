-- Table: studio_handoff_tokens (Single-use short-lived nonces for Studio handoff)
create table if not exists public.studio_handoff_tokens (
  nonce uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  used boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_studio_handoff_tokens_user on public.studio_handoff_tokens(user_id);
create index if not exists idx_studio_handoff_tokens_expires on public.studio_handoff_tokens(expires_at) where not used;

alter table public.studio_handoff_tokens enable row level security;

-- Only service role can access and manipulate handoff tokens directly
drop policy if exists "Service role only for studio handoff tokens" on public.studio_handoff_tokens;
create policy "Service role only for studio handoff tokens"
  on public.studio_handoff_tokens
  for all
  to service_role
  using (true)
  with check (true);

-- Ensure storage bucket for published studio covers exists
insert into storage.buckets (id, name, public)
values ('community-covers', 'community-covers', true)
on conflict (id) do nothing;

drop policy if exists "Public read for community covers" on storage.objects;
create policy "Public read for community covers"
  on storage.objects for select
  using (bucket_id = 'community-covers');

drop policy if exists "Authenticated users can upload covers" on storage.objects;
create policy "Authenticated users can upload covers"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'community-covers');

-- One-time Studio handoff tickets and a logout epoch.
-- The Next.js app uses the anon key and the caller's session.
-- It does not use the service-role key.
-- Apply this migration before treating the handoff as durable across instances.

create table if not exists public.studio_handoffs (
  nonce uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  sealed text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint studio_handoffs_sealed_len check (char_length(sealed) between 20 and 8000),
  constraint studio_handoffs_lifetime check (expires_at <= created_at + interval '2 minutes')
);

alter table public.studio_handoffs enable row level security;

drop policy if exists studio_handoffs_insert_own on public.studio_handoffs;
create policy studio_handoffs_insert_own
  on public.studio_handoffs
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and consumed_at is null
    and expires_at > now() - interval '1 minute'
    and expires_at < now() + interval '2 minutes'
  );

revoke all on table public.studio_handoffs from anon, authenticated;
grant insert (nonce, user_id, sealed, expires_at)
  on table public.studio_handoffs to authenticated;

create or replace function public.consume_studio_handoff(p_nonce uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  result text;
begin
  update public.studio_handoffs
  set consumed_at = now()
  where nonce = p_nonce
    and consumed_at is null
    and expires_at > now()
  returning sealed into result;

  delete from public.studio_handoffs
  where expires_at < now() - interval '1 day';

  return result;
end;
$$;

revoke all on function public.consume_studio_handoff(uuid) from public;
grant execute on function public.consume_studio_handoff(uuid) to anon, authenticated;

create table if not exists public.studio_session_epoch (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  epoch bigint not null default 0,
  constraint studio_session_epoch_nonnegative check (epoch >= 0)
);

alter table public.studio_session_epoch enable row level security;

drop policy if exists studio_session_epoch_select_own on public.studio_session_epoch;
create policy studio_session_epoch_select_own
  on public.studio_session_epoch
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists studio_session_epoch_insert_own on public.studio_session_epoch;
create policy studio_session_epoch_insert_own
  on public.studio_session_epoch
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists studio_session_epoch_update_own on public.studio_session_epoch;
create policy studio_session_epoch_update_own
  on public.studio_session_epoch
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on table public.studio_session_epoch from anon, authenticated;
grant select, insert (user_id, epoch), update (epoch)
  on table public.studio_session_epoch to authenticated;

create or replace function public.bump_studio_epoch()
returns bigint
language plpgsql
security invoker
set search_path = public
as $$
declare
  next_epoch bigint;
begin
  insert into public.studio_session_epoch (user_id, epoch)
  values (auth.uid(), 1)
  on conflict (user_id) do update
    set epoch = public.studio_session_epoch.epoch + 1
  returning epoch into next_epoch;
  return next_epoch;
end;
$$;

revoke all on function public.bump_studio_epoch() from public;
grant execute on function public.bump_studio_epoch() to authenticated;

-- One Studio project publishes to one creation per owner.
create unique index if not exists creations_studio_source_path_uidx
  on public.creations (user_id, (content->>'source_path'))
  where type = 'pixel'
    and content->>'source_path' like 'studio-next/%';
