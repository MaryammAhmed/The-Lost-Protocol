begin;

alter table public.learners
  add column if not exists social_only boolean not null default false;

alter table public.learners
  add constraint learners_social_only_check check (
    social_only = false
    or (
      parent_user_id is null
      and grade_range = 'adult'
      and assigned_path = 'adult'
      and current_diff = 'int'
      and start_diff is not null
      and start_diff = 'int'
      and cardinality(completed_diffs) = 0
      and is_test = false
      and created_by_educator = false
      and lifeline is null
      and lifeline_max is null
      and lifeline_day is null
    )
  );

create unique index if not exists learners_social_user_id_uq
  on public.learners (user_id)
  where social_only;

comment on column public.learners.social_only is
  'Social-only learner for Friends; never playable or ranked.';

create or replace function public.ensure_my_social_learner(p_name text default null)
returns public.learners
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_social public.learners%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in required.';
  end if;
  if not public.is_admin() then
    raise exception 'Administrator access required.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('tlp-social-learner:' || v_uid::text, 0)
  );

  select * into v_social
  from public.learners
  where user_id = v_uid
    and social_only = true;

  if found then
    return v_social;
  end if;

  select nullif(btrim(profile.display_name), '')
    into v_name
    from public.profiles profile
    where profile.id = v_uid;

  v_name := left(
    btrim(coalesce(nullif(btrim(p_name), ''), v_name, 'Administrator')),
    32
  );
  if v_name = '' then
    v_name := 'Administrator';
  end if;

  insert into public.learners (
    user_id, parent_user_id, name, grade_range, assigned_path,
    current_diff, start_diff, completed_diffs, is_test,
    created_by_educator, lifeline, lifeline_max, lifeline_day,
    social_only
  )
  values (
    v_uid, null, v_name, 'adult', 'adult',
    'int', 'int', '{}'::text[], false,
    false, null, null, null,
    true
  )
  on conflict (user_id) where social_only do nothing
  returning * into v_social;

  if not found then
    select * into v_social
    from public.learners
    where user_id = v_uid
      and social_only = true;

    if not found then
      raise exception 'Could not create a social learner.';
    end if;
  end if;

  return v_social;
end;
$function$;

revoke all on function public.ensure_my_social_learner(text) from public, anon;
grant execute on function public.ensure_my_social_learner(text) to authenticated;

create or replace function public.guard_learner_columns()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'UPDATE' then
    new.social_only := old.social_only;
    if old.social_only or (public.is_admin() and old.user_id = auth.uid()) then
      new.id := old.id;
      new.user_id := old.user_id;
      new.parent_user_id := old.parent_user_id;
      new.is_test := old.is_test;
      new.created_by_educator := old.created_by_educator;
      new.player_id := old.player_id;
      new.grade_range := old.grade_range;
      new.assigned_path := old.assigned_path;
      new.current_diff := old.current_diff;
      new.start_diff := old.start_diff;
      new.completed_diffs := old.completed_diffs;
      new.lifeline := old.lifeline;
      new.lifeline_max := old.lifeline_max;
      new.lifeline_day := old.lifeline_day;
      new.created_at := old.created_at;
      return new;
    end if;
  end if;

  if tg_op = 'INSERT' and new.social_only then
    if auth.uid() is null or not public.is_admin() then
      raise exception 'Not allowed: only the site owner can create a social learner.';
    end if;
    new.user_id := auth.uid();
    new.parent_user_id := null;
    new.is_test := false;
    new.created_by_educator := false;
    return new;
  end if;

  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.user_id <> auth.uid()
       or (new.parent_user_id is not null and new.parent_user_id <> auth.uid()) then
      raise exception 'Not allowed: a learner can only be created for your own account.';
    end if;
    new.is_test := coalesce((select is_test_account from public.profiles where id = auth.uid()), false);
  else
    new.user_id := old.user_id;
    new.parent_user_id := old.parent_user_id;
    new.is_test := old.is_test;
  end if;
  return new;
end;
$function$;

create or replace function public.tlp_learners_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r text;
begin
  if tg_op = 'UPDATE' then
    new.social_only := old.social_only;
    if old.social_only or (public.is_admin() and old.user_id = auth.uid()) then
      new.id := old.id;
      new.user_id := old.user_id;
      new.parent_user_id := old.parent_user_id;
      new.is_test := old.is_test;
      new.created_by_educator := old.created_by_educator;
      new.player_id := old.player_id;
      new.grade_range := old.grade_range;
      new.assigned_path := old.assigned_path;
      new.current_diff := old.current_diff;
      new.start_diff := old.start_diff;
      new.completed_diffs := old.completed_diffs;
      new.lifeline := old.lifeline;
      new.lifeline_max := old.lifeline_max;
      new.lifeline_day := old.lifeline_day;
      new.created_at := old.created_at;
      return new;
    end if;
  end if;

  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    select role into r from public.profiles where id = auth.uid();

    if new.social_only then
      if not public.is_admin() then
        raise exception 'Not allowed: only the site owner can create a social learner.';
      end if;
      new.user_id := auth.uid();
      new.parent_user_id := null;
      new.is_test := false;
      new.created_by_educator := false;
      return new;
    end if;

    if r in ('parent', 'admin') or public.is_admin() then
      raise exception 'Parent, teacher and administrator accounts manage learners but cannot have a playable profile.';
    end if;
    if new.parent_user_id is not null and new.parent_user_id <> auth.uid() then
      raise exception 'Not allowed.';
    end if;
    new.is_test := false;
    new.created_by_educator := false;
  else
    new.user_id := old.user_id;
    new.parent_user_id := old.parent_user_id;
    new.is_test := old.is_test;
    new.created_by_educator := old.created_by_educator;
    new.player_id := old.player_id;
  end if;
  return new;
