/*
 * Module: Live invites
 * Rings a friend for a duel, a co-op game or a voice call, on any page. Each
 * learner listens on one inbox channel. When the play_invites table exists
 * (migration 20261222010000) invites are friend-checked rows and the channel only
 * says "look now"; until then the invite itself travels over the channel. Room
 * codes never go into the shared presence list, which every visitor can read.
 */
(function () {
  'use strict';
  if (window.TLP_LIVE) return;

  var PRE = window.TLP_LIVE_PREFIX || 'tlp-';
  var KINDS = { duel: 'a duel', coop: 'a co-op game', call: 'a voice call' };
  var QUIET = ['dnd', 'busy', 'sleeping', 'invisible'];
  var RING_MS = 4000, inbox = null, inboxId = '', rows = null;
  var answered = {}, waiting = {}, shown = null, hideTimer = 0;

  function P() { return window.TLP_PRESENCE; }
  function sb() { return window.TLP_AUTH && TLP_AUTH.supabase; }
  function me() { return P() && P().me ? P().me() : null; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function code(n) {
    var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = new Uint32Array(n || 14), out = '';
    crypto.getRandomValues(b);
    for (var i = 0; i < b.length; i++) out += abc[b[i] % 32];
    return out;
  }
  function missing(e) { return !!e && /PGRST20[25]|42P01|42883/.test(String(e.code)); }
  function friendOf(id, pid) {
    var list = []; try { list = P().friends(); } catch (e) {}
    return list.filter(function (f) { return (id && f.learner_id === id) || (pid && f.pid === pid); })[0] || null;
  }
  // True or false once known, null while the answer is still unclear.
  async function hasRows() {
    if (rows !== null || !sb()) return rows;
    try {
      var r = await sb().from('play_invites').select('id').limit(1);
      rows = !r.error ? true : missing(r.error) ? false : null;
    } catch (e) {}
    return rows;
  }
  function send(ch, payload) { try { ch.send({ type: 'broadcast', event: 'inv', payload: payload }); } catch (e) {} }

  function open(kind, c) {
    location.href = 'webgame.html?' + (kind === 'call' ? 'comms=' : 'live=') + encodeURIComponent(c);
  }
  function answer(inv, ans) {
    answered[inv.code] = ans;
    hide();
    var ch = inv.reply = sb().channel(PRE + 'inbox-' + inv.from);
    var went = false, done = function () { if (went) return; went = true; if (ans === 'yes') open(inv.kind, inv.code); };
    var t = setTimeout(done, 1500);
    ch.subscribe(function (s) {
      if (s !== 'SUBSCRIBED') return;
      send(ch, { type: 'reply', code: inv.code, ans: ans });
      clearTimeout(t); setTimeout(function () { try { sb().removeChannel(ch); } catch (e) {} done(); }, 250);
    });
    if (inv.id) sb().rpc('answer_play_invite', { p_id: inv.id, p_status: ans === 'yes' ? 'accepted' : 'declined' }).then(function () {}, function () {});
  }
  function hide() { var el = document.getElementById('liveInvite'); if (el) el.remove(); shown = null; clearTimeout(hideTimer); }
  function show(inv) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, RING_MS * 3);
    if (shown === inv.code) return;
    hide(); shown = inv.code;
    var el = document.createElement('div');
    el.id = 'liveInvite'; el.className = 'live-invite'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', 'Invite from ' + inv.name);
    el.innerHTML = '<span><b>' + esc(inv.name) + '</b> invites you to ' + KINDS[inv.kind] + '.</span><span class="li-go"><button type="button" class="btn sm" data-a="yes">Join</button><button type="button" class="btn ghost sm" data-a="no">Decline</button></span>';
    el.onclick = function (e) { var b = e.target.closest('[data-a]'); if (b) answer(inv, b.dataset.a); };
    document.body.appendChild(el);
  }
  function ring(inv) {
    if (!KINDS[inv.kind] || !/^[A-Z0-9]{8,24}$/.test(inv.code)) return;
    if (answered[inv.code]) { if (answered[inv.code] !== 'yes') answer(inv, answered[inv.code]); return; }
    var quiet = QUIET.indexOf(P().status()) >= 0;
    if (quiet || (window.TLP_LIVE_BUSY && TLP_LIVE_BUSY(inv))) { answer(inv, 'busy'); return; }
    show(inv);
  }
  async function onMessage(p) {
    if (!p) return;
    if (p.type === 'reply') { var w = waiting[p.code]; if (w) w(p.ans); return; }
    if (p.type === 'cancel') { if (shown === p.code) hide(); return; }
    if (p.type === 'poke' && await hasRows()) {
      var r = await sb().from('play_invites').select('id,kind,code,from_learner,status,created_at').eq('id', String(p.id)).maybeSingle();
      var d = r.data, f = d && friendOf(d.from_learner);
      if (f && d.status === 'ringing' && Date.now() - Date.parse(d.created_at) < 300000) ring({ id: d.id, kind: d.kind, code: d.code, from: d.from_learner, name: f.name });
    } else if (p.type === 'invite' && (await hasRows()) === false) {
      var g = friendOf(p.from, p.pid);
      if (g) ring({ kind: p.kind, code: String(p.code), from: String(p.from), name: g.name });
    }
  }
  function listen() {
    var m = me(), c = sb();
    if (!m || !c || inboxId === m.id) return;
    if (inbox) try { c.removeChannel(inbox); } catch (e) {}
    inboxId = m.id;
    inbox = c.channel(PRE + 'inbox-' + m.id);
    inbox.on('broadcast', { event: 'inv' }, function (x) { onMessage(x.payload); });
    inbox.subscribe();
  }

  /*
   * Rings a friend until they answer or a minute passes.
   * @param {{to:string, kind:string, code:string}} o Friend's learner id, kind and room.
   * @param {(answer:'yes'|'no'|'busy'|'none'|'refused')=>void} cb Called once.
   * @returns {{stop:Function}}
   */
  function invite(o, cb) {
    var m = me(), c = sb(), timer = 0, id = '', over = false;
    var ch = c.channel(PRE + 'inbox-' + o.to);
    function stop(ans) {
      if (over) return; over = true;
      clearInterval(timer); delete waiting[o.code];
      if (ans !== 'yes') send(ch, { type: 'cancel', code: o.code });
      setTimeout(function () { try { c.removeChannel(ch); } catch (e) {} }, 400);
      if (ans && cb) cb(ans);
    }
    waiting[o.code] = stop;
    var t0 = Date.now();
    ch.subscribe(async function (s) {
      if (s !== 'SUBSCRIBED' || timer || over) return;
      timer = -1;
      if (await hasRows() !== false) {
        var r = await c.rpc('send_play_invite', { p_from: m.id, p_to: o.to, p_kind: o.kind, p_code: o.code });
        if (r.error && !missing(r.error)) { stop('refused'); return; }
        id = r.data || '';
      }
      var go = function () {
        if (Date.now() - t0 > 60000) { stop('none'); return; }
        send(ch, id ? { type: 'poke', id: id } : { type: 'invite', kind: o.kind, code: o.code, from: m.id, pid: m.player_id });
      };
      if (over) return;
      go(); timer = setInterval(go, RING_MS);
    });
    return { stop: function () { stop(''); } };
  }

  window.TLP_LIVE = { code: code, invite: invite, prefix: PRE, missing: missing, esc: esc };
  function boot() {
    if (!P()) return;
    P().onChange(listen);
    if (P().start) P().start().then(listen, function () {});
    listen();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
