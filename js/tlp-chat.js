/*
 * Module: Moderated Direct and Group Chat Client
 * Drives friend messaging and group chats backed by Supabase RPCs and
 * Realtime subscriptions. Supports invites, read cursors, shared history
 * clear requests, user blocking, reporting, and parent access controls.
 */

(function () {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const A = () => window.TLP_AUTH;
  const P = () => window.TLP_PRESENCE;
  const state = {
    learnerId: '', ready: false, enabled: true, accessKnown: false, conversations: [], invites: [], blocks: [],
    activeId: '', renderedConversation: '', detailsOpen: false, thread: null, messages: [], hasMore: false, loadingOlder: false,
    channel: null, generation: 0, refreshTimer: 0, listRequest: 0, threadRequest: 0,
    opener: null, overflow: '', reportMessage: null, confirmAction: null, sendClientId: '', sendBody: '',
    groupSelection: new Set(), inviteSelection: new Set(), realtime: ''
  };

  // Escapes HTML special characters to prevent XSS in rendered templates.
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  // Renders a mini SVG avatar or initial fallback badge for a learner.
  function avatar(config, size, name) {
    try {
      if (config && typeof config === 'object' && Object.keys(config).length && window.TLP_AVATAR && TLP_AVATAR.mini) return TLP_AVATAR.mini(config, size || 42);
    } catch (error) {}
    return '<span class="avatar-fallback">' + esc(String(name || '?').trim().charAt(0).toUpperCase() || '?') + '</span>';
  }

  // Extracts a user friendly error message from an RPC or network error.
  function errorText(error) {
    return error && error.message ? error.message : 'Something went wrong. Please try again.';
  }

  // Invokes a Supabase RPC function with cloud configuration checks.
  async function rpc(name, args) {
    const auth = A();
    if (!auth || !auth.isCloudConfigured()) throw new Error('Chat needs the online version of the site.');
    const { data, error } = await auth.supabase.rpc(name, args || {});
    if (error) throw new Error(errorText(error));
    return data;
  }

  // Returns the active non guest learner ID for social and chat features.
  function learnerId() {
    const learner = A().getFriendsLearner();
    return learner && !learner.isGuest ? learner.id : '';
  }

  // Checks whether the chat feature flag is enabled in TLP_CONFIG.
  function featureEnabled() {
    return Boolean(window.TLP_CONFIG && TLP_CONFIG.CHAT_ENABLED);
  }

  // Returns the currently selected conversation object from state.
  function activeConversation() {
    return state.conversations.find((item) => item.id === state.activeId) || null;
  }

  // Resolves the display title for a direct message or group chat.
  function conversationTitle(conversation) {
    if (!conversation) return 'Messages';
    if (conversation.kind === 'group') return conversation.title || 'Group chat';
    const other = (conversation.members || []).find((member) => !member.is_me);
    return other ? other.name : conversation.title || 'Direct message';
  }

  // Builds the avatar markup for a direct message or group conversation.
  function conversationAvatar(conversation) {
    if (!conversation) return '';
    if (conversation.kind === 'group') return '<span class="chat-group-mark" aria-hidden="true">››</span>';
    const other = (conversation.members || []).find((member) => !member.is_me);
    return avatar(other && other.avatar, 42, other ? other.name : '?');
  }

  // Formats a timestamp as a short local time string.
  function formatTime(value) {
    const date = new Date(value);
    if (!date.getTime()) return '';
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  // Formats a date header as Today, Yesterday, or a short date.
  function formatDay(value) {
    const date = new Date(value);
    if (!date.getTime()) return '';
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  }

  // Format the compact timestamp shown in the conversation list.
  function formatListTime(value) {
    const date = new Date(value);
    if (!date.getTime()) return '';
    const today = new Date();
    if (date.toDateString() === today.toDateString()) return formatTime(value);
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  // Show a temporary status or error banner inside the chat modal.
  function setStatus(text, bad) {
    const element = $('#chatStatus');
    element.textContent = text || '';
    element.classList.toggle('bad', Boolean(bad));
  }

  // Update the polite ARIA live region for screen reader announcements.
  function announce(text) {
    $('#chatLive').textContent = text || '';
  }

  // Update unread message count badges on page chat buttons.
  function updateBadge() {
    const button = $('#messagesBtn');
    if (!button) return;
    button.hidden = !featureEnabled() || !state.ready || !currentIdentity();
    const count = state.conversations.reduce((total, item) => total + (Number(item.unread_count) || 0), 0);
    const badge = $('#chatCount');
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = !count;
    button.setAttribute('aria-label', count ? 'Messages, ' + count + ' unread' : 'Messages');
  }

  // Read the active learner name and Player ID.
  function currentIdentity() {
    return learnerId() === state.learnerId;
  }

  // Debounce chat conversation reloads triggered by Realtime events.
  function scheduleRefresh() {
    if (!state.ready || !currentIdentity()) return;
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(() => refresh().catch((error) => setStatus(errorText(error), true)), 120);
  }

  // Subscribes to Supabase Realtime updates for the active learner chat.
  function subscribe() {
    const auth = A();
    if (!auth || !auth.supabase || state.channel) return;
    const generation = state.generation;
    const channel = auth.supabase.channel('tlp-chat-' + state.learnerId);
    ['chat_messages', 'chat_members', 'chat_conversations', 'chat_invites', 'chat_clear_requests', 'chat_clear_approvals', 'chat_parent_settings'].forEach((table) => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        if (generation === state.generation) scheduleRefresh();
      });
    });
    channel.subscribe((status) => {
      if (generation !== state.generation) return;
      state.realtime = status;
      if (status === 'SUBSCRIBED') setStatus('');
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setStatus('Live updates are reconnecting. You can still refresh.', true);
    });
    state.channel = channel;
  }

  // Fetches the latest conversations, invites, and block list from Supabase.
  async function refresh() {
    if (!state.ready || !currentIdentity()) return;
    const request = ++state.listRequest;
    const id = state.learnerId;
    const result = await rpc('chat_list_conversations', { p_learner_id: id });
    if (request !== state.listRequest || !currentIdentity()) return;
    state.enabled = result.enabled !== false;
    state.accessKnown = true;
    state.conversations = Array.isArray(result.conversations) ? result.conversations : [];
    state.invites = Array.isArray(result.invites) ? result.invites : [];
    state.blocks = Array.isArray(result.blocks) ? result.blocks : [];
    if (state.activeId && !state.conversations.some((item) => item.id === state.activeId)) {
      state.activeId = '';
      state.thread = null;
      state.messages = [];
    }
    render();
    if (state.activeId) await refreshThread(false);
  }

  // Loads messages for the active conversation and marks them read.
  async function refreshThread(markRead) {
    if (!state.activeId || !currentIdentity()) return;
    const request = ++state.threadRequest;
    const id = state.learnerId;
    const result = await rpc('chat_get_conversation', {
      p_learner_id: id,
      p_conversation_id: state.activeId,
      p_before: null,
      p_limit: 100
    });
    if (request !== state.threadRequest || !currentIdentity() || result.conversation.id !== state.activeId) return;
    const list = $('#chatMessages');
    const nearBottom = !list || list.scrollHeight - list.scrollTop - list.clientHeight < 90;
    const previousFirst = state.messages.length ? state.messages[0].id : null;
    state.thread = result.conversation;
    state.messages = Array.isArray(result.messages) ? result.messages : [];
    state.hasMore = Boolean(result.has_more);
    renderThread();
    if (markRead !== false && !$('#chatShell').hidden && !document.hidden) {
      const latest = state.messages.length ? state.messages[state.messages.length - 1].id : 0;
      await rpc('chat_mark_read', { p_learner_id: id, p_conversation_id: state.activeId, p_message_id: latest }).catch(() => {});
      const conversation = activeConversation();
      if (conversation) conversation.unread_count = 0;
      renderSidebar();
      updateBadge();
    }
    if (nearBottom || (previousFirst && state.messages.length && state.messages[0].id !== previousFirst)) {
      requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
    }
  }

  // Renders the current block script into the workspace drop zone.
  function render() {
    const list = $('#chatMessages');
    const sameThread = Boolean(list && state.renderedConversation === state.activeId);
    const top = list ? list.scrollTop : 0;
    const nearBottom = !list || list.scrollHeight - top - list.clientHeight < 90;
    renderSidebar();
    renderThread();
    renderDetails();
    updateBadge();
    if (list) list.scrollTop = sameThread && !nearBottom ? top : list.scrollHeight;
  }

  // Render conversation items, unread counts, and pending group invites.
  function renderSidebar() {
    const list = $('#chatConversations');
    if (!state.accessKnown) {
      list.innerHTML = '<div class="chat-empty"><b>Connecting to chat…</b><p>Checking this learner\'s chat access.</p></div>';
      $('#chatInvites').innerHTML = '';
      return;
    }
    if (!state.enabled) {
      list.innerHTML = '<div class="chat-empty"><b>Chat is turned off</b><p>A parent or guardian must enable chat for this learner in the Parent area.</p></div>';
      $('#chatInvites').innerHTML = '';
      return;
    }
    $('#chatInvites').innerHTML = state.invites.length ? '<h3>Group invitations</h3>' + state.invites.map((invite) =>
      '<article class="chat-invite"><div class="chat-invite-avatar" aria-hidden="true">' + avatar(invite.inviter_avatar, 38, invite.inviter_name) + '</div><div><b>' + esc(invite.title || 'Group chat') + '</b><p>' + esc(invite.inviter_name) + ' invited you · ' + esc(invite.member_count) + ' members</p><div class="chat-invite-actions"><button class="btn sm" type="button" data-invite-accept="' + esc(invite.id) + '">Accept</button><button class="btn ghost sm" type="button" data-invite-decline="' + esc(invite.id) + '">Decline</button></div></div></article>'
    ).join('') : '';
    if (!state.conversations.length) {
      list.innerHTML = '<div class="chat-empty"><b>No conversations yet</b><p>Message a friend or create a group to get started.</p></div>';
      return;
    }
    list.innerHTML = state.conversations.map((conversation) => {
      const last = conversation.last_message;
      const preview = last ? (last.sender_id === state.learnerId ? 'You: ' : '') + last.body : (conversation.kind === 'group' && conversation.state === 'forming' ? 'Waiting for invitations' : 'No messages yet');
      return '<button class="chat-conversation' + (conversation.id === state.activeId ? ' active' : '') + '" type="button" data-conversation="' + esc(conversation.id) + '">' +
        '<span class="chat-conversation-avatar" aria-hidden="true">' + conversationAvatar(conversation) + '</span>' +
        '<span class="chat-conversation-copy"><span class="chat-conversation-top"><b>' + esc(conversationTitle(conversation)) + '</b><time datetime="' + esc(conversation.last_message_at || conversation.created_at) + '">' + esc(formatListTime(conversation.last_message_at || conversation.created_at)) + '</time></span>' +
        '<span class="chat-conversation-bottom"><span>' + esc(preview) + '</span>' + (Number(conversation.unread_count) > 0 ? '<em>' + (conversation.unread_count > 99 ? '99+' : esc(conversation.unread_count)) + '</em>' : '') + '</span>' +
        (conversation.archived ? '<small class="chat-archived-label">Archived</small>' : '') + '</span></button>';
    }).join('');
  }

  // Render message bubbles, date dividers, clear requests, and composer.
  function renderThread() {
    state.renderedConversation = state.activeId;
    const empty = $('#chatThreadEmpty');
    const active = $('#chatThreadActive');
    if (!state.activeId || !state.thread) {
      empty.hidden = false;
      active.hidden = true;
      $('#chatDetails').hidden = true;
      $('#chatShell').dataset.view = 'list';
      return;
    }
    empty.hidden = true;
    active.hidden = false;
    const conversation = state.thread;
    const other = (conversation.members || []).find((member) => !member.is_me);
    $('#chatThreadAvatar').innerHTML = conversationAvatar(conversation);
    $('#chatThreadTitle').textContent = conversationTitle(conversation);
    const subtitle = conversation.kind === 'dm' ? (other && other.player_id ? other.player_id : 'Direct message') : (conversation.members || []).length + ' members · ' + (conversation.state === 'forming' ? 'Waiting for invitations' : 'Group chat');
    $('#chatThreadSubtitle').textContent = subtitle;
    $('#chatDetails').hidden = false;
    $('#chatShell').dataset.view = state.detailsOpen ? 'details' : 'thread';
    renderClear(conversation.pending_clear);
    const messages = $('#chatMessages');
    const fragment = document.createDocumentFragment();
    let day = '';
    state.messages.forEach((message) => {
      const messageDay = formatDay(message.created_at);
      if (messageDay !== day) {
        day = messageDay;
        const separator = document.createElement('div');
        separator.className = 'chat-day';
        separator.textContent = day;
        fragment.appendChild(separator);
      }
      const mine = message.sender_id === state.learnerId;
      const article = document.createElement('article');
      article.className = 'chat-message' + (mine ? ' mine' : '');
      if (!mine) {
        const picture = document.createElement('span');
        picture.className = 'chat-message-avatar';
        picture.setAttribute('aria-hidden', 'true');
        picture.innerHTML = avatar(message.sender_avatar, 30, message.sender_name);
        article.appendChild(picture);
      }
      const content = document.createElement('div');
      content.className = 'chat-message-content';
      const meta = document.createElement('div');
      meta.className = 'chat-message-meta';
      const name = document.createElement('b');
      name.textContent = mine ? 'You' : message.sender_name;
      const time = document.createElement('time');
      time.dateTime = message.created_at;
      time.textContent = formatTime(message.created_at);
      meta.append(name, time);
      const body = document.createElement('p');
      body.className = 'chat-message-body';
      body.lang = /[\u0600-\u06ff]/.test(message.body) ? 'ar' : 'en';
      body.dir = /[\u0600-\u06ff]/.test(message.body) ? 'rtl' : 'ltr';
      body.textContent = message.body;
      content.append(meta, body);
      if (!mine) {
        const report = document.createElement('button');
        report.type = 'button';
        report.className = 'chat-report-link';
        report.dataset.reportMessage = message.id;
        report.textContent = 'Report';
        content.appendChild(report);
      }
      article.appendChild(content);
      fragment.appendChild(article);
    });
    if (!state.messages.length) {
      const notice = document.createElement('div');
      notice.className = 'chat-thread-notice';
      notice.textContent = conversation.kind === 'group' && conversation.state === 'forming' ? 'This group opens when at least three learners accept their invitations.' : 'No messages yet. Say hello.';
      fragment.appendChild(notice);
    }
    messages.replaceChildren(fragment);
    $('#chatOlder').hidden = !state.hasMore;
    const canSend = conversation.state === 'active';
    $('#chatComposer').hidden = !canSend;
    $('#chatForming').hidden = canSend;
    $('#chatFormingText').textContent = conversation.kind === 'group' && conversation.state === 'forming' ? 'Waiting for ' + Math.max(0, 3 - (conversation.members || []).length) + ' more learner(s) to accept. The owner can invite more friends.' : 'This conversation is not open for messages.';
    $('#chatMessageInput').disabled = !canSend;
    $('#chatSend').disabled = !canSend;
    $('#chatInputCount').textContent = $('#chatMessageInput').value.length + '/1000';
  }

  // Render mutual consent conversation clear prompts and approval status.
  function renderClear(request) {
    const banner = $('#chatClearBanner');
    if (!request || request.status !== 'pending') {
      banner.hidden = true;
      banner.innerHTML = '';
      return;
    }
    banner.hidden = false;
    const approvals = Array.isArray(request.approvals) ? request.approvals : [];
    const names = approvals.map((item) => item.name).join(', ');
    banner.innerHTML = '<div><b>Clear chat requested</b><p>' + esc(request.requester_name) + ' asked to clear this history. ' + esc(approvals.length) + ' of ' + esc(request.required_count) + ' required approvals received' + (names ? ': ' + esc(names) : '') + '. History stays until every current member approves.</p></div>' +
      '<div class="chat-clear-actions">' + (request.can_respond && !request.you_approved ? '<button class="btn sm" type="button" data-clear-respond="approve">Approve clear</button><button class="btn ghost sm" type="button" data-clear-respond="decline">Decline clear</button>' : '') +
      (request.requested_by === state.learnerId ? '<button class="btn ghost sm" type="button" data-clear-action="cancel">Cancel request</button>' : '') + '</div>';
  }

  // Render conversation members, mute or archive actions, and safety controls.
  function renderDetails() {
    const panel = $('#chatDetailsContent');
    const conversation = state.thread;
    if (!conversation) { panel.innerHTML = ''; return; }
    const members = Array.isArray(conversation.members) ? conversation.members : [];
    const pending = Array.isArray(conversation.pending_invites) ? conversation.pending_invites : [];
    const mine = members.find((member) => member.is_me);
    panel.innerHTML = '<section><h3>Members · ' + esc(members.length) + '</h3><div class="chat-member-list">' + members.map((member) =>
      '<div class="chat-member"><span class="chat-member-avatar" aria-hidden="true">' + avatar(member.avatar, 34, member.name) + '</span><span><b>' + esc(member.name) + (member.is_me ? ' (you)' : '') + '</b><small>' + esc(member.player_id || '') + '</small></span>' +
      (!member.is_me ? '<button class="chat-member-block" type="button" data-block-member="' + esc(member.learner_id) + '" data-member-name="' + esc(member.name) + '" aria-label="Block ' + esc(member.name) + ' in chat">Block</button>' : '') +
      (!member.is_me && mine && mine.role === 'owner' && conversation.kind === 'group' ? '<button class="chat-member-remove" type="button" data-remove-member="' + esc(member.learner_id) + '" data-member-name="' + esc(member.name) + '">Remove</button>' : '') + '</div>'
    ).join('') + '</div></section>' +
      (conversation.kind === 'group' ? '<section><h3>Pending invitations · ' + esc(pending.length) + '</h3>' + (pending.length ? '<div class="chat-pending-list">' + pending.map((invite) => '<div><b>' + esc(invite.name) + '</b><small>' + esc(invite.player_id || '') + '</small></div>').join('') + '</div>' : '<p class="chat-details-note">No pending invitations.</p>') + (mine && mine.role === 'owner' ? '<button class="btn ghost sm" type="button" data-chat-action="invite">Invite friends</button>' : '') + '</section>' : '') +
      '<section><h3>Conversation</h3><div class="chat-detail-actions"><button class="btn ghost sm" type="button" data-chat-action="mute">' + (conversation.muted ? 'Unmute' : 'Mute') + '</button><button class="btn ghost sm" type="button" data-chat-action="archive">' + (conversation.archived ? 'Unarchive' : 'Archive') + '</button><button class="btn ghost sm danger" type="button" data-chat-action="clear">Clear chat</button>' + (conversation.kind === 'group' ? '<button class="btn ghost sm danger" type="button" data-chat-action="leave">Leave group</button>' : '') + '</div></section>' +
      '<section><h3>Blocked in chat · ' + esc(state.blocks.length) + '</h3>' + (state.blocks.length ? '<div class="chat-block-list">' + state.blocks.map((block) => '<div><span><b>' + esc(block.name) + '</b><small>' + esc(block.player_id || '') + '</small></span><button class="btn ghost sm" type="button" data-unblock="' + esc(block.learner_id) + '">Unblock</button></div>').join('') + '</div>' : '<p class="chat-details-note">No one is blocked in chat.</p>') + '<p class="chat-details-note">Chat blocks sync across devices. Blocking also removes shared chats and group membership.</p></section>';
  }

  // Open the chat modal overlay and lock background page scrolling.
  function openShell() {
    if ($('#chatShell').hidden) {
      state.opener = document.activeElement;
      state.overflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      $('main').inert = true;
      $('footer').inert = true;
      $('#chatShell').hidden = false;
    }
    if (window.closeNotifications) closeNotifications(false);
    if (P().setActivity) P().setActivity('Chatting');
    $('#chatClose').focus();
  }

  // Close the chat modal overlay and restore focus to the opener.
  function closeShell() {
    if ($('#chatShell').hidden) return;
    $('#chatShell').hidden = true;
    $('#chatShell').dataset.view = 'list';
    document.body.style.overflow = state.overflow;
    $('main').inert = false;
    $('footer').inert = false;
    if (P().setActivity) P().setActivity('Browsing friends');
    if (state.opener && document.documentElement.contains(state.opener)) state.opener.focus();
  }

  async function start() {
    if (!featureEnabled()) return false;
    const id = learnerId();
    if (!id) return false;
    if (state.ready && id === state.learnerId) return true;
    reset();
    state.learnerId = id;
    state.generation++;
    state.ready = true;
    subscribe();
    await refresh().catch((error) => {
      setStatus(errorText(error), true);
      state.accessKnown = false;
      render();
    });
    return state.ready;
  }

  // Open the avatar customization modal and bind focus trapping.
  async function open(friendId) {
    if (!featureEnabled()) return;
    if (!await start()) { setStatus('Chat is not available for this learner right now.', true); return; }
    openShell();
    render();
    if (friendId) {
      setStatus('Opening conversation…');
      try {
        const conversation = await rpc('chat_start_dm', { p_learner_id: state.learnerId, p_friend_learner_id: friendId });
        state.activeId = conversation.id;
        await refresh();
        await refreshThread(true);
        $('#chatMessageInput').focus();
      } catch (error) { setStatus(errorText(error), true); }
    }
  }

  // Switch the active thread and load its message history.
  async function selectConversation(id) {
    if (!state.conversations.some((item) => item.id === id)) return;
    state.activeId = id;
    state.detailsOpen = false;
    renderSidebar();
    try {
      await refreshThread(true);
      renderDetails();
      $('#chatMessageInput').focus();
    } catch (error) { setStatus(errorText(error), true); }
  }

  function showDetails(show) {
    state.detailsOpen = Boolean(show);
    $('#chatShell').dataset.view = show ? 'details' : 'thread';
    if (show) $('#chatDetailsClose').focus();
    else $('#chatDetailsBtn').focus();
  }

  function showDialog(id) {
    const dialog = $(id);
    if (!dialog.open) dialog.showModal();
  }

  function hideDialog(id) {
    const dialog = $(id);
    if (dialog.open) dialog.close();
  }

  function confirmAction(options) {
    state.confirmAction = options.action;
    $('#chatConfirmTitle').textContent = options.title;
    $('#chatConfirmText').textContent = options.text;
    $('#chatConfirmGo').textContent = options.label || 'Continue';
    $('#chatConfirmGo').classList.toggle('danger', Boolean(options.danger));
    showDialog('#chatConfirmDialog');
  }

  function availableFriends(excluded) {
    const omitted = excluded || [];
    return (P().friends() || []).filter((friend) => friend.learner_id && !omitted.includes(friend.learner_id));
  }

  // Open the dialog to name a new group chat and pick 2 to 9 friends.
  function openGroupBuilder() {
    state.groupSelection.clear();
    const friends = availableFriends();
    $('#chatGroupFriends').innerHTML = friends.length ? friends.map((friend) => '<label class="chat-friend-choice"><input type="checkbox" value="' + esc(friend.learner_id) + '"><span class="chat-choice-avatar" aria-hidden="true">' + avatar(friend.avatar, 34, friend.name) + '</span><span><b>' + esc(friend.name) + '</b><small>' + esc(friend.pid) + '</small></span></label>').join('') : '<p class="chat-details-note">You need at least two synced friends to create a group.</p>';
    $('#chatGroupForm').reset();
    $('#chatGroupMessage').textContent = '';
    $('#chatGroupCount').textContent = '0/9 selected';
    showDialog('#chatGroupDialog');
  }

  // Open the dialog to invite additional friends into a group chat.
  function openGroupInvites() {
    const conversation = activeConversation();
    if (!conversation || conversation.kind !== 'group' || conversation.role !== 'owner') return;
    state.inviteSelection.clear();
    const excluded = (conversation.members || []).map((member) => member.learner_id).concat((conversation.pending_invites || []).map((invite) => invite.learner_id));
    const friends = availableFriends(excluded);
    const slots = Math.max(0, 10 - excluded.length);
    $('#chatInviteFriends').innerHTML = friends.length && slots ? friends.map((friend) => '<label class="chat-friend-choice"><input type="checkbox" value="' + esc(friend.learner_id) + '"><span class="chat-choice-avatar" aria-hidden="true">' + avatar(friend.avatar, 34, friend.name) + '</span><span><b>' + esc(friend.name) + '</b><small>' + esc(friend.pid) + '</small></span></label>').join('') : '<p class="chat-details-note">' + (slots ? 'No other available friends to invite.' : 'This group has no open spaces, including pending invitations.') + '</p>';
    $('#chatInviteForm').reset();
    $('#chatInviteMessage').textContent = '';
    $('#chatInviteCount').textContent = '0/' + slots + ' selected';
    showDialog('#chatInviteDialog');
  }

  // Open the abuse reporting dialog for a message or participant.
  function openReport(messageId) {
    state.reportMessage = messageId;
    const message = state.messages.find((item) => String(item.id) === String(messageId));
    $('#chatReportPreview').textContent = message ? message.sender_name + ': ' + message.body : '';
    $('#chatReportForm').reset();
    $('#chatReportMessage').textContent = '';
    showDialog('#chatReportDialog');
  }

  // Send a chat message with idempotency client UUID and server profanity checks.
  async function sendMessage(event) {
    event.preventDefault();
    const input = $('#chatMessageInput');
    const body = input.value.trim();
    if (!body || !state.activeId) return;
    if (body.length > 1000) { setStatus('Messages can be up to 1000 characters.', true); return; }
    if (!state.sendClientId || state.sendBody !== body) {
      state.sendBody = body;
      state.sendClientId = window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const random = Math.random() * 16 | 0;
        return (char === 'x' ? random : (random & 3 | 8)).toString(16);
      });
    }
    const button = $('#chatSend');
    button.disabled = true;
    setStatus('Sending…');
    try {
      const result = await rpc('chat_send_message', {
        p_learner_id: state.learnerId,
        p_conversation_id: state.activeId,
        p_body: body,
        p_client_id: state.sendClientId
      });
      input.value = '';
      state.sendClientId = '';
      state.sendBody = '';
      $('#chatInputCount').textContent = '0/1000';
      if (result.filtered) setStatus('A censored word was replaced before this message was sent.', true);
      else setStatus('');
      await refreshThread(false);
      await refresh();
      input.focus();
    } catch (error) {
      setStatus(errorText(error), true);
      input.focus();
    } finally { button.disabled = false; }
  }

  // Fetch an earlier page of messages before the oldest loaded message ID.
  async function loadOlder() {
    if (state.loadingOlder || !state.messages.length || !state.activeId) return;
    state.loadingOlder = true;
    $('#chatOlder').disabled = true;
    const list = $('#chatMessages');
    const height = list.scrollHeight;
    const top = list.scrollTop;
    try {
      const result = await rpc('chat_get_conversation', {
        p_learner_id: state.learnerId,
        p_conversation_id: state.activeId,
        p_before: state.messages[0].id,
        p_limit: 100
      });
      state.messages = (Array.isArray(result.messages) ? result.messages : []).concat(state.messages);
      state.hasMore = Boolean(result.has_more);
      renderThread();
      requestAnimationFrame(() => { list.scrollTop = top + list.scrollHeight - height; });
    } catch (error) { setStatus(errorText(error), true); }
    finally { state.loadingOlder = false; $('#chatOlder').disabled = false; }
  }

  // Accept or decline a pending group chat invitation.
  async function respondInvite(id, accept) {
    const button = document.querySelector('[data-invite-' + (accept ? 'accept' : 'decline') + '="' + id + '"]');
    if (button) button.disabled = true;
    try {
      const result = await rpc('chat_respond_invite', { p_learner_id: state.learnerId, p_invite_id: id, p_accept: accept });
      if (accept && result && result.id) state.activeId = result.id;
      await refresh();
      if (accept) await refreshThread(true);
      announce(accept ? 'Group invitation accepted.' : 'Group invitation declined.');
    } catch (error) { setStatus(errorText(error), true); }
    finally { if (button) button.disabled = false; }
  }

  // Request or approve a mutual conversation history clear.
  async function respondClear(approve) {
    const request = state.thread && state.thread.pending_clear;
    if (!request) return;
    try {
      const result = await rpc('chat_respond_clear', { p_learner_id: state.learnerId, p_request_id: request.id, p_approve: approve });
      if (result.status === 'approved') announce('Everyone approved. The chat history was cleared for all members.');
      else if (result.status === 'declined') announce('Clear-chat request declined. History was kept.');
      await refresh();
    } catch (error) { setStatus(errorText(error), true); }
  }

  async function chatAction(action) {
    const conversation = activeConversation();
    if (!conversation) return;
    if (action === 'invite') { openGroupInvites(); return; }
    if (action === 'clear') {
      confirmAction({
        title: 'Request to clear this chat?',
        text: 'Every current member must approve. Until then, everyone keeps the history. Once all approvals are in, the messages are permanently deleted for everyone.',
        label: 'Request clear', danger: true,
        action: async () => {
          const result = await rpc('chat_request_clear', { p_learner_id: state.learnerId, p_conversation_id: conversation.id });
          if (result && result.status === 'pending') announce('Clear-chat request sent. Waiting for every member to approve.');
          await refresh();
        }
      });
      return;
    }
    if (action === 'leave') {
      confirmAction({ title: 'Leave this group?', text: 'You will lose access to this group and its messages. Other members keep the conversation.', label: 'Leave group', danger: true, action: async () => {
        await rpc('chat_leave_group', { p_learner_id: state.learnerId, p_conversation_id: conversation.id });
        state.activeId = '';
        await refresh();
      } });
      return;
    }
    try {
      if (action === 'mute') await rpc('chat_set_muted', { p_learner_id: state.learnerId, p_conversation_id: conversation.id, p_muted: !conversation.muted });
      if (action === 'archive') await rpc('chat_archive_conversation', { p_learner_id: state.learnerId, p_conversation_id: conversation.id, p_archived: !conversation.archived });
      await refresh();
    } catch (error) { setStatus(errorText(error), true); }
  }

  // Block a participant and close any shared direct message access.
  async function blockMember(id, name) {
    confirmAction({ title: 'Block ' + name + ' in chat?', text: 'This syncs across your devices. Direct messages and shared groups with this learner will be removed. It does not remove them from Friends.', label: 'Block learner', danger: true, action: async () => {
      await rpc('chat_block_learner', { p_learner_id: state.learnerId, p_blocked_id: id });
      state.activeId = '';
      await refresh();
      announce(name + ' was blocked in chat.');
    } });
  }

  async function removeMember(id, name) {
    confirmAction({ title: 'Remove ' + name + '?', text: 'They will lose access to this group. A clear-chat request, if one is pending, will no longer be valid.', label: 'Remove member', danger: true, action: async () => {
      const conversation = activeConversation();
      await rpc('chat_remove_group_member', { p_learner_id: state.learnerId, p_conversation_id: conversation.id, p_member_id: id });
      await refresh();
    } });
  }

  // Reset the robot position, memory map, speech output, and boss round state.
  function reset() {
    state.generation++;
    clearTimeout(state.refreshTimer);
    if (state.channel && A() && A().supabase) {
      try { A().supabase.removeChannel(state.channel); } catch (error) {}
    }
    if (!$('#chatShell').hidden) closeShell();
    state.channel = null;
    state.learnerId = '';
    state.ready = false;
    state.enabled = true;
    state.accessKnown = false;
    state.activeId = '';
    state.renderedConversation = '';
    state.thread = null;
    state.messages = [];
    state.conversations = [];
    state.invites = [];
    state.blocks = [];
    state.listRequest = 0;
    state.threadRequest = 0;
    state.reportMessage = null;
    state.confirmAction = null;
    state.sendClientId = '';
    state.sendBody = '';
    updateBadge();
  }

  function bind() {
    $('#messagesBtn').addEventListener('click', () => open());
    $('#chatClose').addEventListener('click', closeShell);
    $('#chatRefresh').addEventListener('click', () => refresh().catch((error) => setStatus(errorText(error), true)));
    $('#chatNewGroup').addEventListener('click', openGroupBuilder);
    $('#chatBack').addEventListener('click', () => { state.activeId = ''; state.thread = null; render(); });
    $('#chatDetailsBtn').addEventListener('click', () => showDetails(true));
    $('#chatDetailsClose').addEventListener('click', () => showDetails(false));
    $('#chatConversations').addEventListener('click', (event) => {
      const conversation = event.target.closest('[data-conversation]');
      if (conversation) selectConversation(conversation.dataset.conversation);
    });
    $('#chatInvites').addEventListener('click', (event) => {
      const accept = event.target.closest('[data-invite-accept]');
      const decline = event.target.closest('[data-invite-decline]');
      if (accept) respondInvite(accept.dataset.inviteAccept, true);
      if (decline) respondInvite(decline.dataset.inviteDecline, false);
    });
    $('#chatMessages').addEventListener('click', (event) => {
      const report = event.target.closest('[data-report-message]');
      if (report) openReport(report.dataset.reportMessage);
    });
    $('#chatOlder').addEventListener('click', loadOlder);
    $('#chatComposer').addEventListener('submit', sendMessage);
    $('#chatMessageInput').addEventListener('input', () => { $('#chatInputCount').textContent = $('#chatMessageInput').value.length + '/1000'; });
    $('#chatMessageInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('#chatComposer').requestSubmit(); }
    });
    $('#chatClearBanner').addEventListener('click', (event) => {
      const response = event.target.closest('[data-clear-respond]');
      const action = event.target.closest('[data-clear-action]');
      if (response) respondClear(response.dataset.clearRespond === 'approve');
      if (action && action.dataset.clearAction === 'cancel') {
        const request = state.thread && state.thread.pending_clear;
        if (request) rpc('chat_cancel_clear', { p_learner_id: state.learnerId, p_request_id: request.id }).then(refresh).catch((error) => setStatus(errorText(error), true));
      }
    });
    $('#chatDetailsContent').addEventListener('click', (event) => {
      const action = event.target.closest('[data-chat-action]');
      const block = event.target.closest('[data-block-member]');
      const remove = event.target.closest('[data-remove-member]');
      const unblock = event.target.closest('[data-unblock]');
      if (action) chatAction(action.dataset.chatAction);
      if (block) blockMember(block.dataset.blockMember, block.dataset.memberName);
      if (remove) removeMember(remove.dataset.removeMember, remove.dataset.memberName);
      if (unblock) rpc('chat_unblock_learner', { p_learner_id: state.learnerId, p_blocked_id: unblock.dataset.unblock }).then(refresh).catch((error) => setStatus(errorText(error), true));
    });
    $('#chatGroupFriends').addEventListener('change', (event) => {
      const input = event.target.closest('input[type="checkbox"]');
      if (!input) return;
      if (input.checked) state.groupSelection.add(input.value);
      else state.groupSelection.delete(input.value);
      $('#chatGroupCount').textContent = state.groupSelection.size + '/9 selected';
    });
    $('#chatInviteFriends').addEventListener('change', (event) => {
      const input = event.target.closest('input[type="checkbox"]');
      if (!input) return;
      if (input.checked) state.inviteSelection.add(input.value);
      else state.inviteSelection.delete(input.value);
      $('#chatInviteCount').textContent = state.inviteSelection.size + ' selected';
    });
    $('#chatGroupForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const title = $('#chatGroupTitle').value.trim();
      if (state.groupSelection.size < 2 || state.groupSelection.size > 9) { $('#chatGroupMessage').textContent = 'Choose 2 to 9 friends for a group of 3 to 10 learners.'; return; }
      $('#chatGroupCreate').disabled = true;
      try {
        const conversation = await rpc('chat_create_group', { p_learner_id: state.learnerId, p_title: title, p_member_ids: Array.from(state.groupSelection) });
        hideDialog('#chatGroupDialog');
        state.activeId = conversation.id;
        await refresh();
        await refreshThread(true);
        announce('Group created. Invitations sent.');
      } catch (error) { $('#chatGroupMessage').textContent = errorText(error); }
      finally { $('#chatGroupCreate').disabled = false; }
    });
    $('#chatInviteForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const conversation = activeConversation();
      if (!conversation || !state.inviteSelection.size) return;
      $('#chatInviteSend').disabled = true;
      try {
        await rpc('chat_invite_to_group', { p_learner_id: state.learnerId, p_conversation_id: conversation.id, p_learner_ids: Array.from(state.inviteSelection) });
        hideDialog('#chatInviteDialog');
        await refresh();
        announce('Group invitations sent.');
      } catch (error) { $('#chatInviteMessage').textContent = errorText(error); }
      finally { $('#chatInviteSend').disabled = false; }
    });
    $('#chatReportForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const conversation = activeConversation();
      if (!conversation || !state.reportMessage) return;
      $('#chatReportSend').disabled = true;
      try {
        await rpc('chat_report_message', {
          p_learner_id: state.learnerId,
          p_conversation_id: conversation.id,
          p_message_id: state.reportMessage,
          p_category: $('#chatReportCategory').value,
          p_details: $('#chatReportDetails').value.trim()
        });
        hideDialog('#chatReportDialog');
        state.reportMessage = null;
        announce('Report sent privately to the site owner.');
      } catch (error) { $('#chatReportMessage').textContent = errorText(error); }
      finally { $('#chatReportSend').disabled = false; }
    });
    $('#chatConfirmGo').addEventListener('click', async () => {
      const action = state.confirmAction;
      if (!action) return;
      $('#chatConfirmGo').disabled = true;
      try { await action(); hideDialog('#chatConfirmDialog'); }
      catch (error) { $('#chatConfirmMessage').textContent = errorText(error); }
      finally { $('#chatConfirmGo').disabled = false; state.confirmAction = null; }
    });
    document.querySelectorAll('[data-chat-close]').forEach((button) => button.addEventListener('click', () => hideDialog(button.dataset.chatClose)));
    $('#chatShell').addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) { event.preventDefault(); closeShell(); }
      if (event.key !== 'Tab' || document.querySelector('dialog[open]')) return;
      const focusable = Array.from($('#chatShell').querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]')).filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !$('#chatShell').hidden && state.activeId) refreshThread(true).catch(() => {});
    });
    window.addEventListener('tlp-auth-ready', (event) => {
      const next = event.detail && event.detail.learnerId;
      if ((next || '') !== state.learnerId) reset();
    });
    window.addEventListener('tlp-arabic-change', () => { if (state.ready) render(); });
  }

  // Expose the module public API on window.
  window.TLP_CHAT = {
    start,
    open,
    openDm: async (friendId) => open(friendId || ''),
    close: closeShell,
    reset,
    refresh: () => refresh(),
    isEnabled: featureEnabled,
    isReady: () => state.ready,
    getParentControl: (id) => rpc('chat_get_parent_control', { p_learner_id: id }),
    setParentControl: (id, enabled) => rpc('chat_set_parent_control', { p_learner_id: id, p_enabled: Boolean(enabled) })
  };

  bind();
  updateBadge();
})();