end;
$function$;

create or replace function public.friends_caller_id(p_learner_id uuid)
returns uuid
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select learner.id
  from public.learners learner
  join public.profiles profile on profile.id = learner.user_id
  where learner.id = p_learner_id
    and learner.user_id = auth.uid()
    and auth.uid() is not null
    and (
      (
        profile.role = 'learner'
        and learner.social_only = false
        and not exists (
          select 1
          from public.site_owner owner
          where owner.user_id = learner.user_id
        )
      )
      or (
        learner.social_only = true
        and public.is_admin()
      )
    );
$function$;

revoke all on function public.friends_caller_id(uuid) from public, anon;
grant execute on function public.friends_caller_id(uuid) to authenticated;

create or replace function public.is_friends_learner(p_learner_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select exists (
    select 1
    from public.learners learner
    where learner.id = p_learner_id
      and (
        learner.social_only
        or not exists (
          select 1
          from public.site_owner owner
          where owner.user_id = learner.user_id
        )
      )
  );
$function$;

revoke all on function public.is_friends_learner(uuid) from public, anon;
grant execute on function public.is_friends_learner(uuid) to authenticated;

create or replace function public.send_friend_request(p_learner_id uuid, p_player_id text)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
  v_recipient_id uuid;
  v_me_name text;
  v_player_id text;
  v_request_id uuid;
  v_recipient_name text;
  v_recipient_avatar jsonb;
  v_created_at timestamptz;
  v_day date := (now() at time zone 'utc')::date;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  v_player_id := upper(regexp_replace(coalesce(p_player_id, ''), '[[:space:]]+', '', 'g'));

  if v_player_id = '' then
    raise exception 'Enter a Player ID.';
  end if;

  if char_length(v_player_id) > 32 then
    raise exception 'That Player ID is invalid.';
  end if;

  select id into v_recipient_id
  from public.learners
  where player_id = v_player_id
    and (
      social_only
      or not exists (
        select 1
        from public.site_owner owner
        where owner.user_id = learners.user_id
      )
    );

  if not found then
    raise exception 'Player not found.';
  end if;

  if v_recipient_id = v_me then
    raise exception 'You cannot send a friend request to yourself.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('tlp-friend-requests:' || v_me::text, 0)
  );

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'tlp-friend-pair:' || least(v_me, v_recipient_id)::text || ':' || greatest(v_me, v_recipient_id)::text,
      0
    )
  );

  perform id
  from public.learners
  where id in (v_me, v_recipient_id)
  order by id
  for update;

  select id into v_recipient_id
  from public.learners
  where id = v_recipient_id
    and (
      social_only
      or not exists (
        select 1
        from public.site_owner owner
        where owner.user_id = learners.user_id
      )
    );

  if not found then
    raise exception 'Player not found.';
  end if;

  select name into v_me_name
  from public.learners
  where id = v_me
    and user_id = auth.uid();

  if not found then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  if exists (
    select 1
    from public.friendships
    where (user_id = v_me and friend_id = v_recipient_id)
       or (user_id = v_recipient_id and friend_id = v_me)
  ) then
    return jsonb_build_object('status', 'friends');
  end if;

  if exists (
    select 1
    from public.friend_requests
    where requester_id = v_recipient_id
      and recipient_id = v_me
      and status = 'pending'
  ) then
    return jsonb_build_object('status', 'incoming');
  end if;

  if exists (
    select 1
    from public.friend_requests
    where requester_id = v_me
      and recipient_id = v_recipient_id
      and status = 'pending'
  ) then
    return jsonb_build_object('status', 'pending');
  end if;

  if (select count(*) from public.friendships where user_id = v_me) >= 100 then
    raise exception 'You already have 100 friends. Remove a friend before sending more requests.';
  end if;

  if (select count(*) from public.friendships where user_id = v_recipient_id) >= 100 then
    raise exception 'That learner already has 100 friends.';
  end if;

  if (
    select count(*)
    from public.friend_requests
    where requester_id = v_me
      and created_at >= (v_day::timestamp at time zone 'utc')
      and created_at < ((v_day + 1)::timestamp at time zone 'utc')
  ) >= 20 then
    raise exception 'Daily friend request limit reached (20 requests). Try again tomorrow.';
  end if;

  insert into public.friend_requests (requester_id, recipient_id)
  values (v_me, v_recipient_id)
  returning id, created_at into v_request_id, v_created_at;

  select name, avatar into v_recipient_name, v_recipient_avatar
  from public.learners
  where id = v_recipient_id;

  insert into public.friend_notifications (
    learner_id, actor_id, kind, title, body, request_id
  )
  values (
    v_recipient_id,
    v_me,
    'friend_request',
    left(coalesce(v_me_name, 'Learner'), 80) || ' sent you a friend request',
    'Open Friends to accept or decline the request.',
    v_request_id
  );

  return jsonb_build_object(
    'status', 'sent',
    'request_id', v_request_id,
    'learner_id', v_recipient_id,
    'player_id', v_player_id,
    'name', v_recipient_name,
    'avatar', v_recipient_avatar,
    'created_at', v_created_at
  );
