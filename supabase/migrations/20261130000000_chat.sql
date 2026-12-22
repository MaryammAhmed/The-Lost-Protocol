begin;

create table if not exists public.chat_parent_settings (
  learner_id uuid primary key references public.learners(id) on delete cascade,
  enabled boolean not null default false,
  updated_by uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  title text,
  created_by uuid not null references public.learners(id) on delete cascade,
  dm_low uuid references public.learners(id) on delete cascade,
  dm_high uuid references public.learners(id) on delete cascade,
  state text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz,
  constraint chat_conversations_kind_check check (kind in ('dm', 'group')),
  constraint chat_conversations_state_check check (state in ('forming', 'active', 'archived')),
  constraint chat_conversations_shape_check check (
    (kind = 'dm' and dm_low is not null and dm_high is not null and dm_low < dm_high and title is null)
    or
    (kind = 'group' and dm_low is null and dm_high is null and char_length(btrim(title)) between 1 and 60)
  )
);

create unique index if not exists chat_conversations_active_dm_pair
  on public.chat_conversations (dm_low, dm_high)
  where kind = 'dm' and state = 'active';

create index if not exists chat_conversations_updated_idx
  on public.chat_conversations (updated_at desc);

create table if not exists public.chat_members (
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  learner_id uuid not null references public.learners(id) on delete cascade,
  role text not null default 'member',
  last_read_message_id bigint not null default 0,
  muted_until timestamptz,
  archived_at timestamptz,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (conversation_id, learner_id),
  constraint chat_members_role_check check (role in ('owner', 'member'))
);

create index if not exists chat_members_active_idx
  on public.chat_members (learner_id, conversation_id)
  where left_at is null;

create table if not exists public.chat_invites (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  invited_by uuid not null references public.learners(id) on delete cascade,
  invited_learner_id uuid not null references public.learners(id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  responded_at timestamptz,
  constraint chat_invites_status_check check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  constraint chat_invites_distinct_check check (invited_by <> invited_learner_id)
);

create unique index if not exists chat_invites_one_pending
  on public.chat_invites (conversation_id, invited_learner_id)
  where status = 'pending';

create index if not exists chat_invites_inbox_idx
  on public.chat_invites (invited_learner_id, status, created_at desc);

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  sender_id uuid not null references public.learners(id) on delete cascade,
  body text not null,
  client_id uuid not null,
  created_at timestamptz not null default now(),
  hidden_at timestamptz,
  hidden_by uuid references public.learners(id) on delete set null,
  constraint chat_messages_body_check check (char_length(body) between 1 and 1000)
);

create unique index if not exists chat_messages_idempotency
  on public.chat_messages (conversation_id, sender_id, client_id);

create index if not exists chat_messages_conversation_idx
  on public.chat_messages (conversation_id, id desc);

create index if not exists chat_messages_sender_idx
  on public.chat_messages (sender_id, created_at desc);

create table if not exists public.chat_blocks (
  blocker_id uuid not null references public.learners(id) on delete cascade,
  blocked_id uuid not null references public.learners(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint chat_blocks_distinct_check check (blocker_id <> blocked_id)
);

create table if not exists public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.learners(id) on delete cascade,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  message_id bigint references public.chat_messages(id) on delete set null,
  reported_learner_id uuid not null references public.learners(id) on delete cascade,
  category text not null,
  details text not null,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  resolution_note text,
  constraint chat_reports_category_check check (category in ('bullying', 'harassment', 'hate', 'sexual', 'threat', 'spam', 'other')),
  constraint chat_reports_status_check check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  constraint chat_reports_details_check check (char_length(details) between 1 and 1000)
);

create index if not exists chat_reports_queue_idx
  on public.chat_reports (status, created_at);

