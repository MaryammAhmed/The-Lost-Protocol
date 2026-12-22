/*
 * Module: Live match
 * Real-time duel and co-op for two devices. The player who opens the match is
 * the host: their page owns the phase, the clock and the hearts, and sends the
 * whole state once a second and on every change. Each player sends their own
 * board the same way, so a lost message or a refresh repairs itself.
 * Loaded after webgame.js and shares its top-level names.
 */
(function () {
  'use strict';
  const RULES = { duel: { rounds: 3, ms: 120000, lives: 3 }, coop: { rounds: 3, ms: 150000, lives: 4 } };
  const NAMES_ = { duel: 'Live duel', coop: 'Live co-op' };
  const AWAY = 6000, GONE = 30000, CATCH_UP = 45000;
  const CMD = {
    time_more: '+30 seconds for both of you', time_less: '30 seconds gone. Hurry!', double: 'Double points this round',
    fog: 'Fog of war: visited cells only', mirror: 'Mirror palette: blocks are reversed', budget: 'Tight block budget this round',
    heart: 'An extra heart', swap: 'New puzzle', pause: 'Match paused', resume: 'Match resumed', end: 'Match ended', watch: 'An admin is watching this match'
  };
  const PRE = TLP_LIVE.prefix, esc = TLP_LIVE.esc, sb = () => window.TLP_AUTH && TLP_AUTH.supabase;
  let L = null;

  const other = () => L.host ? 'guest' : 'host';
  const keyOf = (M, i) => i + '-' + M.seeds[i];
  const curKey = () => keyOf(L.M, L.M.round);
  const alive = () => !!L.peer && !L.bye && Date.now() - L.seen < AWAY;
  const left = () => L.M.frozen ? L.M.left : Math.max(0, L.end - Date.now());
  const pts = (p, M) => !p ? 0 : M.seeds.reduce((n, s, i) => { const k = keyOf(M, i), r = (p.res || {})[k]; return n + (r ? r.pts * (M.dbl[k] ? 2 : 1) : 0); }, 0);
  const sum = (o, M) => M.seeds.reduce((n, s, i) => n + ((o || {})[keyOf(M, i)] || 0), 0);
  function lives(p) {
    const M = L.M, k = curKey(), R = RULES[M.kind];
    if (M.kind === 'coop') return Math.max(0, R.lives + sum(M.hb, M) - sum(L.me.miss, M) - sum(L.peer && L.peer.miss, M) - M.lost);
    return Math.max(0, R.lives + (M.hb[k] || 0) - ((p.miss || {})[k] || 0));
  }
  const seeds = () => Array.from({ length: 3 }, () => TLP_SEEDED.randomSeed());
  const newMatch = (kind, game) => ({ kind, game, phase: 'lobby', round: 0, seeds: seeds(), left: 0, frozen: false, paused: false, hb: {}, dbl: {}, fx: {}, lost: 0, cut: '', why: '', guestId: '' });

  /* ---- Session ---- */
  const store = 'tlp-live:';
  function save() {
    try { sessionStorage.setItem(store + L.code, JSON.stringify({ host: L.host, kind: L.M && L.M.kind, to: L.to, me: L.me, M: L.host ? L.M : null, end: L.end, did: L.did, script: L.stage ? S.script : null })); } catch (e) {}
  }
  function load(c) { try { return JSON.parse(sessionStorage.getItem(store + c) || 'null'); } catch (e) { return null; } }

  async function open(o) {
    if (L) leave();
    const old = o.code && load(o.code), c = o.code || TLP_LIVE.code(), host = !!(o.host || (old && old.host));
    try { await TLP_AUTH.init(); } catch (e) {}
    const who = window.TLP_PRESENCE && TLP_PRESENCE.me();
    L = {
      code: c, host, to: o.to || (old && old.to) || null, peer: null, seen: Date.now(), bye: false, end: (old && old.end) || 0, stage: '', full: false,
      me: (old && old.me) || { id: TLP_LIVE.code(10), name: '', ready: 0, res: {}, miss: {} },
      M: host ? ((old && old.M) || newMatch(o.kind, 1)) : null, did: (old && old.did) || {}, resume: old && old.script, sig: '', at: 0, db: null, feed: []
    };
    L.me.name = String((who && who.name) || S.name || (host ? 'Player 1' : 'Player 2')).slice(0, 24);
    try { history.replaceState(null, '', location.pathname + '?live=' + c); } catch (e) {}
    if (!sb()) { card('<h2>Live play is offline</h2><p>Could not reach the game server. Check your connection and try again.</p>' + btn('leave', 'Back')); return; }
    const mine = L;
    L.ch = sb().channel(PRE + 'match-' + c, { config: { broadcast: { self: false } } });
    L.ch.on('broadcast', { event: 'm' }, ({ payload }) => { if (L === mine) recv(payload); });
    L.ch.subscribe(s => { if (L !== mine) return; L.on = s === 'SUBSCRIBED'; if (L.on) { L.sig = ''; if (L.host && L.M.phase === 'lobby' && L.to && !L.peer) ring(); } draw(); });
    L.tick = setInterval(tick, 200);
    touch(); L.dbTick = setInterval(touch, 15000); L.cmdTick = setInterval(commands, 5000);
    save(); draw();
  }
  function ring() {
    if (L.inv) L.inv.stop();
    const f = L.to, mine = L; L.ringing = 'ring';
    L.inv = TLP_LIVE.invite({ to: f.id, kind: L.M.kind, code: L.code }, a => { if (L === mine) { L.ringing = a; L.inv = null; draw(); } });
    draw();
  }
  function send(m) { if (L && L.ch && L.on) try { L.ch.send({ type: 'broadcast', event: 'm', payload: m }); } catch (e) {} }
  function leave() {
    if (!L) return;
    const l = L; send({ t: 'bye', id: l.me.id });
    clearInterval(l.tick); clearInterval(l.dbTick); clearInterval(l.cmdTick);
    if (l.inv) l.inv.stop();
    if (l.db) sb().rpc('live_room_touch', { p_code: l.code, p_kind: l.M ? l.M.kind : 'duel', p_name: l.me.name, p_status: 'over' }).then(() => {}, () => {});
    setTimeout(() => { try { sb().removeChannel(l.ch); } catch (e) {} }, 400);
    try { sessionStorage.removeItem(store + l.code); history.replaceState(null, '', location.pathname); } catch (e) {}
    L = null;
    const ov = $('#liveOv'); if (ov) ov.remove();
    const pk = $('#livePeek'); if (pk) pk.remove();
    stopGhost(); stopMissionTimer();
    if (modeRun && modeRun.live) { modeRun.live = null; menu(); }
  }

  function recv(p) {
    if (!p) return;
    if (p.t === 'cmd') { commands(); return; }
    if (p.t === 'bye') { if (L.peer && p.id === L.peer.id) { L.bye = true; if (L.host && L.M.phase === 'lobby') { L.peer = null; L.M.guestId = ''; L.bye = false; } draw(); } return; }
    if (p.t === 'm' && !L.host) {
      if (p.guestId && p.guestId !== L.me.id) { L.full = true; draw(); return; }
      L.full = false;
      const was = L.M, end = Date.now() + p.left;
      if (!was || was.phase !== p.phase || was.round !== p.round || was.frozen !== p.frozen || Math.abs(end - L.end) > 400) L.end = end;
      L.M = p; draw(); if (!was) touch();
    }
    if (p.t === 'p' && p.id !== L.me.id) {
      if (L.host) {
        if (L.M.guestId && L.M.guestId !== p.id) { if (L.M.phase !== 'lobby' || alive()) return; }
        if (L.M.guestId !== p.id) { L.M.guestId = p.id; L.sig = ''; }
        if (L.inv) { L.inv.stop(); L.inv = null; } L.ringing = '';
      } else if (p.role !== 'host') return;
      const fresh = !L.peer || !alive();
      L.peer = p; L.seen = Date.now(); L.bye = false;
      if (fresh) draw();
    }
  }

  /* ---- Host clock ---- */
  function go(phase, ms) { L.M.phase = phase; L.end = Date.now() + ms; }
  function hostStep() {
    const M = L.M, now = Date.now(), here = alive();
    if (M.phase !== 'lobby' && M.phase !== 'over' && (L.bye || now - L.seen > GONE)) { M.why = 'left'; M.frozen = false; M.paused = false; go('over', 0); return; }
    if (M.phase === 'lobby' || M.phase === 'over') {
      const g = M.phase === 'over' ? M.game + 1 : M.game;
      if (here && L.me.ready === g && L.peer.ready === g) {
        if (M.phase === 'over') { L.M = Object.assign(newMatch(M.kind, g), { guestId: M.guestId }); }
        go('count', 3800);
      }
      return;
    }
    const freeze = M.paused || !here;
    if (freeze !== M.frozen) { if (freeze) M.left = Math.max(0, L.end - now); else L.end = now + M.left; M.frozen = freeze; }
    if (freeze) return;
    const k = curKey(), a = (L.me.res || {})[k], b = (L.peer.res || {})[k];
    if (M.phase === 'count') { if (now >= L.end && L.me.at === k && L.peer.at === k) go('play', RULES[M.kind].ms); return; }
    if (M.phase === 'play') {
      if (M.kind === 'coop' && lives() <= 0) { M.why = 'lives'; go('over', 0); return; }
      if (M.kind === 'duel' && (a || b) && !(a && b) && M.cut !== k) { M.cut = k; if (L.end - now > CATCH_UP) L.end = now + CATCH_UP; }
      if (now >= L.end && M.kind === 'coop' && !a && !b) M.lost++;
      if ((a && b) || now >= L.end) go('between', 4500);
      return;
    }
    if (M.phase === 'between' && now >= L.end) {
      if (M.kind === 'coop' && lives() <= 0) { M.why = 'lives'; go('over', 0); }
      else if (M.round + 1 < M.seeds.length) { M.round++; go('count', 3800); }
      else { M.why = 'done'; go('over', 0); }
    }
  }

  /* ---- Own board ---- */
  function lines() {
    const out = [];
    (function w(a, d) { a.forEach(b => { if (out.length < 40) out.push([d, b.t, String(one(b) || '').replace(/<[^>]*>/g, '').slice(0, 60)]); w(kids(b), d + 1); }); })(S.script, 0);
    return out;
  }
  function stage() {
    const M = L.M, k = curKey();
    if (L.stage === k) return;
    L.stage = k; S.run = false;
    const q = M.seeds.map((s, i) => ({ seedMode: true, gen: TLP_SEEDED.createRun('seed', s, { count: 3 }).stages[i].gen, timeLimitMs: RULES[M.kind].ms }));
    const spot = modeRun ? modeRun.returnSpot : { c: S.ci, l: S.li };
    modeRun = { live: api, kind: M.kind, seedMode: true, title: NAMES_[M.kind], seed: M.seeds[M.round], queue: q, index: M.round, points: 0, scripts: [], stageLog: [], returnSpot: spot, coop: null, duel: null, modifier: null, rules: { lives: 3, maxLives: 3, timeLimitMs: RULES[M.kind].ms, hintCost: 20, streak: 0, maxStreak: 0, hints: 0, hintsTotal: 0, misses: 0, runT0: Date.now(), totalTimeMs: 0, stageT0: 0 } };
    document.querySelectorAll('.modal').forEach(m => { if (m.id !== 'commsModal') m.hidden = true; });
    showModeStage();
    L.fx = ''; L.me.at = k;
    if (L.resume && M.phase !== 'count') { S.script = L.resume; const w = a => a.forEach(b => { S.id = Math.max(S.id, b.id); w(kids(b)); }); w(S.script); render(); }
    L.resume = null;
    try { TLP_PRESENCE.setActivity('Playing a ' + NAMES_[M.kind].toLowerCase()); } catch (e) {}
  }
  function effects() {
    const f = L.M.fx[curKey()] || [], sig = f.join();
    if (L.fx === sig) return;
    L.fx = sig;
    track.classList.toggle('fogmod', f.includes('fog'));
    GENLV.cap = f.includes('budget') ? Math.max(3, (GENLV.par || 4) + 1) : 0;
    $('#pal').classList.toggle('mirrored', f.includes('mirror'));
  }
  const api = {
    // The robot solved the puzzle with n blocks.
    solved(n) {
      const k = curKey(); if (L.M.phase !== 'play' || L.me.res[k]) return;
      const par = GENLV.par || n, st = n <= par ? 3 : n <= par + 1 ? 2 : 1, secs = Math.round(left() / 1000);
      const got = Math.max(20, Math.max(50, 500 - n * 25 + st * 50) + Math.min(150, secs * 2) - (modeRun.rules.hints || 0) * 20);
      L.me.res[k] = { pts: got, n, left: secs };
      L.sig = ''; try { confetti(); } catch (e) {}
      draw();
    },
    // A failed run costs a heart. Returns the note shown with the message.
    miss() {
      const k = curKey(); if (L.M.phase !== 'play') return '';
      L.me.miss[k] = (L.me.miss[k] || 0) + 1; L.sig = '';
      const n = lives(L.me);
      if (!n && L.M.kind === 'duel') { L.me.res[k] = { pts: 0, out: true }; draw(); return ' <b>No hearts left this round.</b>'; }
      return L.M.kind === 'coop' ? ' <b>-1 shared heart</b> (' + n + ' left).' : ' <b>-1 heart</b> (' + n + ' left).';
    },
    bar, leave
  };

  /* ---- Drawing ---- */
  const btn = (a, t, ghost) => '<button type="button" class="btn' + (ghost ? ' ghost' : '') + '" data-live="' + a + '">' + t + '</button>';
  function card(html) {
    let ov = $('#liveOv');
    if (!html) { if (ov) ov.remove(); return; }
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'liveOv'; ov.className = 'coop-pass live-ov';
      ov.innerHTML = '<div class="cp-card" role="dialog" aria-modal="true" aria-label="Live match"></div>';
      ov.onclick = click; document.body.appendChild(ov);
    }
    const c = ov.firstChild; if (c._h !== html) { c._h = html; c.innerHTML = html; }
  }
  const plate = (p, sub, on) => '<span class="cp-player' + (on ? ' on' : '') + '"><b>' + esc(p ? p.name : 'Waiting...') + '</b><small>' + sub + '</small></span>';
  function lobby() {
    const M = L.M, here = alive(), f = L.to;
    const mine = L.me.ready === M.game, theirs = here && L.peer.ready === M.game;
    let h = '<h2>' + NAMES_[M.kind] + '</h2><div class="cp-players">' + plate(L.me, mine ? 'Ready' : 'Here', mine) + plate(here ? L.peer : f ? { name: f.name } : null, here ? (theirs ? 'Ready' : 'Here') : 'Not here yet', theirs) + '</div>';
    if (here) return h + '<p>' + (M.kind === 'duel' ? 'You both get the same three puzzles at the same time. Most points wins.' : 'Solve the same three puzzles together. You share four hearts, and you can see each other\'s blocks.') + ' The clock starts when you are both ready.</p><div class="live-row">' + (mine ? '<button class="btn" disabled>Waiting for ' + esc(L.peer.name) + '</button>' : btn('ready', "I'm ready")) + btn('leave', 'Leave', 1) + '</div>';
    if (!L.host) return h + '<p>Waiting for the other player to come back.</p>' + btn('leave', 'Leave', 1);
    const R = { ring: 'Calling ' + esc(f && f.name) + '. The game starts once they join.', no: esc(f && f.name) + ' declined.', busy: esc(f && f.name) + ' is busy right now.', none: esc(f && f.name) + ' did not answer.', refused: 'The invite could not be sent. Check that you are still friends.', yes: esc(f && f.name) + ' is joining.' };
    if (f && L.ringing) h += '<p role="status">' + R[L.ringing] + '</p>' + (L.ringing === 'ring' || L.ringing === 'yes' ? '' : btn('again', 'Invite again'));
    else {
      let fr = []; try { fr = TLP_PRESENCE.friends().filter(x => x.online && idOf(x)); } catch (e) {}
      h += '<p>' + (fr.length ? 'Pick a friend who is online, or send the link.' : 'No friends are online right now. Send a friend the link instead.') + '</p><div class="live-friends">' + fr.slice(0, 8).map(x => '<button type="button" class="btn ghost sm" data-live="pick" data-pid="' + esc(x.pid) + '">Invite ' + esc(x.name) + '</button>').join('') + '</div>';
    }
    return h + '<div class="live-row">' + btn('link', 'Copy invite link', 1) + btn('local', 'Play on one device', 1) + btn('leave', 'Cancel', 1) + '</div>';
  }
  function result() {
    const M = L.M, a = pts(L.me, M), b = pts(L.peer, M), pn = L.peer ? L.peer.name : 'Your friend';
    const t = M.why === 'left' ? esc(pn) + ' left the match' : M.why === 'admin' ? 'An admin ended the match' : M.kind === 'coop' ? (M.why === 'lives' ? 'Out of hearts' : 'Co-op complete!') : a === b ? "It's a tie!" : a > b ? 'You win!' : esc(pn) + ' wins!';
    const again = L.me.ready === M.game + 1;
    return '<h2>' + t + '</h2><div class="cp-players">' + plate(L.me, a + ' points', a >= b) + plate(L.peer, b + ' points', b >= a) + '</div><p>' + (M.kind === 'coop' ? 'Team score: ' + (a + b) + ' points. ' : '') + 'Your campaign progress was not changed.</p><div class="live-row">' + (M.why === 'left' || !alive() ? '' : again ? '<button class="btn" disabled>Waiting for ' + esc(pn) + '</button>' : btn('rematch', 'Rematch')) + btn('leave', 'Leave', 1) + '</div>';
  }
  function draw() {
    if (!L) return;
    const M = L.M;
    if (L.full) return card('<h2>This match is full</h2><p>Two players are already in it.</p>' + btn('leave', 'Back'));
    if (!M) return card('<h2>Joining the match</h2><p>Waiting for the host. If nothing happens, the invite may have ended.</p>' + btn('leave', 'Cancel', 1));
    if (M.phase === 'lobby') return card(lobby());
    if (M.phase === 'over') return card(result());
    if (!L.host && L.bye) return card('<h2>' + esc(L.peer.name) + ' left the match</h2>' + btn('leave', 'Back'));
    if (M.frozen || !alive()) return card(M.paused ? '<h2>Paused</h2><p>An admin paused the match. The clock is stopped for both of you.</p>' : '<h2>Reconnecting</h2><p>Waiting for ' + esc(L.peer ? L.peer.name : 'your friend') + '. The clock is stopped.</p>' + btn('leave', 'Leave', 1));
    if (M.phase === 'count') { const n = Math.ceil(left() / 1000); return card('<p>Round ' + (M.round + 1) + ' of ' + M.seeds.length + '</p><h2 class="live-count" aria-live="assertive">' + (n > 3 ? 'Get ready' : n || 'Go') + '</h2>'); }
    if (M.phase === 'between') {
      const k = curKey(), a = L.me.res[k], b = L.peer && L.peer.res[k], w = r => r && !r.out ? 'Solved with ' + r.n + ' blocks' : 'Not solved';
      return card('<h2>Round ' + (M.round + 1) + ' done</h2><div class="cp-players">' + plate(L.me, w(a) + '<br>' + pts(L.me, M) + ' points', a && !a.out) + plate(L.peer, w(b) + '<br>' + pts(L.peer, M) + ' points', b && !b.out) + '</div>');
    }
    card('');
  }
  function bar(el) {
    const M = L.M, k = curKey(), hearts = n => '<span class="mb-lives" aria-label="' + n + ' hearts left">' + '<i class="on" aria-hidden="true">&#9829;</i>'.repeat(n) + (n ? '' : '<i class="off" aria-hidden="true">&#9829;</i>') + '</span>';
    const who = (p, me) => { const r = p.res[k]; const st = r ? (r.out ? 'out this round' : 'solved') : p.run ? 'running' : (p.n || 0) + ' blocks'; return '<span class="mb-player' + (r && !r.out ? ' on' : '') + '"><b>' + esc(me ? 'You' : p.name) + '</b><small>' + pts(p, M) + ' pts, ' + st + '</small>' + (M.kind === 'duel' ? hearts(lives(p)) : '') + '</span>'; };
    const fx = (M.fx[k] || []).map(f => ({ fog: 'Fog', mirror: 'Mirror', budget: 'Max ' + (GENLV && GENLV.cap) + ' blocks' }[f])).concat(M.dbl[k] ? 'Double points' : []);
    const html = '<div class="mb-left"><span class="mb-badge mb-' + M.kind + '">' + NAMES_[M.kind] + '</span><span class="mb-stage">Round <b>' + (M.round + 1) + '</b> / ' + M.seeds.length + '</span>' + (M.kind === 'coop' ? hearts(lives()) : '') + '</div><div class="mb-mid"><span class="mb-coop">' + who(L.me, 1) + (L.peer ? who(L.peer) : '') + '</span></div><div class="mb-right">' + fx.map(x => '<span class="mb-mod">' + x + '</span>').join('') + (L.watched ? '<span class="mb-mod">Admin watching</span>' : '') + '<button type="button" class="mb-share" data-live="voice">' + (L.peer && L.peer.voice && !L.me.voice ? 'Join ' + esc(L.peer.name) + ' in voice' : 'Voice') + '</button><button type="button" class="mb-share" data-live="leave">Leave</button></div>';
    el.hidden = false; el.onclick = click;
    if (el._h !== html || !el.firstChild) { el._h = html; el.innerHTML = html; }
  }
  function peek() {
    let el = $('#livePeek');
    if (L.M.kind !== 'coop' || L.M.phase !== 'play' || !L.peer) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('details'); el.id = 'livePeek'; el.className = 'live-peek card'; el.open = innerWidth > 900; $('#modeBar').after(el); }
    const html = '<summary>' + esc(L.peer.name) + "'s blocks</summary><ol>" + ((L.peer.lines || []).map(x => '<li style="--d:' + (+x[0] || 0) + '">' + esc(x[2]) + '</li>').join('') || '<li>No blocks yet</li>') + '</ol>';
    if (el._h !== html) { el._h = html; el.innerHTML = html; }
  }
  function ghost() {
    let g = document.getElementById('ghost');
    if (!L.peer || L.peer.at !== L.me.at) return;
    if (!g) { g = document.createElement('div'); g.id = 'ghost'; g.className = 'ghost'; g.setAttribute('aria-hidden', 'true'); g.innerHTML = '<div class="bd"></div>'; track.appendChild(g); }
    g.hidden = !L.peer.pos;
    g.style.setProperty('--gp', Math.max(0, Math.min(8, +L.peer.pos || 0)));
  }

  function tick() {
    if (!L) return;
    // After this page itself froze, give the friend's messages time to arrive.
    if (Date.now() - L.last > 3000) L.seen = Date.now();
    L.last = Date.now();
    if (L.host) hostStep();
    const M = L.M, now = Date.now();
    if (M && M.phase !== 'lobby' && M.phase !== 'over' && !L.full) {
      stage(); effects();
      const k = curKey(), playing = M.phase === 'play' && !M.frozen && alive();
      modeRun.stageLock = !playing || !!L.me.res[k] || (M.kind === 'coop' && lives() <= 0);
      if (!playing && S.run) S.run = false;
      if (M.phase === 'play') { S.missionTotal = RULES[M.kind].ms; S.missionTimeLeft = left(); updateMissionTimerDisplay(); }
      renderModeBar(); peek(); ghost();
    }
    if (M && M.phase === 'over' && L.stage) { L.stage = ''; S.run = false; stopMissionTimer(); peek(); }
    if (M) { L.me.pos = pos; L.me.n = L.stage ? count(S.script) : 0; L.me.run = !!S.run; L.me.lines = L.stage ? lines() : []; }
    L.me.voice = !!commsChan && commsRoom === 'V' + L.code;
    const p = Object.assign({ t: 'p', role: L.host ? 'host' : 'guest' }, L.me);
    if (L.host) { M.left = M.frozen ? M.left : Math.max(0, L.end - now); }
    const sig = JSON.stringify([p, M && L.host ? Object.assign({}, M, { left: 0 }) : 0, L.host && M.cut]);
    if (L.on && (sig !== L.sig || now - L.at > 1000)) { L.sig = sig; L.at = now; send(p); if (L.host) send(Object.assign({ t: 'm' }, M)); save(); }
    draw();
  }

  /* ---- Admin challenges: only rows the server accepted from an admin count ---- */
  async function touch() {
    if (!L || L.db === false || !TLP_AUTH.getCurrentUser || !TLP_AUTH.getCurrentUser() || L.full || !L.M) return;
    const l = L, r = await sb().rpc('live_room_touch', { p_code: l.code, p_kind: l.M.kind, p_name: l.me.name, p_status: l.M.phase }).then(x => x, () => ({ error: {} }));
    if (!r.error) { const first = !l.db; l.db = true; if (first) commands(); } else if (TLP_LIVE.missing(r.error)) l.db = false;
  }
  async function commands() {
    if (!L || !L.db || L.reading) return;
    const l = L; l.reading = true;
    const r = await sb().from('live_commands').select('id,kind').eq('room', l.code).order('id', { ascending: false }).limit(30).then(x => x, () => ({}));
    l.reading = false;
    if (L !== l || !r.data) return;
    r.data.reverse().forEach(c => { if (!l.did[c.id] && CMD[c.kind]) { l.did[c.id] = 1; obey(c.kind); } });
    save();
  }
  function obey(c) {
    const M = L.M;
    if (c === 'watch') L.watched = true;
    if (L.stage || c === 'watch') banner(CMD[c]);
    if (!L.host || !M || M.phase === 'lobby' || M.phase === 'over') return;
    const k = curKey(), now = Date.now();
    if (c === 'end') { M.why = 'admin'; M.frozen = M.paused = false; go('over', 0); }
    else if (c === 'pause' || c === 'resume') M.paused = c === 'pause';
    else if (c === 'double') M.dbl[k] = 1;
    else if (c === 'heart') M.hb[k] = (M.hb[k] || 0) + 1;
    else if (c === 'swap') { M.seeds[M.round] = TLP_SEEDED.randomSeed(); M.paused = M.frozen = false; go('count', 3800); }
    else if (c === 'fog' || c === 'mirror' || c === 'budget') { const f = M.fx[k] = M.fx[k] || []; if (!f.includes(c)) f.push(c); }
    else if (M.phase === 'play') { const d = c === 'time_more' ? 30000 : -30000, cur = M.frozen ? M.left : L.end - now, next = Math.max(Math.min(cur, 10000), cur + d); if (M.frozen) M.left = next; else L.end = now + next; }
    L.sig = '';
  }
  function banner(t) {
    let b = $('#liveBanner'); if (b) b.remove();
    b = document.createElement('div'); b.id = 'liveBanner'; b.className = 'live-banner'; b.setAttribute('role', 'status');
    b.innerHTML = '<small>Game master</small><b>' + esc(t) + '</b>';
    document.body.appendChild(b); setTimeout(() => b.remove(), 4500);
  }

  const idOf = f => { if (f.learner_id) return f.learner_id; const o = TLP_PRESENCE.onlineMap()[f.pid]; return o ? o.learner_id : ''; };
  function click(e) {
    const b = e.target.closest('[data-live]'); if (!b || !L) return;
    const a = b.dataset.live;
    if (a === 'ready') L.me.ready = L.M.game;
    else if (a === 'rematch') L.me.ready = L.M.game + 1;
    else if (a === 'leave') { leave(); return; }
    else if (a === 'local') { const k = L.M.kind; leave(); startMode(k, false, null, { partner: 'Player 2' }); return; }
    else if (a === 'again') ring();
    else if (a === 'pick') { const f = TLP_PRESENCE.friends().find(x => x.pid === b.dataset.pid); if (f) { L.to = { id: idOf(f), name: f.name }; ring(); } }
    else if (a === 'link') { copyText(location.origin + location.pathname + '?live=' + L.code, 'Invite link copied.'); b.textContent = 'Link copied'; return; }
    else if (a === 'voice') { openCommsRoom('V' + L.code, L.peer && L.peer.name); return; }
    draw();
  }
  window.TLP_LIVE_BUSY = inv => !!L && !!L.M && L.M.phase !== 'lobby' && L.M.phase !== 'over';
  window.TLP_LIVE_MATCH = { open, leave, state: () => L };
  window.addEventListener('pagehide', () => { if (L) save(); });

  /* ---- Entry points ---- */
  const host = kind => open({ host: true, kind });
  [['multiCoop', 'coop'], ['hfCoop', 'coop'], ['multiDuel', 'duel'], ['hfDuel', 'duel']].forEach(([id, k]) => { const b = document.getElementById(id); if (b) b.onclick = () => host(k); });
  const q = new URLSearchParams(location.search);
  if (q.get('live')) {
    const c = q.get('live').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24), kind = q.get('host');
    setTimeout(() => open({ code: c, host: !!RULES[kind], kind, to: q.get('to') ? { id: q.get('to'), name: q.get('name') || 'your friend' } : null }), 150);
  }
})();