end;
$function$;

create or replace function public.respond_friend_request(p_learner_id uuid, p_request_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
  v_me_name text;
  v_request public.friend_requests%rowtype;
  v_other_id uuid;
  v_other_player_id text;
  v_other_name text;
  v_other_avatar jsonb;
  v_friendship_exists boolean;
  v_status text;
  v_kind text;
  v_title text;
  v_body text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  if p_request_id is null then
    raise exception 'Friend request not found.';
  end if;

  if p_accept is null then
    raise exception 'Choose whether to accept the friend request.';
  end if;

  select * into v_request
  from public.friend_requests
  where id = p_request_id;

  if not found then
    raise exception 'Friend request not found.';
  end if;

  if v_request.recipient_id <> v_me then
    raise exception 'Only the recipient can respond to this friend request.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'tlp-friend-pair:' || least(v_request.requester_id, v_request.recipient_id)::text || ':' || greatest(v_request.requester_id, v_request.recipient_id)::text,
      0
    )
  );

  perform id
  from public.learners
  where id in (v_request.requester_id, v_request.recipient_id)
  order by id
  for update;

  select * into v_request
  from public.friend_requests
  where id = p_request_id
    and recipient_id = v_me
  for update;

  if not found then
    raise exception 'Friend request not found or no longer pending.';
  end if;

  v_other_id := v_request.requester_id;

  if not public.is_friends_learner(v_other_id) then
    if p_accept then
      raise exception 'That learner cannot use Friends.';
    end if;

    update public.friend_requests
    set status = 'declined',
        responded_at = now()
    where id = v_request.id
      and status = 'pending';

    return jsonb_build_object('status', 'declined');
  end if;

  select id, player_id, name, avatar
  into v_other_id, v_other_player_id, v_other_name, v_other_avatar
  from public.learners
  where id = v_other_id;

  if not found then
    raise exception 'Learner not found.';
  end if;

  if v_request.status <> 'pending' then
    if (v_request.status = 'accepted' and p_accept)
      or (v_request.status = 'declined' and not p_accept) then
      v_friendship_exists := exists (
        select 1
        from public.friendships
        where (user_id = v_me and friend_id = v_other_id)
           or (user_id = v_other_id and friend_id = v_me)
      );

      return jsonb_build_object(
        'status', v_request.status,
        'already_processed', true,
        'friend_exists', v_friendship_exists,
        'learner_id', v_other_id,
        'player_id', v_other_player_id,
        'name', v_other_name,
        'avatar', v_other_avatar
      );
    end if;
    raise exception 'Friend request not found or no longer pending.';
  end if;

  if p_accept then
    if (
      (select count(*) from public.friendships where user_id = v_me) >= 100
      or (select count(*) from public.friendships where user_id = v_other_id) >= 100
    ) then
      raise exception 'Friend limit reached: both learners must have fewer than 100 friends.';
    end if;

    insert into public.friendships (user_id, friend_id)
    values (v_me, v_other_id), (v_other_id, v_me)
    on conflict (user_id, friend_id) do nothing;

    v_status := 'accepted';
    v_kind := 'friend_accepted';
    v_title := ' accepted your friend request';
    v_body := 'You are now friends and can find each other on the Friends board.';
  else
    v_status := 'declined';
    v_kind := 'friend_declined';
    v_title := ' declined your friend request';
    v_body := 'The friend request was declined.';
  end if;

  update public.friend_requests
  set status = v_status,
      responded_at = now()
  where id = p_request_id;

  select name into v_me_name
  from public.learners
  where id = v_me;

  insert into public.friend_notifications (
    learner_id, actor_id, kind, title, body, request_id
  )
  values (
    v_other_id,
    v_me,
    v_kind,
    left(coalesce(v_me_name, 'Learner'), 80) || v_title,
    v_body,
    p_request_id
  );

  return jsonb_build_object(
    'status', v_status,
    'friend_exists', v_status = 'accepted',
    'learner_id', v_other_id,
    'player_id', v_other_player_id,
    'name', v_other_name,
    'avatar', v_other_avatar
  );
end;
$function$;

create or replace function public.cancel_friend_request(p_learner_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
  v_request_id uuid;
  v_requester_id uuid;
  v_recipient_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  if p_request_id is null then
    raise exception 'Friend request not found.';
  end if;

  select requester_id, recipient_id, status
  into v_requester_id, v_recipient_id, v_status
  from public.friend_requests
  where id = p_request_id;

  if not found then
    raise exception 'Friend request not found.';
  end if;

  if v_requester_id <> v_me then
    raise exception 'Only the requester can cancel a pending friend request.';
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object('status', 'cancelled', 'already_processed', true);
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'tlp-friend-pair:' || least(v_requester_id, v_recipient_id)::text || ':' || greatest(v_requester_id, v_recipient_id)::text,
      0
    )
  );

  select id, status into v_request_id, v_status
  from public.friend_requests
  where id = p_request_id
    and requester_id = v_me
  for update;

  if found and v_status = 'pending' then
    update public.friend_requests
    set status = 'cancelled',
        responded_at = now()
    where id = v_request_id;

    return jsonb_build_object('status', 'cancelled');
  end if;

  if found and v_status = 'cancelled' then
    return jsonb_build_object('status', 'cancelled', 'already_processed', true);
  end if;

  raise exception 'Only the requester can cancel a pending friend request.';