create table if not exists public.chat_moderation_audit (
  id bigint generated always as identity primary key,
  report_id uuid references public.chat_reports(id) on delete set null,
  admin_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_clear_requests (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  requested_by uuid not null references public.learners(id) on delete cascade,
  status text not null default 'pending',
  member_snapshot uuid[] not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  responded_at timestamptz,
  cleared_through_id bigint,
  cleared_count integer not null default 0,
  cleared_at timestamptz,
  constraint chat_clear_requests_status_check check (status in ('pending', 'approved', 'declined', 'cancelled', 'expired'))
);

create unique index if not exists chat_clear_requests_one_pending
  on public.chat_clear_requests (conversation_id)
  where status = 'pending';

create table if not exists public.chat_clear_approvals (
  request_id uuid not null references public.chat_clear_requests(id) on delete cascade,
  learner_id uuid not null references public.learners(id) on delete cascade,
  approved_at timestamptz not null default now(),
  primary key (request_id, learner_id)
);

create table if not exists public.chat_rate_events (
  id bigint generated always as identity primary key,
  learner_id uuid not null references public.learners(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now(),
  constraint chat_rate_events_action_check check (action in ('message_minute', 'message_day', 'group_day', 'invite_day', 'report_day'))
);

create index if not exists chat_rate_events_lookup_idx
  on public.chat_rate_events (learner_id, action, created_at desc);

create table if not exists public.chat_blocked_terms (
  term text primary key,
  severity text not null,
  constraint chat_blocked_terms_severity_check check (severity in ('censor', 'block'))
);

insert into public.chat_blocked_terms (term, severity) values
  ('damn', 'censor'),
  ('crap', 'censor'),
  ('idiot', 'censor'),
  ('stupid', 'censor'),
  ('fuck', 'block'),
  ('shit', 'block'),
  ('bitch', 'block'),
  ('bastard', 'block'),
  ('asshole', 'block'),
  ('dick', 'block'),
  ('pussy', 'block'),
  ('slut', 'block'),
  ('whore', 'block'),
  ('cunt', 'block'),
  ('motherfucker', 'block'),
  ('faggot', 'block'),
  ('nigger', 'block'),
  ('retard', 'block'),
  ('kill yourself', 'block'),
  ('kys', 'block'),
  ('غبي', 'censor'),
  ('حمار', 'censor'),
  ('تافه', 'censor'),
  ('كلب', 'block'),
  ('قذر', 'block'),
  ('زاني', 'block'),
  ('عاهره', 'block'),
  ('قواده', 'block'),
  ('لوطي', 'block'),
  ('خنزير', 'block'),
  ('امك', 'block'),
  ('اخوك', 'block'),
  ('قتل نفسك', 'block')
on conflict (term) do update set severity = excluded.severity;

create or replace function public.chat_current_learner_id()
returns uuid
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select learner.id
  from public.learners learner
  join public.profiles profile on profile.id = learner.user_id
  where learner.user_id = auth.uid()
    and auth.uid() is not null
    and (
      (learner.social_only = true and public.is_admin())
      or (
        learner.social_only = false
        and profile.role = 'learner'
        and not exists (
          select 1 from public.site_owner owner where owner.user_id = learner.user_id
        )
      )
    )
  order by learner.social_only desc, learner.created_at
  limit 1;
$function$;

create or replace function public.chat_access_enabled(p_learner_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select case
    when not public.is_friends_learner(p_learner_id) then false
    when learner.created_by_educator then exists (
      select 1
      from public.chat_parent_settings setting
      where setting.learner_id = learner.id
        and setting.enabled
        and setting.updated_by = learner.parent_user_id
    )
    else coalesce(
      (select setting.enabled from public.chat_parent_settings setting where setting.learner_id = learner.id),
      true
    )
  end
  from public.learners learner
  where learner.id = p_learner_id;
$function$;

create or replace function public.chat_require_caller(p_learner_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.friends_caller_id(p_learner_id);
  if v_me is null then
    raise exception 'This learner cannot use chat.';
  end if;
  if not public.chat_access_enabled(v_me) then
    raise exception 'Chat is turned off for this learner. A parent or guardian can change chat access in the Parent and Educator area.';
  end if;
  return v_me;
end;
$function$;

create or replace function public.chat_is_member(p_conversation_id uuid, p_learner_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select public.chat_access_enabled(p_learner_id)
    and exists (
      select 1
      from public.chat_members member
      where member.conversation_id = p_conversation_id
        and member.learner_id = p_learner_id
        and member.left_at is null
    );
$function$;

create or replace function public.chat_require_member(p_conversation_id uuid, p_learner_id uuid)
returns public.chat_conversations
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_conversation public.chat_conversations%rowtype;
begin
  select * into v_conversation
  from public.chat_conversations
  where id = p_conversation_id;
  if not found then
    raise exception 'Conversation not found.';
  end if;
  if not public.chat_is_member(p_conversation_id, p_learner_id) then
    raise exception 'You are not a member of this conversation.';
  end if;
  return v_conversation;
end;
$function$;

create or replace function public.chat_consume_rate(
  p_learner_id uuid,
  p_action text,
  p_limit integer,
  p_window_seconds integer,
  p_message text
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('tlp-chat-rate:' || p_learner_id::text || ':' || p_action, 0));
  insert into public.chat_rate_events (learner_id, action)
  values (p_learner_id, p_action);
  select count(*) into v_count
  from public.chat_rate_events
  where learner_id = p_learner_id
    and action = p_action
    and created_at > now() - make_interval(secs => p_window_seconds);
  if v_count > p_limit then
    raise exception '%', p_message;
  end if;
end;
$function$;

create or replace function public.chat_filter_message(p_body text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_norm text;
  v_term text;
  v_severity text;
  v_term_norm text;
  v_before text;
  v_filtered boolean := false;
begin
  if char_length(v_body) = 0 then
    raise exception 'Write a message first.';
  end if;
  if char_length(v_body) > 1000 then
    raise exception 'Messages can be up to 1000 characters.';
  end if;

  v_norm := lower(v_body);
  v_norm := translate(
    v_norm,
    chr(8203) || chr(8204) || chr(8205) || chr(8206) || chr(8207) || chr(8234) || chr(8235) || chr(8236) || chr(8237) || chr(8238) || chr(8288) || chr(8290) || chr(8291) || chr(8292) || chr(8293) || chr(65279),
    ''
  );
  if v_norm ~* '(https?://|hxxps?://|www\.|[a-z][a-z0-9+.-]*://|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
    raise exception 'Links and email addresses are not allowed in chat.';
  end if;

  v_norm := regexp_replace(v_norm, '[أإآٱ]', 'ا', 'g');
  v_norm := regexp_replace(v_norm, 'ى', 'ي', 'g');
  v_norm := regexp_replace(v_norm, 'ة', 'ه', 'g');
  v_norm := regexp_replace(v_norm, '[ًٌٍَُِّْ]', '', 'g');
  v_norm := translate(v_norm, '0134578@$', 'oieastbas');
  v_norm := regexp_replace(v_norm, '([a-z])\1{2,}', '\1', 'g');
  v_norm := regexp_replace(v_norm, '[^[:alnum:]_]+', ' ', 'g');
  v_norm := ' ' || btrim(v_norm) || ' ';

  for v_term, v_severity in
    select term, severity from public.chat_blocked_terms order by severity desc, char_length(term) desc
  loop
    v_term_norm := v_term;
    v_term_norm := translate(v_term_norm, '0134578@$', 'oieastbas');
    v_term_norm := regexp_replace(v_term_norm, '[أإآٱ]', 'ا', 'g');
    v_term_norm := regexp_replace(v_term_norm, 'ى', 'ي', 'g');
    v_term_norm := regexp_replace(v_term_norm, 'ة', 'ه', 'g');
    v_term_norm := regexp_replace(v_term_norm, '[ًٌٍَُِّْ]', '', 'g');
    v_term_norm := regexp_replace(v_term_norm, '([a-z])\1{2,}', '\1', 'g');
    if v_norm ~ ('(^|[^[:alnum:]_])' || v_term_norm || '([^[:alnum:]_]|$)') then
      if v_severity = 'block' then
        raise exception 'This message was blocked because it contains language that is not allowed in chat.';
      end if;
      v_before := v_body;
      v_body := regexp_replace(v_body, '\m' || v_term || '\M', '[censored]', 'gi');
      if v_body = v_before then
        raise exception 'This message was blocked because it contains disguised language that is not allowed in chat.';
      end if;
      v_filtered := true;
    end if;
  end loop;

  return jsonb_build_object('body', v_body, 'filtered', v_filtered);
end;
$function$;

create or replace function public.chat_message_json(p_message_id bigint)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'id', message.id,
    'conversation_id', message.conversation_id,
    'sender_id', message.sender_id,
    'sender_name', learner.name,
    'sender_player_id', learner.player_id,
    'sender_avatar', learner.avatar,
    'body', message.body,
    'client_id', message.client_id,
    'created_at', message.created_at
  )
  from public.chat_messages message
  join public.learners learner on learner.id = message.sender_id
  where message.id = p_message_id
    and message.hidden_at is null;
$function$;

create or replace function public.chat_clear_request_json(p_request_id uuid, p_learner_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'id', request.id,
    'conversation_id', request.conversation_id,
    'requested_by', request.requested_by,
    'requester_name', learner.name,
    'status', request.status,
    'created_at', request.created_at,
    'expires_at', request.expires_at,
    'responded_at', request.responded_at,
    'cleared_at', request.cleared_at,
    'cleared_count', request.cleared_count,
    'required_count', cardinality(request.member_snapshot),
    'you_approved', exists (
      select 1 from public.chat_clear_approvals approval
      where approval.request_id = request.id and approval.learner_id = p_learner_id
    ),
    'can_respond', request.status = 'pending'
      and request.expires_at > now()
      and p_learner_id = any(request.member_snapshot),
    'approvals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'learner_id', approval.learner_id,
        'name', approver.name,
        'approved_at', approval.approved_at
      ) order by approval.approved_at)
      from public.chat_clear_approvals approval
      join public.learners approver on approver.id = approval.learner_id
      where approval.request_id = request.id
    ), '[]'::jsonb)
  )
  from public.chat_clear_requests request
  join public.learners learner on learner.id = request.requested_by
  where request.id = p_request_id;
$function$;

create or replace function public.chat_conversation_json(p_conversation_id uuid, p_learner_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'id', conversation.id,
    'kind', conversation.kind,
    'title', case
      when conversation.kind = 'dm' then other_learner.name
      else conversation.title
    end,
    'state', conversation.state,
    'created_by', conversation.created_by,
    'created_at', conversation.created_at,
    'updated_at', conversation.updated_at,
    'last_message_at', conversation.last_message_at,
    'muted', coalesce(me.muted_until > now(), false),
    'archived', me.archived_at is not null,
    'role', me.role,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'learner_id', member.learner_id,
        'name', learner.name,
        'player_id', learner.player_id,
        'avatar', learner.avatar,
        'role', member.role,
        'is_me', member.learner_id = p_learner_id,
        'joined_at', member.joined_at
      ) order by member.joined_at, member.learner_id)
      from public.chat_members member
      join public.learners learner on learner.id = member.learner_id
      where member.conversation_id = conversation.id
        and member.left_at is null
    ), '[]'::jsonb),
    'last_message', (
      select public.chat_message_json(message.id)
      from public.chat_messages message
      where message.conversation_id = conversation.id
        and message.hidden_at is null
      order by message.id desc
      limit 1
    ),
    'unread_count', (
      select count(*)
      from public.chat_messages message
      where message.conversation_id = conversation.id
        and message.hidden_at is null
        and message.sender_id <> p_learner_id
        and message.id > me.last_read_message_id
    ),
    'pending_invites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', invite.id,
        'learner_id', invite.invited_learner_id,
        'name', learner.name,
        'player_id', learner.player_id,
        'avatar', learner.avatar,
        'status', invite.status,
        'expires_at', invite.expires_at
      ) order by invite.created_at)
      from public.chat_invites invite
      join public.learners learner on learner.id = invite.invited_learner_id
      where invite.conversation_id = conversation.id
        and invite.status = 'pending'
        and invite.expires_at > now()
    ), '[]'::jsonb),
    'pending_clear', (
      select public.chat_clear_request_json(request.id, p_learner_id)
      from public.chat_clear_requests request
      where request.conversation_id = conversation.id
        and request.status = 'pending'
        and request.expires_at > now()
      limit 1
    )
  )
  from public.chat_conversations conversation
  join public.chat_members me on me.conversation_id = conversation.id and me.learner_id = p_learner_id
  left join public.chat_members other on other.conversation_id = conversation.id
    and other.learner_id = case
      when conversation.dm_low = p_learner_id then conversation.dm_high
      else conversation.dm_low
    end
    and other.left_at is null
  left join public.learners other_learner on other_learner.id = other.learner_id
  where conversation.id = p_conversation_id
    and me.left_at is null;
