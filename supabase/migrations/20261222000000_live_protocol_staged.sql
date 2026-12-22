-- ============================================================================
-- LIVE PROTOCOL - STAGED ADDITIVE MIGRATION
--
-- STATUS: NOT APPLIED. This file exists for review only.
-- It is purely additive: it creates new live_* tables, indexes, helper
-- functions and select-only RLS policies. It does not alter or drop any
-- existing table, column, row, policy or function, so existing accounts,
-- progress, leaderboards and Bonus Lab data cannot be changed by it.
--
-- Security model
--   * Browser clients get SELECT only, filtered by match membership.
--   * Every mutation (create, join, ready, start, obstacle, event, program,
--     simulation, score, finish) is performed by the live-control Edge
--     Function using the service role after validating the caller.
--   * Realtime postgres_changes respects the same select policies.
--
-- Review before applying:
--   1. Confirm public.is_admin() exists in the target project.
--   2. Confirm the supabase_realtime publication exists.
--   3. Apply to a staging project first and run the tests in
--      docs/LIVE-PROTOCOL-STAGING.md.
--   4. Take a database backup before applying anywhere.
-- ============================================================================

begin;

create table if not exists public.live_matches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{4,8}$'),
  name text not null check (char_length(name) between 2 and 40),
  mode text not null default 'protocol-race'
    check (mode in ('protocol-race','system-breach','survival','core-recovery','code-showdown','boss-raid')),
  status text not null default 'lobby'
    check (status in ('lobby','countdown','running','paused','finished','cancelled')),
  admin_id uuid references auth.users(id) on delete set null,
  arena jsonb not null default '{}'::jsonb,
  rules jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.live_teams (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.live_matches(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 24),
  color text not null default 'cyan',
  start_cell integer not null default 0,
  score integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.live_players (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.live_matches(id) on delete cascade,
  team_id uuid references public.live_teams(id) on delete set null,
  learner_id uuid references public.learners(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 32),
  role text not null default 'programmer'
    check (role in ('programmer','navigator','engineer','strategist')),
  ready boolean not null default false,
  robot_cell integer not null default 0,
  robot_state jsonb not null default '{}'::jsonb,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (match_id, user_id)
);

create table if not exists public.live_programs (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.live_matches(id) on delete cascade,
  player_id uuid not null unique references public.live_players(id) on delete cascade,
  blocks jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  check (pg_column_size(blocks) < 65536)
);

create table if not exists public.live_events (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.live_matches(id) on delete cascade,
  seq integer not null,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (match_id, seq)
);

create table if not exists public.live_results (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.live_matches(id) on delete cascade,
  team_id uuid references public.live_teams(id) on delete set null,
  player_id uuid references public.live_players(id) on delete set null,
  placement integer,
  finish_ms integer,
  checkpoints integer not null default 0,
  programming_score numeric(6,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists live_matches_admin_idx on public.live_matches (admin_id);
create index if not exists live_matches_status_idx on public.live_matches (status);
create index if not exists live_teams_match_idx on public.live_teams (match_id);
create index if not exists live_players_match_idx on public.live_players (match_id);
create index if not exists live_players_user_idx on public.live_players (user_id);
create index if not exists live_programs_match_idx on public.live_programs (match_id);
create index if not exists live_events_match_seq_idx on public.live_events (match_id, seq);
create index if not exists live_results_match_idx on public.live_results (match_id);

-- Membership helpers. Security definer with a fixed search path, executable
-- only by signed-in users, so policies can check membership without recursion.
create or replace function public.live_is_member(p_match uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.live_players
    where match_id = p_match and user_id = auth.uid()
  );
$$;

create or replace function public.live_is_admin_of(p_match uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.live_matches
    where id = p_match and admin_id = auth.uid()
  );
$$;

revoke all on function public.live_is_member(uuid) from public;
revoke all on function public.live_is_admin_of(uuid) from public;
grant execute on function public.live_is_member(uuid) to authenticated;
grant execute on function public.live_is_admin_of(uuid) to authenticated;

-- Row level security: read-only for players, service role writes.
alter table public.live_matches enable row level security;
alter table public.live_teams enable row level security;
alter table public.live_players enable row level security;
alter table public.live_programs enable row level security;
alter table public.live_events enable row level security;
alter table public.live_results enable row level security;

drop policy if exists live_matches_read on public.live_matches;
create policy live_matches_read on public.live_matches
  for select to authenticated
  using (public.live_is_member(id) or public.live_is_admin_of(id));

drop policy if exists live_teams_read on public.live_teams;
create policy live_teams_read on public.live_teams
  for select to authenticated
  using (public.live_is_member(match_id) or public.live_is_admin_of(match_id));

drop policy if exists live_players_read on public.live_players;
create policy live_players_read on public.live_players
  for select to authenticated
  using (public.live_is_member(match_id) or public.live_is_admin_of(match_id));

drop policy if exists live_programs_read on public.live_programs;
create policy live_programs_read on public.live_programs
  for select to authenticated
  using (
    public.live_is_admin_of(match_id)
    or exists (
      select 1 from public.live_players p
      where p.id = live_programs.player_id and p.user_id = auth.uid()
    )
  );

drop policy if exists live_events_read on public.live_events;
create policy live_events_read on public.live_events
  for select to authenticated
  using (public.live_is_member(match_id) or public.live_is_admin_of(match_id));

drop policy if exists live_results_read on public.live_results;
create policy live_results_read on public.live_results
  for select to authenticated
  using (public.live_is_member(match_id) or public.live_is_admin_of(match_id));

-- No insert/update/delete policies are granted to browser roles on purpose:
-- the live-control Edge Function performs every mutation with the service role
-- after checking permissions, so a modified client cannot change scores,
-- events or arena state.
grant select on public.live_matches, public.live_teams, public.live_players,
  public.live_programs, public.live_events, public.live_results to authenticated;

-- Realtime distribution. postgres_changes respects the select policies above.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_matches') then
      execute 'alter publication supabase_realtime add table public.live_matches';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_teams') then
      execute 'alter publication supabase_realtime add table public.live_teams';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_players') then
      execute 'alter publication supabase_realtime add table public.live_players';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_events') then
      execute 'alter publication supabase_realtime add table public.live_events';
    end if;
  end if;
end $$;

commit;