end;
$function$;

create or replace function public.remove_friend(p_learner_id uuid, p_player_id text)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
  v_other_id uuid;
  v_me_name text;
  v_player_id text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  v_player_id := upper(regexp_replace(coalesce(p_player_id, ''), '[[:space:]]+', '', 'g'));

  if v_player_id = '' then
    raise exception 'Enter a Player ID.';
  end if;

  if char_length(v_player_id) > 32 then
    raise exception 'That Player ID is invalid.';
  end if;

  select id into v_other_id
  from public.learners
  where player_id = v_player_id;

  if not found then
    raise exception 'Player not found.';
  end if;

  if v_other_id = v_me then
    raise exception 'You cannot remove yourself.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'tlp-friend-pair:' || least(v_me, v_other_id)::text || ':' || greatest(v_me, v_other_id)::text,
      0
    )
  );

  perform id
  from public.learners
  where id in (v_me, v_other_id)
  order by id
  for update;

  select name into v_me_name
  from public.learners
  where id = v_me
    and user_id = auth.uid();

  if not found then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  if not exists (
    select 1
    from public.friendships
    where (user_id = v_me and friend_id = v_other_id)
       or (user_id = v_other_id and friend_id = v_me)
  ) then
    if exists (
      select 1
      from public.friend_requests
      where status = 'accepted'
        and (
          (requester_id = v_me and recipient_id = v_other_id)
          or (requester_id = v_other_id and recipient_id = v_me)
        )
    ) then
      return jsonb_build_object('status', 'removed', 'already_processed', true);
    end if;
    raise exception 'You are not friends with this player.';
  end if;

  delete from public.friendships
  where (user_id = v_me and friend_id = v_other_id)
     or (user_id = v_other_id and friend_id = v_me);

  delete from public.friend_requests
  where status = 'pending'
    and (
      (requester_id = v_me and recipient_id = v_other_id)
      or (requester_id = v_other_id and recipient_id = v_me)
    );

  if public.is_friends_learner(v_other_id) then
    insert into public.friend_notifications (
      learner_id, actor_id, kind, title, body
    )
    values (
      v_other_id,
      v_me,
      'friend_removed',
      left(coalesce(v_me_name, 'Learner'), 80) || ' removed you from their friends',
      'The friendship has been removed.'
    );
  end if;

  return jsonb_build_object('status', 'removed');
end;
$function$;

create or replace function public.list_friends(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'learner_id', learner.id,
        'player_id', learner.player_id,
        'name', learner.name,
        'avatar', learner.avatar,
        'created_at', friendship.created_at
      )
      order by learner.name, learner.player_id
    )
    from public.friendships friendship
    join public.learners learner on learner.id = friendship.friend_id
    where friendship.user_id = v_me
      and public.is_friends_learner(learner.id)
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.list_friend_requests(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  return jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'request_id', request.id,
          'status', request.status,
          'created_at', request.created_at,
          'learner_id', learner.id,
          'player_id', learner.player_id,
          'name', learner.name,
          'avatar', learner.avatar
        )
        order by request.created_at desc, request.id desc
      )
      from public.friend_requests request
      join public.learners learner on learner.id = request.requester_id
      where request.recipient_id = v_me
        and request.status = 'pending'
        and public.is_friends_learner(learner.id)
    ), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'request_id', request.id,
          'status', request.status,
          'created_at', request.created_at,
          'learner_id', learner.id,
          'player_id', learner.player_id,
          'name', learner.name,
          'avatar', learner.avatar
        )
        order by request.created_at desc, request.id desc
      )
      from public.friend_requests request
      join public.learners learner on learner.id = request.recipient_id
      where request.requester_id = v_me
        and request.status = 'pending'
        and public.is_friends_learner(learner.id)
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.list_friend_notifications(p_learner_id uuid, p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
  v_limit integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  v_limit := least(50, greatest(1, coalesce(p_limit, 20)));

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', notification.id,
        'actor_id', notification.actor_id,
        'actor_player_id', notification.actor_player_id,
        'actor_name', notification.actor_name,
        'actor_avatar', notification.actor_avatar,
        'kind', notification.kind,
        'title', notification.title,
        'body', notification.body,
        'request_id', notification.request_id,
        'read_at', notification.read_at,
        'created_at', notification.created_at
      )
      order by notification.created_at desc, notification.id desc
    )
    from (
      select notification.*,
             actor.player_id as actor_player_id,
             actor.name as actor_name,
             actor.avatar as actor_avatar
      from public.friend_notifications notification
      left join public.learners actor
        on actor.id = notification.actor_id
        and public.is_friends_learner(actor.id)
      where notification.learner_id = v_me
        and public.is_friends_learner(notification.learner_id)
      order by notification.created_at desc, notification.id desc
      limit v_limit
    ) notification
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.mark_friend_notifications_read(p_learner_id uuid)
returns integer
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_me uuid;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;

  select public.friends_caller_id(p_learner_id) into v_me;

  if v_me is null then
    raise exception 'A learner or administrator Friends profile is required.';
  end if;

  with updated as (
    update public.friend_notifications
    set read_at = now()
    where learner_id = v_me
      and read_at is null
    returning id
  )
  select count(*)::integer into v_count
  from updated;

  return v_count;
