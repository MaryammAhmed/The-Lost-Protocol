-- Live play: friend-checked invites, and admin viewing and challenges.
-- Duels, co-op and calls work without this file. Safe to run more than once.
-- Run it in the Supabase SQL editor.
begin;

create table if not exists public.play_invites (
  id uuid primary key default gen_random_uuid(),
  from_learner uuid not null references public.learners(id) on delete cascade,
  to_learner uuid not null references public.learners(id) on delete cascade,
  kind text not null check (kind in ('duel', 'coop', 'call')),
  code text not null check (code ~ '^[A-Z0-9]{8,24}$'),
  status text not null default 'ringing' check (status in ('ringing', 'accepted', 'declined')),
  created_at timestamptz not null default now()
);
create index if not exists play_invites_from_idx on public.play_invites (from_learner, created_at);

create table if not exists public.live_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{8,24}$'),
  kind text not null check (kind in ('duel', 'coop')),
  status text not null check (status in ('lobby', 'count', 'play', 'between', 'over')),
  host_user uuid not null references auth.users(id) on delete cascade,
  guest_user uuid references auth.users(id) on delete cascade,
  host_name text not null default '',
  guest_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists live_rooms_updated_idx on public.live_rooms (updated_at);

create table if not exists public.live_commands (
  id bigint generated always as identity primary key,
  room text not null references public.live_rooms(code) on delete cascade,
  kind text not null check (kind in ('time_more', 'time_less', 'double', 'fog', 'mirror', 'budget', 'heart', 'swap', 'pause', 'resume', 'end', 'watch')),
  created_at timestamptz not null default now()
);
create index if not exists live_commands_room_idx on public.live_commands (room, id);

alter table public.play_invites enable row level security;
alter table public.live_rooms enable row level security;
alter table public.live_commands enable row level security;

revoke all on public.play_invites, public.live_rooms, public.live_commands from public, anon, authenticated;
grant select on public.play_invites, public.live_rooms, public.live_commands to authenticated;
grant insert (room, kind) on public.live_commands to authenticated;

drop policy if exists play_invites_read on public.play_invites;
create policy play_invites_read on public.play_invites for select to authenticated
  using (exists (select 1 from public.learners l where l.id in (from_learner, to_learner) and l.user_id = auth.uid()));

drop policy if exists live_rooms_read on public.live_rooms;
create policy live_rooms_read on public.live_rooms for select to authenticated
  using (auth.uid() in (host_user, guest_user) or public.is_admin());

drop policy if exists live_commands_read on public.live_commands;
create policy live_commands_read on public.live_commands for select to authenticated
  using (exists (select 1 from public.live_rooms r where r.code = room));

drop policy if exists live_commands_send on public.live_commands;
create policy live_commands_send on public.live_commands for insert to authenticated
  with check (public.is_admin());

-- Sends an invite, only between friends and only as yourself.
create or replace function public.send_play_invite(p_from uuid, p_to uuid, p_kind text, p_code text)
returns uuid language plpgsql security definer set search_path to 'pg_catalog', 'public' as $function$
declare v_id uuid;
begin
  if auth.uid() is null or not exists (select 1 from public.learners l where l.id = p_from and l.user_id = auth.uid()) then
    raise exception 'Sign in required.';
  end if;
  if not exists (select 1 from public.friendships f where f.user_id = p_from and f.friend_id = p_to) then
    raise exception 'You can only invite friends.';
  end if;
  if (select count(*) from public.play_invites i where i.from_learner = p_from and i.created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Too many invites. Wait a minute.';
  end if;
  delete from public.play_invites where created_at < now() - interval '1 day';
  insert into public.play_invites (from_learner, to_learner, kind, code) values (p_from, p_to, p_kind, p_code) returning id into v_id;
  return v_id;
end $function$;

create or replace function public.answer_play_invite(p_id uuid, p_status text)
returns void language sql security definer set search_path to 'pg_catalog', 'public' as $function$
  update public.play_invites i set status = p_status
  where i.id = p_id and i.status = 'ringing'
    and exists (select 1 from public.learners l where l.id = i.to_learner and l.user_id = auth.uid());
$function$;

-- Lists a match for the admin and keeps it fresh. The first caller is the host,
-- the second is the guest, and nobody else can change the row.
create or replace function public.live_room_touch(p_code text, p_kind text, p_name text, p_status text)
returns void language plpgsql security definer set search_path to 'pg_catalog', 'public' as $function$
declare v_uid uuid := auth.uid(); v_name text := left(coalesce(p_name, ''), 24); r public.live_rooms%rowtype;
begin
  if v_uid is null then raise exception 'Sign in required.'; end if;
  delete from public.live_rooms where updated_at < now() - interval '1 day';
  insert into public.live_rooms (code, kind, status, host_user, host_name)
    values (p_code, p_kind, p_status, v_uid, v_name) on conflict (code) do nothing;
  if found then return; end if;
  select * into r from public.live_rooms where code = p_code for update;
  if r.host_user = v_uid then
    update public.live_rooms set status = p_status, host_name = v_name, updated_at = now() where code = p_code;
  elsif r.guest_user is null or r.guest_user = v_uid then
    update public.live_rooms set guest_user = v_uid, guest_name = v_name, updated_at = now() where code = p_code;
  else
    raise exception 'This match is full.';
  end if;
end $function$;

revoke all on function public.send_play_invite(uuid, uuid, text, text), public.answer_play_invite(uuid, text), public.live_room_touch(text, text, text, text) from public, anon;
grant execute on function public.send_play_invite(uuid, uuid, text, text), public.answer_play_invite(uuid, text), public.live_room_touch(text, text, text, text) to authenticated;

commit;
