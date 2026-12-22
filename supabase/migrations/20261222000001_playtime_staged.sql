-- ============================================================================
-- PLAYTIME - STAGED ADDITIVE MIGRATION
--
-- STATUS: NOT APPLIED. For review only.
-- Adds a per-learner playtime ledger and a validated RPC. The leaderboard
-- projection is intentionally left as a documented step: the live
-- public_leaderboard view definition must be inspected before it is changed.
--
-- Existing data is untouched: this only creates a new table and function.
-- ============================================================================

begin;

create table if not exists public.player_playtime (
  learner_id uuid primary key references public.learners(id) on delete cascade,
  seconds bigint not null default 0 check (seconds >= 0),
  updated_at timestamptz not null default now()
);

alter table public.player_playtime enable row level security;

drop policy if exists player_playtime_read on public.player_playtime;
create policy player_playtime_read on public.player_playtime
  for select to authenticated
  using (
    exists (select 1 from public.learners l where l.id = learner_id and l.user_id = auth.uid())
    or public.is_admin()
  );

grant select on public.player_playtime to authenticated;

-- Writes go through this validated function, never a direct table write.
create or replace function public.add_my_playtime(p_seconds bigint)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_learner uuid;
  v_total bigint;
begin
  if p_seconds is null or p_seconds < 0 or p_seconds > 86400 then
    raise exception 'invalid playtime';
  end if;
  select id into v_learner from public.learners where user_id = auth.uid() order by created_at limit 1;
  if v_learner is null then
    raise exception 'no learner';
  end if;
  insert into public.player_playtime (learner_id, seconds)
    values (v_learner, p_seconds)
    on conflict (learner_id) do update
      set seconds = public.player_playtime.seconds + excluded.seconds,
          updated_at = now()
    returning seconds into v_total;
  return v_total;
end;
$$;

revoke all on function public.add_my_playtime(bigint) from public;
grant execute on function public.add_my_playtime(bigint) to authenticated;

-- LEADERBOARD STEP (must be completed against the live schema):
--   1. Inspect the live public_leaderboard view and the RPCs that fill it.
--   2. Join player_playtime on learner_id and expose playtime_seconds.
--   3. Update the client leaderboard row renderer to show "12h 30m".
-- Do not guess the view definition.

commit;