end;
$function$;

revoke execute on function public.send_friend_request(uuid, text) from public, anon;
revoke execute on function public.respond_friend_request(uuid, uuid, boolean) from public, anon;
revoke execute on function public.cancel_friend_request(uuid, uuid) from public, anon;
revoke execute on function public.remove_friend(uuid, text) from public, anon;
revoke execute on function public.list_friends(uuid) from public, anon;
revoke execute on function public.list_friend_requests(uuid) from public, anon;
revoke execute on function public.list_friend_notifications(uuid, integer) from public, anon;
revoke execute on function public.mark_friend_notifications_read(uuid) from public, anon;

grant execute on function public.send_friend_request(uuid, text) to authenticated;
grant execute on function public.respond_friend_request(uuid, uuid, boolean) to authenticated;
grant execute on function public.cancel_friend_request(uuid, uuid) to authenticated;
grant execute on function public.remove_friend(uuid, text) to authenticated;
grant execute on function public.list_friends(uuid) to authenticated;
grant execute on function public.list_friend_requests(uuid) to authenticated;
grant execute on function public.list_friend_notifications(uuid, integer) to authenticated;
grant execute on function public.mark_friend_notifications_read(uuid) to authenticated;

create or replace function public.ensure_my_learner(p_name text, p_grade text, p_diff text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    uid uuid := auth.uid();
    lid uuid;
begin
    if uid is null then raise exception 'Sign in required'; end if;
    if public.is_admin()
       or coalesce((select role from public.profiles where id = uid), 'learner') <> 'learner' then
        raise exception 'Only learner accounts have a learner profile';
    end if;
    if p_grade not in ('g16', 'g710', 'g1112', 'adult') or p_diff not in ('beg', 'int', 'pro') then
        raise exception 'Invalid choice';
    end if;
    select id into lid from public.learners
      where user_id = uid and social_only = false
      order by created_at limit 1;
    if lid is null then
        insert into public.learners (user_id, parent_user_id, name, grade_range, assigned_path, current_diff, start_diff)
        values (uid, null, left(btrim(coalesce(nullif(p_name, ''), 'Player')), 32), p_grade, p_grade, p_diff, p_diff)
        returning id into lid;
    end if;
    return lid;
end $function$;

create or replace function public.mark_difficulty_completed(p_learner uuid, p_diff text)
returns text[]
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    uid uuid := auth.uid();
    l public.learners%rowtype;
begin
    if uid is null then raise exception 'Sign in required'; end if;
    select * into l from public.learners
      where id = p_learner
        and (user_id = uid or parent_user_id = uid)
        and social_only = false
        and not (user_id = uid and public.is_admin());
    if not found then raise exception 'Learner not found'; end if;
    if p_diff not in ('beg', 'int', 'pro') then raise exception 'Invalid difficulty'; end if;
    if not exists (select 1 from public.progress_records pr
                   where pr.learner_id = p_learner and pr.game_diff = p_diff and pr.prog ? '29-0') then
        return l.completed_diffs;
    end if;
    if not (p_diff = any (l.completed_diffs)) then
        update public.learners set completed_diffs = array_append(completed_diffs, p_diff) where id = p_learner
        returning completed_diffs into l.completed_diffs;
    end if;
    return l.completed_diffs;
end $function$;

create or replace function public.switch_difficulty(p_learner uuid, p_new text, p_confirm text default null::text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    uid uuid := auth.uid();
    l public.learners%rowtype;
    allowed boolean;
begin
    if uid is null then raise exception 'Sign in required'; end if;
    select * into l from public.learners
      where id = p_learner
        and (user_id = uid or parent_user_id = uid)
        and social_only = false
        and not (user_id = uid and public.is_admin());
    if not found then raise exception 'Learner not found'; end if;
    if p_new not in ('beg', 'int', 'pro') then raise exception 'Invalid difficulty'; end if;
    if p_new = l.current_diff then return 'unchanged'; end if;

    allowed := p_new = l.start_diff
        or p_new = any (l.completed_diffs)
        or (p_new = 'int' and 'beg' = any (l.completed_diffs))
        or (p_new = 'pro' and 'int' = any (l.completed_diffs))
        or ('pro' = any (l.completed_diffs));
    if allowed then
        update public.learners set current_diff = p_new where id = p_learner;
        return 'switched';
    end if;

    if p_confirm is distinct from 'RESET MY PROGRESS' then
        raise exception 'Type RESET MY PROGRESS to confirm. This starts the learner over at the new difficulty.';
    end if;
    delete from public.leaderboard_entries where learner_id = p_learner;
    delete from public.progress_records where learner_id = p_learner;
    update public.learners set current_diff = p_new, start_diff = p_new, completed_diffs = '{}' where id = p_learner;
    return 'reset';
end $function$;

create or replace function public.submit_leaderboard_score(p_learner_id uuid, p_path text, p_diff text, p_display_name text default null::text, p_chapters integer default 0)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    uid uuid := auth.uid();
    lrn public.learners%rowtype;
    prog_json jsonb;
    rec record;
    stars integer := 0;
    seen_chapters integer[] := array[]::integer[];
    ch integer;
    chapters integer;
    test_flag boolean;
    alias text;
begin
    if uid is null then raise exception 'Sign in required'; end if;
    if p_path not in ('g16', 'g710', 'g1112', 'adult') or p_diff not in ('beg', 'int', 'pro') then
        raise exception 'Invalid path or difficulty';
    end if;

    select * into lrn from public.learners
    where id = p_learner_id
      and (user_id = uid or parent_user_id = uid)
      and social_only = false
      and not (user_id = uid and public.is_admin());
    if not found then raise exception 'Learner not found'; end if;

    select prog into prog_json from public.progress_records
    where learner_id = p_learner_id and learning_path = p_path and game_diff = p_diff;
    if prog_json is null then raise exception 'No saved progress yet'; end if;

    for rec in select key, value from jsonb_each(prog_json) loop
        if rec.key ~ '^[0-9]{1,2}-[0-9]{1,2}$'
           and jsonb_typeof(rec.value) = 'number'
           and (rec.value #>> '{}') ~ '^[1-3]$' then
            ch := split_part(rec.key, '-', 1)::integer;
            if ch <= 29 then
                stars := stars + (rec.value #>> '{}')::integer;
                if not (ch = any (seen_chapters)) then seen_chapters := seen_chapters || ch; end if;
            end if;
        end if;
    end loop;

    chapters := least(greatest(coalesce(p_chapters, 0), 0), coalesce(array_length(seen_chapters, 1), 0));

    test_flag := coalesce((select is_test_account from public.profiles where id = uid), false)
                 or coalesce(lrn.is_test, false);
    alias := left(btrim(coalesce(nullif(btrim(p_display_name), ''), lrn.name, 'Pilot')), 32);
    if alias = '' then alias := 'Pilot'; end if;

    insert into public.leaderboard_entries as e
        (learner_id, user_id, display_name, learning_path, game_diff, total_score, total_stars, chapters_cleared, is_test)
    values (p_learner_id, uid, alias, p_path, p_diff, stars * 100, stars, chapters, test_flag)
    on conflict (learner_id, learning_path, game_diff) do update
        set display_name = excluded.display_name,
            total_score = excluded.total_score,
            total_stars = excluded.total_stars,
            chapters_cleared = excluded.chapters_cleared,
            is_test = excluded.is_test

        where e.total_score is distinct from excluded.total_score
           or e.total_stars is distinct from excluded.total_stars
           or e.chapters_cleared is distinct from excluded.chapters_cleared
           or e.display_name is distinct from excluded.display_name
           or e.is_test is distinct from excluded.is_test;

    return jsonb_build_object('score', stars * 100, 'stars', stars, 'chapters', chapters);
end $function$;

create or replace function public.player_lifeline(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r record;
begin
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  select id, assigned_path, lifeline, lifeline_max, lifeline_day
    into r from public.learners
   where id = p_learner_id
     and (user_id = auth.uid() or parent_user_id = auth.uid() or public.is_admin())
     and social_only = false
     and not (user_id = auth.uid() and public.is_admin());
  if r.id is null then raise exception 'Not allowed.'; end if;
  return jsonb_build_object(
    'learner_id', r.id,
    'path', r.assigned_path,
    'left', coalesce(r.lifeline, 0),
    'max', coalesce(r.lifeline_max, 3),
    'day', r.lifeline_day
  );
end;
$function$;

create or replace function public.player_drain_lifeline(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r record;
  today_str text := to_char(now() at time zone 'utc', 'YYYY-MM-DD');
begin
  if auth.uid() is null then raise exception 'Sign in required.'; end if;
  update public.learners
     set lifeline = greatest(0,
           case
             when lifeline_day is distinct from today_str
             then coalesce(lifeline_max, case assigned_path when 'g16' then 7 when 'g710' then 5 when 'g1112' then 4 else 3 end) - 1
             else coalesce(lifeline, 0) - 1
           end),
         lifeline_day = today_str
   where id = p_learner_id
     and (user_id = auth.uid() or parent_user_id = auth.uid())
     and social_only = false
     and not (user_id = auth.uid() and public.is_admin())
  returning id, assigned_path, lifeline, lifeline_max, lifeline_day into r;
  if r.id is null then
    return public.player_lifeline(p_learner_id);
  end if;
  return jsonb_build_object(
    'learner_id', r.id, 'path', r.assigned_path,
    'left', r.lifeline, 'max', r.lifeline_max, 'day', r.lifeline_day
  );
end;
$function$;

create or replace function public.admin_lifelines()
returns table(learner_id uuid, player_id text, name text, path text,
              left int, max int, day text)
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required.';
  end if;
  return query
    select l.id, l.player_id, l.name, l.assigned_path,
           coalesce(l.lifeline, 0), coalesce(l.lifeline_max, 3), l.lifeline_day
      from public.learners l
     where not l.is_test
       and social_only = false
     order by l.name;
end;
$function$;

create or replace function public.admin_refresh_lifeline(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r record;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required.';
  end if;
  update public.learners
     set lifeline = coalesce(lifeline_max,
           case assigned_path when 'g16' then 7 when 'g710' then 5
                               when 'g1112' then 4 else 3 end),
         lifeline_day = to_char(now() at time zone 'utc', 'YYYY-MM-DD')
   where id = p_learner_id
     and social_only = false
  returning id, assigned_path, lifeline, lifeline_max, lifeline_day into r;
  if r.id is null then raise exception 'Learner not found.'; end if;
  return jsonb_build_object(
    'learner_id', r.id, 'path', r.assigned_path,
    'left', r.lifeline, 'max', r.lifeline_max, 'day', r.lifeline_day
  );
end;
$function$;

create or replace function public.educator_delete_learner(p_learner uuid, p_confirm text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    uid uuid := auth.uid();
    l public.learners%rowtype;
begin
    if uid is null then raise exception 'Sign in required'; end if;
    select * into l from public.learners
      where id = p_learner
        and parent_user_id = uid
        and created_by_educator
        and user_id <> uid
        and social_only = false;
    if not found then raise exception 'Learner not found'; end if;
    if upper(btrim(coalesce(p_confirm, ''))) <> l.player_id then
        raise exception 'Type the learner''s Player ID exactly to confirm.';
    end if;
    delete from auth.users where id = l.user_id;
    return 'deleted';
end $function$;

create or replace function public.guard_leaderboard_entry()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  t boolean;
begin
  if exists (
    select 1
    from public.learners l
    where l.id = new.learner_id
      and (
        l.social_only = true
        or exists (
          select 1
          from public.site_owner owner
          where owner.user_id = l.user_id
        )
      )
  ) or (
    tg_op = 'UPDATE'
    and exists (
      select 1
      from public.learners l
      where l.id = old.learner_id
        and l.social_only = true
    )
  ) then
    raise exception 'Social learners and administrator-owned profiles cannot appear on leaderboards.';
  end if;

  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.learner_id := old.learner_id;
    new.learning_path := old.learning_path;
    new.game_diff := old.game_diff;
  else
    new.user_id := auth.uid();
  end if;

  select (coalesce((select is_test_account from public.profiles where id = auth.uid()), false)
          or coalesce(l.is_test, false))
    into t from public.learners l where l.id = new.learner_id;
  new.is_test := coalesce(t, false);

  new.display_name := left(btrim(coalesce(new.display_name, '')), 32);
  if new.display_name = '' then new.display_name := 'Pilot'; end if;

  if new.total_score < 0 or new.total_score > 1000000
     or new.total_stars < 0 or new.total_stars > 1000
     or new.chapters_cleared < 0 or new.chapters_cleared > 40 then
    raise exception 'Score values are outside the allowed range.';
  end if;
  return new;
end $function$;

create or replace function public.sync_leaderboard_public_entry()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if tg_op = 'DELETE' then
    delete from public.leaderboard_public where id = old.id;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.id <> new.id then
    delete from public.leaderboard_public where id = old.id;
  end if;

  insert into public.leaderboard_public (
    id, learner_id, display_name, learning_path, game_diff,
    total_score, total_stars, chapters_cleared, updated_at,
    player_id, badges, is_test, avatar
  )
  select
    e.id, e.learner_id, e.display_name, e.learning_path, e.game_diff,
    e.total_score, e.total_stars, e.chapters_cleared, e.updated_at,
    l.player_id,
    coalesce((
      select case when jsonb_typeof(pr.badges) = 'array'
                  then jsonb_array_length(pr.badges) else 0 end
      from public.progress_records pr
      where pr.learner_id = e.learner_id
        and pr.learning_path = e.learning_path
        and pr.game_diff = e.game_diff
      limit 1
    ), 0),
    coalesce(e.is_test, false),
    l.avatar
  from public.leaderboard_entries e
  join public.learners l on l.id = e.learner_id
  where e.id = new.id
    and l.social_only = false
    and not exists (
      select 1
      from public.site_owner owner
      where owner.user_id = l.user_id
    )
  on conflict (id) do update set
    learner_id = excluded.learner_id,
    display_name = excluded.display_name,
    learning_path = excluded.learning_path,
    game_diff = excluded.game_diff,
    total_score = excluded.total_score,
    total_stars = excluded.total_stars,
    chapters_cleared = excluded.chapters_cleared,
    updated_at = excluded.updated_at,
    player_id = excluded.player_id,
    badges = excluded.badges,
    is_test = excluded.is_test,
    avatar = excluded.avatar;

  if not exists (
    select 1
    from public.leaderboard_entries e
    join public.learners l on l.id = e.learner_id
    where e.id = new.id
      and l.social_only = false
      and not exists (
        select 1
        from public.site_owner owner
        where owner.user_id = l.user_id
      )
  ) then
    delete from public.leaderboard_public where id = new.id;
  end if;

  return new;
end;
$function$;

create or replace function public.sync_leaderboard_public_player()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if tg_op = 'UPDATE' then
    if new.social_only or exists (
      select 1
      from public.site_owner owner
      where owner.user_id = new.user_id
    ) then
      delete from public.leaderboard_public where learner_id = new.id;
    else
      update public.leaderboard_public
      set player_id = new.player_id,
          avatar = new.avatar
      where learner_id = new.id;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    delete from public.leaderboard_public where learner_id = old.id;
    return old;
  end if;
  return new;
end;
$function$;

create or replace function public.is_rankable_learner(p_learner_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select exists (
    select 1
    from public.learners learner
    where learner.id = p_learner_id
      and learner.social_only = false
      and not exists (
        select 1
        from public.site_owner owner
        where owner.user_id = learner.user_id
      )
  );
$function$;

revoke all on function public.is_rankable_learner(uuid) from public;
grant execute on function public.is_rankable_learner(uuid) to anon, authenticated, service_role;

create or replace view public.public_leaderboard with (security_invoker = true) as
  select id, display_name, learning_path, game_diff, total_score, total_stars,
         chapters_cleared, updated_at, player_id, badges, learner_id, avatar
    from public.leaderboard_public
   where is_test = false
     and public.is_rankable_learner(learner_id);

grant select (learner_id) on table public.leaderboard_public to anon;
grant select (learner_id) on table public.leaderboard_public to authenticated;

delete from public.leaderboard_public projection
using public.leaderboard_entries entry
join public.learners learner on learner.id = entry.learner_id
where projection.id = entry.id
  and (
    learner.social_only
    or exists (
      select 1
      from public.site_owner owner
      where owner.user_id = learner.user_id
    )
  );

drop policy if exists "Admins can view all learners" on public.learners;
create policy "Admins can view all learners" on public.learners
  as permissive for select to public
  using (is_admin() and social_only = false);

drop policy if exists "Learners readable by owner or parent" on public.learners;
create policy "Learners readable by owner or parent" on public.learners
  as permissive for select to public
  using (
    social_only = false
    and (auth.uid() = user_id or auth.uid() = parent_user_id)
  );

drop policy if exists "Learners deletable by owner or parent" on public.learners;
create policy "Learners deletable by owner or parent" on public.learners
  as permissive for delete to public
  using (
    social_only = false
    and not (user_id = auth.uid() and public.is_admin())
    and (auth.uid() = user_id or auth.uid() = parent_user_id)
  );

drop policy if exists friend_requests_select on public.friend_requests;
create policy friend_requests_select on public.friend_requests
  for select to authenticated
  using (
    auth.uid() is not null
    and (
      public.friends_caller_id(friend_requests.requester_id) is not null
      or public.friends_caller_id(friend_requests.recipient_id) is not null
    )
    and public.is_friends_learner(friend_requests.requester_id)
    and public.is_friends_learner(friend_requests.recipient_id)
  );

drop policy if exists friendships_select on public.friendships;
create policy friendships_select on public.friendships
  for select to authenticated
  using (
    auth.uid() is not null
    and (
      public.friends_caller_id(friendships.user_id) is not null
      or public.friends_caller_id(friendships.friend_id) is not null
    )
    and public.is_friends_learner(friendships.user_id)
    and public.is_friends_learner(friendships.friend_id)
  );

drop policy if exists friend_notifications_select on public.friend_notifications;
create policy friend_notifications_select on public.friend_notifications
  for select to authenticated
  using (
    auth.uid() is not null
    and public.friends_caller_id(friend_notifications.learner_id) is not null
    and public.is_friends_learner(friend_notifications.learner_id)
    and (
      friend_notifications.actor_id is null
      or public.is_friends_learner(friend_notifications.actor_id)
    )
  );

drop policy if exists "Progress deletable by owner or parent" on public.progress_records;
create policy "Progress deletable by owner or parent" on public.progress_records
  for delete to public
  using (
    exists (
      select 1
      from public.learners learner
      where learner.id = progress_records.learner_id
        and learner.social_only = false
        and not (learner.user_id = auth.uid() and public.is_admin())
        and (
          learner.user_id = auth.uid()
          or learner.parent_user_id = auth.uid()
        )
    )
  );

drop policy if exists "Progress insertable by owner or parent" on public.progress_records;
create policy "Progress insertable by owner or parent" on public.progress_records
  for insert to public
  with check (
    exists (
      select 1
      from public.learners learner
      where learner.id = progress_records.learner_id
        and learner.social_only = false
        and not (learner.user_id = auth.uid() and public.is_admin())
        and (
          learner.user_id = auth.uid()
          or learner.parent_user_id = auth.uid()
        )
    )
  );

drop policy if exists "Progress updatable by owner or parent" on public.progress_records;
create policy "Progress updatable by owner or parent" on public.progress_records
  for update to public
  using (
    exists (
      select 1
      from public.learners learner
      where learner.id = progress_records.learner_id
        and learner.social_only = false
        and not (learner.user_id = auth.uid() and public.is_admin())
        and (
          learner.user_id = auth.uid()
          or learner.parent_user_id = auth.uid()
        )
    )
  )
  with check (
    exists (
      select 1
      from public.learners learner
      where learner.id = progress_records.learner_id
        and learner.social_only = false
        and not (learner.user_id = auth.uid() and public.is_admin())
        and (
          learner.user_id = auth.uid()
          or learner.parent_user_id = auth.uid()
        )
    )
  );

drop policy if exists "Learners update own bonus progress" on public.bonus_progress;
create policy "Learners update own bonus progress" on public.bonus_progress
  for update to public
  using (
    exists (
      select 1
      from public.learners l
      where l.id = bonus_progress.learner_id
        and l.user_id = auth.uid()
        and l.social_only = false
        and not (l.user_id = auth.uid() and public.is_admin())
    )
  )
  with check (
    exists (
      select 1
      from public.learners l
      where l.id = bonus_progress.learner_id
        and l.user_id = auth.uid()
        and l.social_only = false
        and not (l.user_id = auth.uid() and public.is_admin())
    )
  );

drop policy if exists "Learners write own bonus progress" on public.bonus_progress;
create policy "Learners write own bonus progress" on public.bonus_progress
  for insert to public
  with check (
    exists (
      select 1
      from public.learners l
      where l.id = bonus_progress.learner_id
        and l.user_id = auth.uid()
        and l.social_only = false
        and not (l.user_id = auth.uid() and public.is_admin())
    )
  );

commit;