$function$;

create or replace function public.chat_list_conversations(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.friends_caller_id(p_learner_id);
  if v_me is null then
    raise exception 'This learner cannot use chat.';
  end if;
  if not public.chat_access_enabled(v_me) then
    return jsonb_build_object(
      'enabled', false,
      'reason', 'parent_opt_in',
      'conversations', '[]'::jsonb,
      'invites', '[]'::jsonb,
      'blocks', '[]'::jsonb
    );
  end if;

  return jsonb_build_object(
    'enabled', true,
    'conversations', coalesce((
      select jsonb_agg(public.chat_conversation_json(member.conversation_id, v_me) order by coalesce(conversation.last_message_at, conversation.created_at) desc)
      from public.chat_members member
      join public.chat_conversations conversation on conversation.id = member.conversation_id
      where member.learner_id = v_me
        and member.left_at is null
        and conversation.state <> 'archived'
    ), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', invite.id,
        'conversation_id', invite.conversation_id,
        'title', conversation.title,
        'invited_by', invite.invited_by,
        'inviter_name', inviter.name,
        'inviter_player_id', inviter.player_id,
        'inviter_avatar', inviter.avatar,
        'created_at', invite.created_at,
        'expires_at', invite.expires_at,
        'member_count', (
          select count(*) from public.chat_members member
          where member.conversation_id = invite.conversation_id and member.left_at is null
        ),
        'members', (
          select jsonb_agg(jsonb_build_object(
            'learner_id', member.learner_id,
            'name', member_learner.name,
            'player_id', member_learner.player_id,
            'avatar', member_learner.avatar,
            'role', member.role
          ) order by member.joined_at)
          from public.chat_members member
          join public.learners member_learner on member_learner.id = member.learner_id
          where member.conversation_id = invite.conversation_id and member.left_at is null
        )
      ) order by invite.created_at desc)
      from public.chat_invites invite
      join public.chat_conversations conversation on conversation.id = invite.conversation_id
      join public.learners inviter on inviter.id = invite.invited_by
      where invite.invited_learner_id = v_me
        and invite.status = 'pending'
        and invite.expires_at > now()
        and conversation.state <> 'archived'
    ), '[]'::jsonb),
    'blocks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'learner_id', block.blocked_id,
        'name', learner.name,
        'player_id', learner.player_id,
        'avatar', learner.avatar,
        'created_at', block.created_at
      ) order by block.created_at desc)
      from public.chat_blocks block
      join public.learners learner on learner.id = block.blocked_id
      where block.blocker_id = v_me
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.chat_get_conversation(
  p_learner_id uuid,
  p_conversation_id uuid,
  p_before bigint default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 100);
begin
  v_me := public.chat_require_caller(p_learner_id);
  perform public.chat_require_member(p_conversation_id, v_me);
  return jsonb_build_object(
    'conversation', public.chat_conversation_json(p_conversation_id, v_me),
    'messages', coalesce((
      select jsonb_agg(public.chat_message_json(message.id) order by message.id)
      from (
        select id
        from public.chat_messages
        where conversation_id = p_conversation_id
          and hidden_at is null
          and (p_before is null or id < p_before)
        order by id desc
        limit v_limit
      ) message
    ), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', invite.id,
        'learner_id', invite.invited_learner_id,
        'name', learner.name,
        'player_id', learner.player_id,
        'avatar', learner.avatar,
        'status', invite.status,
        'expires_at', invite.expires_at
      ) order by invite.created_at)
      from public.chat_invites invite
      join public.learners learner on learner.id = invite.invited_learner_id
      where invite.conversation_id = p_conversation_id
        and invite.status = 'pending'
        and invite.expires_at > now()
    ), '[]'::jsonb),
    'has_more', (
      select count(*) > v_limit
      from public.chat_messages
      where conversation_id = p_conversation_id
        and hidden_at is null
        and (p_before is null or id < p_before)
    )
  );
end;
$function$;

create or replace function public.chat_start_dm(p_learner_id uuid, p_friend_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_conversation_id uuid;
  v_low uuid;
  v_high uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  if p_friend_learner_id is null or p_friend_learner_id = v_me then
    raise exception 'Choose another learner.';
  end if;
  if not public.chat_access_enabled(p_friend_learner_id) then
    raise exception 'This learner is not available for chat right now.';
  end if;
  if not exists (
    select 1 from public.friendships
    where user_id = v_me and friend_id = p_friend_learner_id
  ) then
    raise exception 'You can only message friends.';
  end if;
  if exists (
    select 1 from public.chat_blocks
    where (blocker_id = v_me and blocked_id = p_friend_learner_id)
      or (blocker_id = p_friend_learner_id and blocked_id = v_me)
  ) then
    raise exception 'This learner cannot be messaged right now.';
  end if;

  v_low := least(v_me, p_friend_learner_id);
  v_high := greatest(v_me, p_friend_learner_id);
  perform pg_advisory_xact_lock(hashtextextended('tlp-chat-dm:' || v_low::text || ':' || v_high::text, 0));

  select id into v_conversation_id
  from public.chat_conversations
  where kind = 'dm' and state = 'active' and dm_low = v_low and dm_high = v_high;

  if v_conversation_id is null then
    insert into public.chat_conversations (kind, created_by, dm_low, dm_high, state)
    values ('dm', v_me, v_low, v_high, 'active')
    returning id into v_conversation_id;
    insert into public.chat_members (conversation_id, learner_id, role)
    values (v_conversation_id, v_me, 'member'), (v_conversation_id, p_friend_learner_id, 'member');
  end if;

  return public.chat_conversation_json(v_conversation_id, v_me);
end;
$function$;

create or replace function public.chat_create_group(
  p_learner_id uuid,
  p_title text,
  p_member_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_conversation_id uuid;
  v_member_id uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  if char_length(v_title) = 0 or char_length(v_title) > 60 then
    raise exception 'Group names must be 1 to 60 characters.';
  end if;
  if p_member_ids is null or cardinality(p_member_ids) < 2 or cardinality(p_member_ids) > 9 then
    raise exception 'Choose 2 to 9 friends for a group of 3 to 10 learners.';
  end if;
  if array_position(p_member_ids, null) is not null
    or cardinality(array(select distinct unnest(p_member_ids))) <> cardinality(p_member_ids) then
    raise exception 'Choose each friend only once.';
  end if;
  if v_me = any(p_member_ids) then
    raise exception 'You are already in the group.';
  end if;
  if exists (
    select 1 from unnest(p_member_ids) member_id
    where not public.chat_access_enabled(member_id)
      or not exists (select 1 from public.friendships where user_id = v_me and friend_id = member_id)
      or exists (
        select 1 from public.chat_blocks
        where (blocker_id = v_me and blocked_id = member_id)
          or (blocker_id = member_id and blocked_id = v_me)
      )
  ) then
    raise exception 'Every invited learner must be an available friend.';
  end if;

  perform public.chat_consume_rate(v_me, 'group_day', 5, 86400, 'You can create up to 5 groups per day.');
  insert into public.chat_conversations (kind, title, created_by, state)
  values ('group', v_title, v_me, 'forming')
  returning id into v_conversation_id;
  insert into public.chat_members (conversation_id, learner_id, role)
  values (v_conversation_id, v_me, 'owner');

  for v_member_id in select distinct unnest(p_member_ids) loop
    perform public.chat_consume_rate(v_me, 'invite_day', 20, 86400, 'You can send up to 20 group invitations per day.');
    insert into public.chat_invites (conversation_id, invited_by, invited_learner_id)
    values (v_conversation_id, v_me, v_member_id);
  end loop;

  return public.chat_conversation_json(v_conversation_id, v_me);
end;
$function$;

create or replace function public.chat_invite_to_group(
  p_learner_id uuid,
  p_conversation_id uuid,
  p_learner_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_conversation public.chat_conversations%rowtype;
  v_member_id uuid;
  v_slots integer;
begin
  v_me := public.chat_require_caller(p_learner_id);
  v_conversation := public.chat_require_member(p_conversation_id, v_me);
  if v_conversation.kind <> 'group' or v_conversation.state = 'archived' then
    raise exception 'This group is not available.';
  end if;
  if not exists (
    select 1 from public.chat_members
    where conversation_id = p_conversation_id and learner_id = v_me and left_at is null and role = 'owner'
  ) then
    raise exception 'Only the group owner can invite learners.';
  end if;
  if p_learner_ids is null or cardinality(p_learner_ids) = 0 or cardinality(p_learner_ids) > 9 then
    raise exception 'Choose at least one friend to invite.';
  end if;
  if array_position(p_learner_ids, null) is not null
    or cardinality(array(select distinct unnest(p_learner_ids))) <> cardinality(p_learner_ids) then
    raise exception 'Choose each friend only once.';
  end if;

  select 10 - count(*) into v_slots
  from (
    select learner_id from public.chat_members
    where conversation_id = p_conversation_id and left_at is null
    union
    select invited_learner_id from public.chat_invites
    where conversation_id = p_conversation_id and status = 'pending' and expires_at > now()
  ) reserved;
  if cardinality(p_learner_ids) > v_slots then
    raise exception 'This group can have at most 10 learners, including pending invitations.';
  end if;

  for v_member_id in select distinct unnest(p_learner_ids) loop
    if v_member_id = v_me
      or not public.chat_access_enabled(v_member_id)
      or not exists (select 1 from public.friendships where user_id = v_me and friend_id = v_member_id)
      or exists (
        select 1
        from public.chat_members member
        cross join public.chat_blocks block
        where member.conversation_id = p_conversation_id
          and member.left_at is null
          and block.blocker_id = member.learner_id
          and block.blocked_id = v_member_id
      )
      or exists (
        select 1
        from public.chat_members member
        cross join public.chat_blocks block
        where member.conversation_id = p_conversation_id
          and member.left_at is null
          and block.blocker_id = v_member_id
          and block.blocked_id = member.learner_id
      ) then
      raise exception 'Every invited learner must be an available friend who is not blocked in this group.';
    end if;
    perform public.chat_consume_rate(v_me, 'invite_day', 20, 86400, 'You can send up to 20 group invitations per day.');
    insert into public.chat_invites (conversation_id, invited_by, invited_learner_id)
    values (p_conversation_id, v_me, v_member_id)
    on conflict do nothing;
  end loop;

  return public.chat_conversation_json(p_conversation_id, v_me);
end;
$function$;

create or replace function public.chat_respond_invite(p_learner_id uuid, p_invite_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_invite public.chat_invites%rowtype;
  v_member_count integer;
begin
  v_me := public.chat_require_caller(p_learner_id);
  select * into v_invite from public.chat_invites where id = p_invite_id for update;
  if not found then
    raise exception 'Invitation not found.';
  end if;
  if v_invite.invited_learner_id <> v_me then
    raise exception 'This invitation is not for you.';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'This invitation has already been answered.';
  end if;
  if v_invite.expires_at <= now() then
    update public.chat_invites set status = 'expired', responded_at = now() where id = p_invite_id;
    raise exception 'This invitation has expired.';
  end if;
  if not exists (select 1 from public.chat_conversations where id = v_invite.conversation_id and state <> 'archived') then
    raise exception 'This group is no longer available.';
  end if;
  if exists (
    select 1
    from public.chat_members member
    cross join public.chat_blocks block
    where member.conversation_id = v_invite.conversation_id
      and member.left_at is null
      and (
        (block.blocker_id = member.learner_id and block.blocked_id = v_me)
        or (block.blocker_id = v_me and block.blocked_id = member.learner_id)
      )
  ) then
    raise exception 'This group is not available because a member is blocked.';
  end if;

  update public.chat_invites
  set status = case when p_accept then 'accepted' else 'declined' end,
      responded_at = now()
  where id = p_invite_id;

  if p_accept then
    insert into public.chat_members (conversation_id, learner_id, role)
    values (v_invite.conversation_id, v_me, 'member')
    on conflict (conversation_id, learner_id) do update set left_at = null, joined_at = now();
    update public.chat_members
    set last_read_message_id = (
      select coalesce(max(id), 0) from public.chat_messages where conversation_id = v_invite.conversation_id and hidden_at is null
    )
    where conversation_id = v_invite.conversation_id and learner_id = v_me;
    select count(*) into v_member_count
    from public.chat_members
    where conversation_id = v_invite.conversation_id and left_at is null;
    if v_member_count >= 3 then
      update public.chat_conversations set state = 'active' where id = v_invite.conversation_id and state = 'forming';
    end if;
    return public.chat_conversation_json(v_invite.conversation_id, v_me);
  end if;

  return jsonb_build_object('accepted', false);
end;
$function$;

create or replace function public.chat_leave_group(p_learner_id uuid, p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_conversation public.chat_conversations%rowtype;
  v_next_owner uuid;
  v_count integer;
begin
  v_me := public.chat_require_caller(p_learner_id);
  v_conversation := public.chat_require_member(p_conversation_id, v_me);
  if v_conversation.kind <> 'group' then
    raise exception 'Direct conversations cannot be left. Block the learner or clear the chat instead.';
  end if;

  perform public.chat_expire_clear_requests(p_conversation_id);
  if exists (
    select 1 from public.chat_members
    where conversation_id = p_conversation_id and learner_id = v_me and role = 'owner' and left_at is null
  ) then
    select learner_id into v_next_owner
    from public.chat_members
    where conversation_id = p_conversation_id and learner_id <> v_me and left_at is null
    order by joined_at, learner_id
    limit 1;
    if v_next_owner is not null then
      update public.chat_members set role = 'owner'
      where conversation_id = p_conversation_id and learner_id = v_next_owner;
      update public.chat_members set role = 'member'
      where conversation_id = p_conversation_id and learner_id = v_me;
    end if;
  end if;

  update public.chat_members set left_at = now() where conversation_id = p_conversation_id and learner_id = v_me;
  update public.chat_invites set status = 'revoked', responded_at = now()
  where conversation_id = p_conversation_id and invited_by = v_me and status = 'pending';

  select count(*) into v_count from public.chat_members
  where conversation_id = p_conversation_id and left_at is null;
  if v_count < 3 then
    update public.chat_conversations set state = 'archived' where id = p_conversation_id;
  end if;
  return jsonb_build_object('left', true);
end;
$function$;

create or replace function public.chat_remove_group_member(
  p_learner_id uuid,
  p_conversation_id uuid,
  p_member_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_conversation public.chat_conversations%rowtype;
  v_count integer;
begin
  v_me := public.chat_require_caller(p_learner_id);
  v_conversation := public.chat_require_member(p_conversation_id, v_me);
  if v_conversation.kind <> 'group' or v_conversation.state = 'archived' then
    raise exception 'This group is not available.';
  end if;
  if not exists (
    select 1 from public.chat_members
    where conversation_id = p_conversation_id and learner_id = v_me and role = 'owner' and left_at is null
  ) then
    raise exception 'Only the group owner can remove members.';
  end if;
  if p_member_id = v_me then
    raise exception 'Use Leave group instead of removing yourself.';
  end if;
  if not exists (
    select 1 from public.chat_members
    where conversation_id = p_conversation_id and learner_id = p_member_id and left_at is null
  ) then
    raise exception 'That learner is not in this group.';
  end if;

  perform public.chat_expire_clear_requests(p_conversation_id);
  update public.chat_members set left_at = now() where conversation_id = p_conversation_id and learner_id = p_member_id;
  update public.chat_invites set status = 'revoked', responded_at = now()
  where conversation_id = p_conversation_id and invited_by = p_member_id and status = 'pending';
  select count(*) into v_count from public.chat_members
  where conversation_id = p_conversation_id and left_at is null;
  if v_count < 3 then
    update public.chat_conversations set state = 'archived' where id = p_conversation_id;
  end if;
  return public.chat_conversation_json(p_conversation_id, v_me);
end;
$function$;

create or replace function public.chat_send_message(
  p_learner_id uuid,
  p_conversation_id uuid,
  p_body text,
  p_client_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_conversation public.chat_conversations%rowtype;
  v_filtered jsonb;
  v_message_id bigint;
begin
  v_me := public.chat_require_caller(p_learner_id);
  v_conversation := public.chat_require_member(p_conversation_id, v_me);
  if v_conversation.state <> 'active' then
    raise exception 'This conversation is not open for messages.';
  end if;
  if p_client_id is null then
    raise exception 'A message identifier is required.';
  end if;
  select id into v_message_id
  from public.chat_messages
  where conversation_id = p_conversation_id and sender_id = v_me and client_id = p_client_id;
  if v_message_id is not null then
    return jsonb_build_object('message', public.chat_message_json(v_message_id), 'filtered', false);
  end if;
  if exists (
    select 1 from public.chat_members member
    where member.conversation_id = p_conversation_id
      and member.left_at is null
      and not public.chat_access_enabled(member.learner_id)
  ) then
    raise exception 'Chat is paused because a member''s parent or guardian turned it off.';
  end if;
  if exists (
    select 1
    from public.chat_members member
    cross join public.chat_blocks block
    where member.conversation_id = p_conversation_id
      and member.left_at is null
      and member.learner_id <> v_me
      and (
        (block.blocker_id = v_me and block.blocked_id = member.learner_id)
        or (block.blocker_id = member.learner_id and block.blocked_id = v_me)
      )
  ) then
    raise exception 'This conversation is unavailable because a learner was blocked.';
  end if;

  perform public.chat_consume_rate(v_me, 'message_minute', 10, 60, 'You can send up to 10 messages per minute. Wait a moment and try again.');
  perform public.chat_consume_rate(v_me, 'message_day', 500, 86400, 'You can send up to 500 messages per day.');
  v_filtered := public.chat_filter_message(p_body);

  insert into public.chat_messages (conversation_id, sender_id, body, client_id)
  values (p_conversation_id, v_me, v_filtered->>'body', p_client_id)
  on conflict (conversation_id, sender_id, client_id) do nothing
  returning id into v_message_id;

  if v_message_id is null then
    select id into v_message_id
    from public.chat_messages
    where conversation_id = p_conversation_id and sender_id = v_me and client_id = p_client_id;
  else
    update public.chat_conversations
    set last_message_at = now(), updated_at = now()
    where id = p_conversation_id;
  end if;

  return jsonb_build_object('message', public.chat_message_json(v_message_id), 'filtered', coalesce((v_filtered->>'filtered')::boolean, false));
end;
$function$;

create or replace function public.chat_mark_read(
  p_learner_id uuid,
  p_conversation_id uuid,
  p_message_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_latest bigint;
  v_read bigint;
begin
  v_me := public.chat_require_caller(p_learner_id);
  perform public.chat_require_member(p_conversation_id, v_me);
  select coalesce(max(id), 0) into v_latest from public.chat_messages where conversation_id = p_conversation_id and hidden_at is null;
  update public.chat_members
  set last_read_message_id = greatest(last_read_message_id, coalesce(p_message_id, v_latest))
  where conversation_id = p_conversation_id and learner_id = v_me
  returning last_read_message_id into v_read;
  return jsonb_build_object('read', true, 'last_read_message_id', v_read);
end;
$function$;

create or replace function public.chat_set_muted(p_learner_id uuid, p_conversation_id uuid, p_muted boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  perform public.chat_require_member(p_conversation_id, v_me);
  update public.chat_members
  set muted_until = case when p_muted then 'infinity'::timestamptz else null end
  where conversation_id = p_conversation_id and learner_id = v_me;
  return jsonb_build_object('muted', coalesce(p_muted, false));
end;
$function$;

create or replace function public.chat_archive_conversation(p_learner_id uuid, p_conversation_id uuid, p_archived boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  perform public.chat_require_member(p_conversation_id, v_me);
  update public.chat_members
  set archived_at = case when p_archived then now() else null end
  where conversation_id = p_conversation_id and learner_id = v_me;
  return jsonb_build_object('archived', coalesce(p_archived, false));
end;
$function$;

create or replace function public.chat_block_learner(p_learner_id uuid, p_blocked_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  if p_blocked_id is null or p_blocked_id = v_me or not public.is_friends_learner(p_blocked_id) then
    raise exception 'Choose another learner to block.';
  end if;
  insert into public.chat_blocks (blocker_id, blocked_id) values (v_me, p_blocked_id)
  on conflict do nothing;
  perform public.chat_cleanup_pair(v_me, p_blocked_id);
  return jsonb_build_object('blocked', true);
end;
$function$;

create or replace function public.chat_unblock_learner(p_learner_id uuid, p_blocked_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  delete from public.chat_blocks where blocker_id = v_me and blocked_id = p_blocked_id;
  return jsonb_build_object('blocked', false);
end;
$function$;

create or replace function public.chat_list_blocks(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'learner_id', block.blocked_id,
      'name', learner.name,
      'player_id', learner.player_id,
      'avatar', learner.avatar,
      'created_at', block.created_at
    ) order by block.created_at desc)
    from public.chat_blocks block
    join public.learners learner on learner.id = block.blocked_id
    where block.blocker_id = v_me
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.chat_report_message(
  p_learner_id uuid,
  p_conversation_id uuid,
  p_message_id bigint,
  p_category text,
  p_details text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_report_id uuid;
  v_sender_id uuid;
  v_details text := btrim(coalesce(p_details, ''));
begin
  v_me := public.chat_require_caller(p_learner_id);
  perform public.chat_require_member(p_conversation_id, v_me);
  select sender_id into v_sender_id
  from public.chat_messages
  where id = p_message_id and conversation_id = p_conversation_id and hidden_at is null;
  if not found then
    raise exception 'That message is no longer available to report.';
  end if;
  if v_sender_id = v_me then
    raise exception 'You cannot report your own message.';
  end if;
  if p_category not in ('bullying', 'harassment', 'hate', 'sexual', 'threat', 'spam', 'other') then
    raise exception 'Choose a report category.';
  end if;
  if char_length(v_details) = 0 or char_length(v_details) > 1000 then
    raise exception 'Report details must be 1 to 1000 characters.';
  end if;
  perform public.chat_consume_rate(v_me, 'report_day', 5, 86400, 'You can send up to 5 reports per day.');
  insert into public.chat_reports (reporter_id, conversation_id, message_id, reported_learner_id, category, details)
  values (v_me, p_conversation_id, p_message_id, v_sender_id, p_category, v_details)
  returning id into v_report_id;
  return jsonb_build_object('reported', true, 'report_id', v_report_id);
end;
$function$;

create or replace function public.chat_expire_clear_requests(p_conversation_id uuid)
returns void
language sql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  update public.chat_clear_requests
  set status = 'expired', responded_at = now()
  where conversation_id = p_conversation_id and status = 'pending';
$function$;

create or replace function public.chat_request_clear(p_learner_id uuid, p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_request_id uuid;
  v_snapshot uuid[];
begin
  v_me := public.chat_require_caller(p_learner_id);
  perform public.chat_require_member(p_conversation_id, v_me);
  if not exists (select 1 from public.chat_messages where conversation_id = p_conversation_id and hidden_at is null) then
    raise exception 'There are no messages to clear yet.';
  end if;
  if exists (
    select 1 from public.chat_clear_requests
    where conversation_id = p_conversation_id and status = 'pending' and expires_at > now()
  ) then
    raise exception 'A clear-chat request is already waiting for approval.';
  end if;
  update public.chat_clear_requests
  set status = 'expired', responded_at = now()
  where conversation_id = p_conversation_id and status = 'pending' and expires_at <= now();

  select array_agg(learner_id order by joined_at, learner_id) into v_snapshot
  from public.chat_members
  where conversation_id = p_conversation_id and left_at is null;

  insert into public.chat_clear_requests (conversation_id, requested_by, member_snapshot)
  values (p_conversation_id, v_me, v_snapshot)
  returning id into v_request_id;
  insert into public.chat_clear_approvals (request_id, learner_id) values (v_request_id, v_me);
  return public.chat_clear_request_json(v_request_id, v_me);
end;
$function$;

create or replace function public.chat_respond_clear(p_learner_id uuid, p_request_id uuid, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
  v_request public.chat_clear_requests%rowtype;
  v_current uuid[];
  v_count integer;
  v_approvals integer;
  v_cleared_count integer;
  v_through bigint;
begin
  v_me := public.chat_require_caller(p_learner_id);
  select * into v_request from public.chat_clear_requests where id = p_request_id for update;
  if not found then
    raise exception 'Clear-chat request not found.';
  end if;
  perform public.chat_require_member(v_request.conversation_id, v_me);
  if v_request.status <> 'pending' then
    return public.chat_clear_request_json(p_request_id, v_me);
  end if;
  if v_request.expires_at <= now() then
    update public.chat_clear_requests set status = 'expired', responded_at = now() where id = p_request_id;
    return public.chat_clear_request_json(p_request_id, v_me);
  end if;
  if not (v_me = any(v_request.member_snapshot)) then
    raise exception 'You were not a member when this request was made.';
  end if;
  if exists (
    select 1 from public.chat_clear_approvals where request_id = p_request_id and learner_id = v_me
  ) then
    return public.chat_clear_request_json(p_request_id, v_me);
  end if;

  if not p_approve then
    update public.chat_clear_requests set status = 'declined', responded_at = now() where id = p_request_id;
    return public.chat_clear_request_json(p_request_id, v_me);
  end if;

  insert into public.chat_clear_approvals (request_id, learner_id) values (p_request_id, v_me);
  select count(*) into v_approvals from public.chat_clear_approvals where request_id = p_request_id;
  if v_approvals < cardinality(v_request.member_snapshot) then
    return public.chat_clear_request_json(p_request_id, v_me);
  end if;

  select array_agg(learner_id order by joined_at, learner_id) into v_current
  from public.chat_members
  where conversation_id = v_request.conversation_id and left_at is null;
  if v_current is distinct from v_request.member_snapshot then
    update public.chat_clear_requests set status = 'expired', responded_at = now() where id = p_request_id;
    return public.chat_clear_request_json(p_request_id, v_me);
  end if;

  perform 1 from public.chat_conversations where id = v_request.conversation_id for update;
  select count(*), coalesce(max(id), 0) into v_cleared_count, v_through
  from public.chat_messages where conversation_id = v_request.conversation_id;
  delete from public.chat_messages where conversation_id = v_request.conversation_id;
  update public.chat_members set last_read_message_id = 0 where conversation_id = v_request.conversation_id;
  update public.chat_conversations set last_message_at = null, updated_at = now() where id = v_request.conversation_id;
  update public.chat_clear_requests
  set status = 'approved', responded_at = now(), cleared_at = now(),
      cleared_through_id = v_through, cleared_count = v_cleared_count
  where id = p_request_id;
  return public.chat_clear_request_json(p_request_id, v_me);
end;
$function$;

create or replace function public.chat_cancel_clear(p_learner_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_me uuid;
begin
  v_me := public.chat_require_caller(p_learner_id);
  update public.chat_clear_requests
  set status = 'cancelled', responded_at = now()
  where id = p_request_id and requested_by = v_me and status = 'pending';
  return public.chat_clear_request_json(p_request_id, v_me);
end;
$function$;

create or replace function public.chat_set_parent_control(p_learner_id uuid, p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_learner public.learners%rowtype;
begin
  if auth.uid() is null or p_enabled is null then
    raise exception 'A parent or guardian must choose a chat setting.';
  end if;
  select * into v_learner from public.learners where id = p_learner_id;
  if not found
    or v_learner.parent_user_id <> auth.uid()
    or v_learner.created_by_educator = false
    or v_learner.user_id = auth.uid() then
    raise exception 'You can only change chat access for learners you created.';
  end if;
  insert into public.chat_parent_settings (learner_id, enabled, updated_by, updated_at)
  values (p_learner_id, p_enabled, auth.uid(), now())
  on conflict (learner_id) do update
    set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  return jsonb_build_object('learner_id', p_learner_id, 'enabled', p_enabled, 'updated_at', now());
end;
$function$;

create or replace function public.chat_get_parent_control(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_learner public.learners%rowtype;
  v_enabled boolean;
  v_can_edit boolean;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.';
  end if;
  select * into v_learner from public.learners where id = p_learner_id;
  if not found then
    raise exception 'Learner not found.';
  end if;
  v_can_edit := v_learner.parent_user_id = auth.uid()
    and v_learner.created_by_educator
    and v_learner.user_id <> auth.uid();
  if not v_can_edit and v_learner.user_id <> auth.uid() then
    raise exception 'You cannot view this chat setting.';
  end if;
  select enabled into v_enabled from public.chat_parent_settings where learner_id = p_learner_id;
  if v_enabled is null then
    v_enabled := not v_learner.created_by_educator;
  end if;
  return jsonb_build_object(
    'learner_id', p_learner_id,
    'enabled', v_enabled,
    'required', v_learner.created_by_educator,
    'can_edit', v_can_edit
  );
end;
$function$;

create or replace function public.chat_admin_get_report(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_report public.chat_reports%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;
  select * into v_report from public.chat_reports where id = p_report_id;
  if not found then
    raise exception 'Report not found.';
  end if;
  insert into public.chat_moderation_audit (report_id, admin_id, action, note)
  values (p_report_id, auth.uid(), 'view_report', null);
  return jsonb_build_object(
    'report', row_to_json(v_report),
    'reporter', (select jsonb_build_object('id', learner.id, 'name', learner.name, 'player_id', learner.player_id) from public.learners learner where learner.id = v_report.reporter_id),
    'reported_learner', (select jsonb_build_object('id', learner.id, 'name', learner.name, 'player_id', learner.player_id) from public.learners learner where learner.id = v_report.reported_learner_id),
    'conversation', (select jsonb_build_object('id', conversation.id, 'kind', conversation.kind, 'title', conversation.title) from public.chat_conversations conversation where conversation.id = v_report.conversation_id),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', message.id,
        'sender_id', message.sender_id,
        'sender_name', learner.name,
        'body', message.body,
        'created_at', message.created_at,
        'hidden_at', message.hidden_at
      ) order by message.id)
      from public.chat_messages message
      join public.learners learner on learner.id = message.sender_id
      where message.conversation_id = v_report.conversation_id
        and message.id between coalesce(v_report.message_id, 0) - 5 and coalesce(v_report.message_id, 0) + 5
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.chat_admin_resolve_report(
  p_report_id uuid,
  p_status text,
  p_note text,
  p_hide_message boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_report public.chat_reports%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;
  if p_status not in ('reviewing', 'resolved', 'dismissed') then
    raise exception 'Choose a valid report status.';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'Moderation notes can be up to 1000 characters.';
  end if;
  select * into v_report from public.chat_reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found.';
  end if;
  if p_hide_message then
    if v_report.message_id is null then
      raise exception 'This report has no message to hide.';
    end if;
    update public.chat_messages
    set hidden_at = now(), hidden_by = public.chat_current_learner_id()
    where id = v_report.message_id;
  end if;
  update public.chat_reports
  set status = p_status,
      resolved_at = case when p_status in ('resolved', 'dismissed') then now() else null end,
      resolved_by = auth.uid(),
      resolution_note = nullif(v_note, '')
  where id = p_report_id;
  insert into public.chat_moderation_audit (report_id, admin_id, action, note)
  values (p_report_id, auth.uid(), 'resolve_report', v_note);
  return jsonb_build_object('resolved', true, 'status', p_status);
end;
$function$;

create or replace function public.chat_cleanup_pair(p_first_id uuid, p_second_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_low uuid := least(p_first_id, p_second_id);
  v_high uuid := greatest(p_first_id, p_second_id);
  v_group_id uuid;
  v_next_owner uuid;
  v_count integer;
begin
  update public.chat_conversations
  set state = 'archived', updated_at = now()
  where kind = 'dm' and state = 'active' and dm_low = v_low and dm_high = v_high;

  for v_group_id in
    select conversation.id
    from public.chat_conversations conversation
    where conversation.kind = 'group'
      and conversation.state <> 'archived'
      and exists (select 1 from public.chat_members member where member.conversation_id = conversation.id and member.learner_id = p_first_id and member.left_at is null)
      and exists (select 1 from public.chat_members member where member.conversation_id = conversation.id and member.learner_id = p_second_id and member.left_at is null)
  loop
    perform public.chat_expire_clear_requests(v_group_id);
    if exists (
      select 1 from public.chat_members
      where conversation_id = v_group_id and learner_id in (p_first_id, p_second_id) and role = 'owner' and left_at is null
    ) then
      select learner_id into v_next_owner
      from public.chat_members
      where conversation_id = v_group_id
        and learner_id not in (p_first_id, p_second_id)
        and left_at is null
      order by joined_at, learner_id
      limit 1;
      if v_next_owner is not null then
        update public.chat_members set role = 'owner' where conversation_id = v_group_id and learner_id = v_next_owner;
      end if;
    end if;
    update public.chat_members set left_at = now()
    where conversation_id = v_group_id and learner_id in (p_first_id, p_second_id) and left_at is null;
    update public.chat_invites set status = 'revoked', responded_at = now()
    where conversation_id = v_group_id
      and status = 'pending'
      and (invited_by in (p_first_id, p_second_id) or invited_learner_id in (p_first_id, p_second_id));
    select count(*) into v_count from public.chat_members where conversation_id = v_group_id and left_at is null;
    if v_count < 3 then
      update public.chat_conversations set state = 'archived', updated_at = now() where id = v_group_id;
    end if;
  end loop;

  update public.chat_invites set status = 'revoked', responded_at = now()
  where status = 'pending'
    and (
      (invited_by = p_first_id and invited_learner_id = p_second_id)
      or (invited_by = p_second_id and invited_learner_id = p_first_id)
    );
end;
$function$;

create or replace function public.chat_touch_conversation()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists chat_touch_conversation on public.chat_conversations;
create trigger chat_touch_conversation
before update on public.chat_conversations
for each row execute function public.chat_touch_conversation();

create or replace function public.chat_friendship_removed()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.chat_cleanup_pair(old.user_id, old.friend_id);
  return old;
end;
$function$;

drop trigger if exists chat_friendship_removed on public.friendships;
create trigger chat_friendship_removed
after delete on public.friendships
for each row execute function public.chat_friendship_removed();

alter table public.chat_parent_settings enable row level security;
alter table public.chat_conversations enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_invites enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_blocks enable row level security;
alter table public.chat_reports enable row level security;
alter table public.chat_moderation_audit enable row level security;
alter table public.chat_clear_requests enable row level security;
alter table public.chat_clear_approvals enable row level security;
alter table public.chat_rate_events enable row level security;
alter table public.chat_blocked_terms enable row level security;

revoke all on table public.chat_parent_settings, public.chat_conversations, public.chat_members,
  public.chat_invites, public.chat_messages, public.chat_blocks, public.chat_reports,
  public.chat_moderation_audit, public.chat_clear_requests, public.chat_clear_approvals,
  public.chat_rate_events, public.chat_blocked_terms
from public, anon, authenticated;

grant select on table public.chat_parent_settings, public.chat_conversations, public.chat_members,
  public.chat_invites, public.chat_messages, public.chat_blocks, public.chat_reports,
  public.chat_clear_requests, public.chat_clear_approvals
to authenticated;

drop policy if exists chat_parent_settings_select on public.chat_parent_settings;
create policy chat_parent_settings_select on public.chat_parent_settings
for select to authenticated
using (
  exists (
    select 1 from public.learners learner
    where learner.id = chat_parent_settings.learner_id
      and (learner.parent_user_id = auth.uid() or learner.user_id = auth.uid())
  )
);

drop policy if exists chat_conversations_select on public.chat_conversations;
create policy chat_conversations_select on public.chat_conversations
for select to authenticated
using (public.chat_is_member(id, public.chat_current_learner_id()));

drop policy if exists chat_members_select on public.chat_members;
create policy chat_members_select on public.chat_members
for select to authenticated
using (
  left_at is null
  and public.chat_is_member(conversation_id, public.chat_current_learner_id())
);

drop policy if exists chat_invites_select on public.chat_invites;
create policy chat_invites_select on public.chat_invites
for select to authenticated
using (
  public.chat_access_enabled(public.chat_current_learner_id())
  and (
    invited_learner_id = public.chat_current_learner_id()
    or public.chat_is_member(conversation_id, public.chat_current_learner_id())
  )
);

drop policy if exists chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages
for select to authenticated
using (
  hidden_at is null
  and public.chat_is_member(conversation_id, public.chat_current_learner_id())
);

drop policy if exists chat_blocks_select on public.chat_blocks;
create policy chat_blocks_select on public.chat_blocks
for select to authenticated
using (
  blocker_id = public.chat_current_learner_id()
  and public.chat_access_enabled(public.chat_current_learner_id())
);

drop policy if exists chat_reports_select on public.chat_reports;
create policy chat_reports_select on public.chat_reports
for select to authenticated
using (
  reporter_id = public.chat_current_learner_id()
  and public.chat_access_enabled(public.chat_current_learner_id())
);

drop policy if exists chat_clear_requests_select on public.chat_clear_requests;
create policy chat_clear_requests_select on public.chat_clear_requests
for select to authenticated
using (public.chat_is_member(conversation_id, public.chat_current_learner_id()));

drop policy if exists chat_clear_approvals_select on public.chat_clear_approvals;
create policy chat_clear_approvals_select on public.chat_clear_approvals
for select to authenticated
using (
  exists (
    select 1
    from public.chat_clear_requests request
    where request.id = chat_clear_approvals.request_id
      and public.chat_is_member(request.conversation_id, public.chat_current_learner_id())
  )
);

alter table public.chat_conversations replica identity full;
alter table public.chat_members replica identity full;
alter table public.chat_invites replica identity full;
alter table public.chat_messages replica identity full;
alter table public.chat_blocks replica identity full;
alter table public.chat_reports replica identity full;
alter table public.chat_parent_settings replica identity full;
alter table public.chat_clear_requests replica identity full;
alter table public.chat_clear_approvals replica identity full;

do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.chat_conversations;
    alter publication supabase_realtime add table public.chat_members;
    alter publication supabase_realtime add table public.chat_invites;
    alter publication supabase_realtime add table public.chat_messages;
    alter publication supabase_realtime add table public.chat_blocks;
    alter publication supabase_realtime add table public.chat_reports;
    alter publication supabase_realtime add table public.chat_parent_settings;
    alter publication supabase_realtime add table public.chat_clear_requests;
    alter publication supabase_realtime add table public.chat_clear_approvals;
  end if;
exception
  when duplicate_object then null;
end;
$publication$;

revoke all on function public.chat_current_learner_id() from public, anon, authenticated;
revoke all on function public.chat_access_enabled(uuid) from public, anon, authenticated;
revoke all on function public.chat_require_caller(uuid) from public, anon, authenticated;
revoke all on function public.chat_is_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_require_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_consume_rate(uuid, text, integer, integer, text) from public, anon, authenticated;
revoke all on function public.chat_filter_message(text) from public, anon, authenticated;
revoke all on function public.chat_message_json(bigint) from public, anon, authenticated;
revoke all on function public.chat_clear_request_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_conversation_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_expire_clear_requests(uuid) from public, anon, authenticated;
revoke all on function public.chat_cleanup_pair(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_touch_conversation() from public, anon, authenticated;
revoke all on function public.chat_friendship_removed() from public, anon, authenticated;

grant execute on function public.chat_current_learner_id(), public.chat_access_enabled(uuid),
  public.chat_is_member(uuid, uuid), public.chat_conversation_json(uuid, uuid)
to authenticated;

grant execute on function public.chat_list_conversations(uuid),
  public.chat_get_conversation(uuid, uuid, bigint, integer),
  public.chat_start_dm(uuid, uuid),
  public.chat_create_group(uuid, text, uuid[]),
  public.chat_invite_to_group(uuid, uuid, uuid[]),
  public.chat_respond_invite(uuid, uuid, boolean),
  public.chat_leave_group(uuid, uuid),
  public.chat_remove_group_member(uuid, uuid, uuid),
  public.chat_send_message(uuid, uuid, text, uuid),
  public.chat_mark_read(uuid, uuid, bigint),
  public.chat_set_muted(uuid, uuid, boolean),
  public.chat_archive_conversation(uuid, uuid, boolean),
  public.chat_block_learner(uuid, uuid),
  public.chat_unblock_learner(uuid, uuid),
  public.chat_list_blocks(uuid),
  public.chat_report_message(uuid, uuid, bigint, text, text),
  public.chat_request_clear(uuid, uuid),
  public.chat_respond_clear(uuid, uuid, boolean),
  public.chat_cancel_clear(uuid, uuid),
  public.chat_set_parent_control(uuid, boolean),
  public.chat_get_parent_control(uuid),
  public.chat_admin_get_report(uuid),
  public.chat_admin_resolve_report(uuid, text, text, boolean)
to authenticated;

comment on table public.chat_parent_settings is 'Parent or guardian opt-in for managed learners; no row means chat is off for managed learners.';
comment on table public.chat_conversations is 'Direct and group chat metadata. Direct conversations are unique per active learner pair.';
comment on table public.chat_members is 'Current and former conversation membership, read cursors, mute and personal archive state.';
comment on table public.chat_invites is 'Group invitations with a full roster visible before acceptance.';
comment on table public.chat_messages is 'Text-only messages. Writes occur through chat_send_message after server-side filtering and rate checks.';
comment on table public.chat_blocks is 'Server-side chat blocks. A block archives the direct conversation and removes both learners from shared groups.';
comment on table public.chat_reports is 'Private chat safety reports. Administrators access a bounded context through audited RPCs only.';
comment on table public.chat_moderation_audit is 'Administrator report access and resolution audit trail; no browser table access.';
comment on table public.chat_clear_requests is 'Clear-chat consent requests. The member snapshot prevents approvals carrying over to a changed roster.';
comment on table public.chat_clear_approvals is 'One approval per current member. History is deleted only when every snapshot member approves.';
comment on table public.chat_rate_events is 'Server-side rate-limit events for messages, group creation, invitations and reports.';
comment on table public.chat_blocked_terms is 'Server-side English and Arabic blocked or censored terms.';

commit;
