/*
 * Module: Administrator Dashboard Controller
 * Provides owner only inspection panels for accounts, learners, lifelines,
 * leaderboards, feedback, story scripts, streaks, and database diagnostics,
 * plus maintenance actions for bug status, lifeline refills, and test data.
 */

const $ = (s) => document.querySelector(s);
// Escape HTML special characters before inserting dynamic text into markup.
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const A = () => window.TLP_AUTH;
const fmt = (d) => { try { return d ? new Date(d).toLocaleString() : ''; } catch (e) { return ''; } };
const say = (t, bad) => { const m = $('#msg'); m.textContent = t || ''; m.style.color = bad ? '#ef7a8c' : ''; };
let current = 'overview';







// Story structure shown on the Story tab: six acts, their chapter ids and the
// guardian (boss) chapter that closes each act. The last act is optional bonus.
const STORY_ACTS = [
  { t: 'The Basics', d: 'How programs think: steps, boxes, repeats and decisions.', ch: [4, 0, 1, 2], boss: 3 },
  { t: 'Data', d: 'What information is, and how to handle it safely.', ch: [5, 6, 7, 8], boss: 9 },
  { t: 'Tools', d: 'Do more with less code: maths, lists, input and notes.', ch: [10, 11, 12, 13], boss: 14 },
  { t: 'Structure', d: 'Build bigger programs from small reusable parts.', ch: [15, 16, 17, 18], boss: 19 },
  { t: 'Bits and Bytes', d: 'Go deep on the switches inside every computer.', ch: [20, 21, 22, 23], boss: 24 },
  { t: 'Mastery', d: 'Optional bonus: debug, search and optimise like a real programmer.', ch: [25, 26, 27, 28], boss: 29, bonus: true }
];
const CH_TITLES = {
  0: 'Variables', 1: 'Loops', 2: 'Logic', 3: 'The Glitch',
  4: 'Programming', 5: 'Constants', 6: 'Data Types', 7: 'Type Casting', 8: 'Strings', 9: 'The Hoarder',
  10: 'Operators', 11: 'Arrays', 12: 'Input and Output', 13: 'Comments', 14: 'The Cipher',
  15: 'Functions', 16: 'Scope', 17: 'Recursion', 18: 'Bits and Binary', 19: 'The Echo',
  20: 'Bits and Bytes', 21: 'Binary Counting', 22: 'Binary Maths', 23: 'Bit Operations', 24: 'The Byte',
  25: 'Debugging', 26: 'Searching', 27: 'Finding the Biggest', 28: 'Optimising', 29: 'The Origin'
};
// Which age band version of the story to preview (kid/teen/std). Persisted so
// the administrator returns to the same version after a reload.
let storyVer = 'std';
const S = () => window.TLP_STORY;
const SPATH = () => (storyVer === 'kid' ? 'g16' : 'adult');



/** * Renders one story scene group with its "where/when" metadata and an optional * link that replays the animation inside the game. * @param {string} title Group heading. * @param {string} where Where the scene appears in the game. * @param {string} when When it plays. * @param {Array} arr Story lines from TLP_STORY. * @param {string} [watch] Watch id for the replay link. * @returns {string} HTML fragment, or '' when there are no lines. */
function storyBlock(title, where, when, arr, watch) {
  if (!arr || !arr.length) return '';
  return '<div class="stblock"><h4>' + esc(title) + '</h4>' +
    '<p class="stmeta"><b>Where</b> ' + esc(where) + '<br><b>When</b> ' + esc(when) + '</p>' +
    '<div class="stlines">' + S().lines(arr) + '</div>' +
    (watch ? '<p class="stwatch"><a class="row-btn" href="webgame.html?watch=' + encodeURIComponent(watch) + '&path=' + encodeURIComponent(SPATH()) + '">▶ Watch the animation</a></p>' : '') +
    '</div>';
}


// Serialises rows to RFC 4180 style CSV, quoting fields that contain commas,
// quotes or newlines and doubling embedded quotes.
function csvText(rows) {
  return rows.map((r) => r.map((v) => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
}
/** * Triggers a client side download of the CSV. The UTF 8 BOM keeps Excel happy * with non ASCII names; the object URL is revoked after the click. * @param {string} name Base file name without extension. * @param {Array<Array>} rows Header row plus data rows. */
function downloadCsv(name, rows) {
  const blob = new Blob(['\ufeff' + csvText(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name + '-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}






/** * Builds a simple table from a header list and pre escaped row strings. * @param {string[]} head Column headings. * @param {string[]} rows Table row HTML. * @returns {string} Table HTML or a friendly empty state. */
function table(head, rows) {
  if (!rows.length) return '<p>Nothing to show.</p>';
  return '<table><thead><tr>' + head.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
}

/*
 * Tab implementations. Each is an async function that returns HTML; show() * injects the result into #panel. Read only tabs fetch on demand so switching * tabs always reflects current server data rather than a stale cache. */
/* ==== Live games: watch both boards and send challenges ==== */
const LG_CMDS = [['time_more', '+30 seconds'], ['time_less', '-30 seconds'], ['double', 'Double points'], ['heart', 'Extra heart'], ['fog', 'Fog'], ['mirror', 'Mirror palette'], ['budget', 'Block budget'], ['swap', 'New puzzle'], ['pause', 'Pause'], ['resume', 'Resume'], ['end', 'End match']];
const LG = {
  ch: null, code: '', m: null, p: {}, timer: 0, end: 0,
  stop() { if (this.ch) { try { A().supabase.removeChannel(this.ch); } catch (e) {} } clearInterval(this.timer); this.ch = null; this.code = ''; this.m = null; this.p = {}; },
  watch(code) {
    this.stop(); this.code = code;
    this.ch = A().supabase.channel((window.TLP_LIVE_PREFIX || 'tlp-') + 'match-' + code, { config: { broadcast: { self: false } } });
    this.ch.on('broadcast', { event: 'm' }, ({ payload }) => {
      if (!payload) return;
      if (payload.t === 'm') { this.m = payload; this.end = Date.now() + payload.left; }
      if (payload.t === 'p') this.p[payload.role === 'host' ? 'host' : 'guest'] = Object.assign({ seen: Date.now() }, payload);
    });
    this.ch.subscribe((s) => { if (s === 'SUBSCRIBED') this.send('watch'); });
    $('#panel').innerHTML = '<button type="button" class="row-btn" data-lg="list">Back to live games</button><h3 id="lgHead">Connecting...</h3><div class="lg-boards" id="lgBoards"></div><h4>Send a challenge to both players</h4><div class="lg-cmds">' + LG_CMDS.map((c) => '<button type="button" class="row-btn" data-lg="cmd" data-cmd="' + c[0] + '">' + c[1] + '</button>').join('') + '</div>';
    this.timer = setInterval(() => this.draw(), 250);
  },
  async send(kind) {
    const r = await A().supabase.from('live_commands').insert({ room: this.code, kind });
    if (r.error) { say('Could not send: ' + r.error.message, true); return; }
    if (this.ch) this.ch.send({ type: 'broadcast', event: 'm', payload: { t: 'cmd' } });
    if (kind !== 'watch') say('Sent: ' + (LG_CMDS.find((c) => c[0] === kind) || ['', kind])[1] + '.');
  },
  draw() {
    const box = $('#lgBoards'), M = this.m; if (!box) { this.stop(); return; }
    if (!M) return;
    const k = M.round + '-' + M.seeds[M.round], secs = Math.ceil((M.frozen ? M.left : Math.max(0, this.end - Date.now())) / 1000);
    const st = { lobby: 'In the lobby', count: 'Starting', play: secs + ' seconds left', between: 'Between rounds', over: 'Finished' }[M.phase];
    $('#lgHead').textContent = (M.kind === 'duel' ? 'Duel' : 'Co-op') + ', round ' + (M.round + 1) + ' of ' + M.seeds.length + ': ' + (M.paused ? 'paused' : M.frozen ? 'waiting for a player' : st);
    const html = ['host', 'guest'].map((w) => {
      const p = this.p[w]; if (!p) return '<div class="lg-board">Waiting for a player</div>';
      const r = (p.res || {})[k], pts = M.seeds.reduce((n, s, i) => { const q = (p.res || {})[i + '-' + s]; return n + (q ? q.pts * (M.dbl[i + '-' + s] ? 2 : 1) : 0); }, 0);
      return '<div class="lg-board"><b>' + esc(p.name) + '</b><br>' + (+pts || 0) + ' points, ' + ((p.miss || {})[k] | 0) + ' failed runs this round, ' + (Date.now() - p.seen > 6000 ? 'disconnected' : r ? (r.out ? 'out of hearts' : 'solved') : p.run ? 'running' : 'building') +
        '<div class="lg-track">' + Array.from({ length: 9 }, (_, i) => '<i class="' + (i === +p.pos ? 'on' : '') + '">' + i + '</i>').join('') + '</div><ol>' + ((p.lines || []).slice(0, 40).map((l) => '<li style="--d:' + (+l[0] || 0) + '">' + esc(l[2]) + '</li>').join('') || '<li>No blocks yet</li>') + '</ol></div>';
    }).join('');
    if (box._h !== html) { box._h = html; box.innerHTML = html; }
  }
};

const TABS = {
  // Live duels and co-op games. Rooms and commands need migration 20261222010000.
  async live() {
    LG.stop();
    const r = await A().supabase.from('live_rooms').select('code,kind,status,host_name,guest_name,updated_at').neq('status', 'over').gt('updated_at', new Date(Date.now() - 60000).toISOString()).order('updated_at', { ascending: false }).limit(50);
    if (r.error) {
      if (!/PGRST205|42P01/.test(String(r.error.code))) throw r.error;
      return '<h3>Live games</h3><p>Watching games needs one database step. Run <code>supabase/migrations/20261222010000_live_play.sql</code> in the Supabase SQL editor, then open this tab again. Players can already play live without it.</p>';
    }
    return '<h3>Live games</h3><p>Pick a game to watch it and send challenges. Players are told when you are watching.</p><button type="button" class="row-btn" data-lg="list">Refresh</button>' +
      (r.data.map((x) => '<div class="lg-room"><span><b>' + esc(x.host_name || 'Player 1') + '</b> and <b>' + esc(x.guest_name || 'waiting for a friend') + '</b><br>' + (x.kind === 'duel' ? 'Duel' : 'Co-op') + '</span><button type="button" class="row-btn" data-lg="watch" data-code="' + esc(x.code) + '">Watch</button></div>').join('') || '<p>Nobody is playing live right now.</p>');
  },
  // Snapshot counts plus a diagnostics dump. Every fetch is allowed to fail
  // independently so one broken source does not blank the whole overview.
  async overview() {
    let d = null;
    try { d = await A().runDiagnostics(); } catch (e) {}
    const profiles = await A().getAllProfiles().catch(() => []);
    const learners = await A().getAllLearners().catch(() => []);
    const bugs = await A().getBugReports().catch(() => []);
    const open = bugs.filter((b) => b.status === 'new' || b.status === 'investigating').length;
    return '<div class="kv"><div><b>' + profiles.length + '</b>accounts</div><div><b>' + learners.length + '</b>learners</div><div><b>' + bugs.length + '</b>bug reports</div><div><b>' + open + '</b>open bugs</div></div>' +
      (d ? '<h3>Diagnostics</h3><pre style="white-space:pre-wrap;font-size:13px">' + esc(JSON.stringify(d, null, 2)) + '</pre>' : '');
  },
  // Account list. Admin rights are intentionally read only here: they are only
  // granted through the Supabase SQL Editor, never from a web page.
  async users() {
    const rows = (await A().getAllProfiles()).map((p) => '<tr><td>' + esc(p.display_name || p.displayName) + '</td><td>' + esc(p.role) + (p.is_admin ? ' (admin)' : '') + '</td><td>' + (p.is_test_account || p.isTestAccount ? 'test' : '') + '</td><td>' + esc(fmt(p.created_at || p.createdAt)) + '</td></tr>');
    return '<p>Admin rights can only be granted by you in the Supabase SQL Editor, never from this page.</p>' + table(['Name', 'Role', 'Flag', 'Created'], rows);
  },
  // Learner roster with aggregated progress and lifeline state. Progress and
  // lifeline lookups are best effort: missing tables simply show placeholders.
  async learners() {
    const list = await A().getAllLearners();


    let lifeMap = {};
    try {
      const lifes = await A().adminLifelines();
      lifes.forEach((x) => { lifeMap[x.learner_id] = x; });
    } catch (e) {}
    let sumMap = {};
    try {
      const summaries = await A().getProgressSummaries(list.map(l => l.id || l.user_id));
      summaries.forEach(s => {
        const lid = s.learner_id;
        if (!sumMap[lid]) sumMap[lid] = [];
        sumMap[lid].push(s);
      });
    } catch (e) {}

    const rows = list.map((l) => {
      const pRecs = sumMap[l.id] || sumMap[l.user_id] || [];
      let totalSolved = 0, totalStars = 0;
      pRecs.forEach(r => {
        if (r.prog) {

          Object.values(r.prog).forEach(stars => {
            const n = Number(stars) || 0;
            if (n >= 1) { totalSolved++; totalStars += Math.min(3, n); }
          });
        }
      });
      const progText = pRecs.length ? (totalSolved + ' missions (' + totalStars + ' ★)') : 'No missions yet';
      const lf = lifeMap[l.id];
      const lfHtml = lf
        ? '<b>' + lf.left + '/' + lf.max + '</b> <button class="row-btn lfref" type="button" data-lid="' + esc(l.id) + '">Refill</button>'
        : '<span class="muted">-</span>';
      const av = l.avatar && typeof l.avatar === 'object' ? window.TLP_AVATAR ? TLP_AVATAR.mini(l.avatar, 22) : '' : '';
      return '<tr><td><b>' + esc(l.player_id || l.playerId || '-') + '</b></td><td>' + av + ' ' + esc(l.name) + '</td><td>' + esc(l.assigned_path || l.assignedPath) + '</td><td>' + esc(l.current_diff || l.currentDiff) + '</td><td>' + ((l.parent_user_id || l.parentUserId) ? 'linked to a parent' : 'self') + '</td><td>' + esc(progText) + '</td><td>' + lfHtml + '</td><td>' + ((l.is_test || l.isTest) ? 'test' : '') + '</td></tr>';
    });
    return '<p>Lifeline is the daily energy reserve players spend on losses. Refill resets it for the current day. The robot icon is each learner\'s avatar.</p>' + table(['Player ID', 'Learner', 'Path', 'Difficulty', 'Owner', 'Progress', 'Lifeline', 'Flag'], rows);
  },
  // Bug triage: status select plus a short admin note per report.
  async bugs() {
    const bugs = await A().getBugReports();
    const rows = bugs.map((b) => '<tr data-id="' + esc(b.id) + '"><td>' + esc(fmt(b.created_at)) + '</td><td><b>' + esc(b.title) + '</b><br><small>' + esc(b.page_feature) + '</small><br>' + esc(b.description) +
      (b.steps_to_reproduce ? '<br><small>Steps: ' + esc(b.steps_to_reproduce) + '</small>' : '') + (b.attachment_path ? '<br><button class="row-btn batt" type="button" data-path="' + esc(b.attachment_path) + '">Open attachment</button>' : '') + '</td><td><select class="bst" aria-label="Status">' +
      ['new', 'investigating', 'fixed', 'closed'].map((s) => '<option' + (b.status === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></td>' +
      '<td><input type="text" class="bnote" maxlength="500" value="' + esc(b.admin_notes || '') + '" aria-label="Admin note" placeholder="Note"></td><td><button class="row-btn bsave" type="button">Save</button></td></tr>');
    return table(['Date', 'Report', 'Status', 'Note', ''], rows);
  },
  // Full leaderboard including test rows, with a remove action for bad entries.
  async board() {
    const rows = (await A().getAdminLeaderboardEntries()).map((e) => '<tr data-id="' + esc(e.id) + '"><td>' + esc(e.display_name) + '</td><td>' + esc(e.learning_path) + ' / ' + esc(e.game_diff) + '</td><td>' + esc(e.total_score) + '</td><td>' + esc(e.total_stars) + '</td><td>' + (e.is_test ? 'test' : '') + '</td><td><button class="row-btn danger bdel" type="button">Remove</button></td></tr>');
    return '<p>Scores are calculated by the database from saved progress. Remove an entry only if it looks wrong.</p>' + table(['Name', 'Path / level', 'Score', 'Stars', 'Flag', ''], rows);
  },
  // Archived feedback submitted from the home page.
  async feedback() {
    const rows = (await A().getAllFeedback()).map((f) => '<tr><td>' + esc(fmt(f.created_at)) + '</td><td>' + esc(f.rating) + '</td><td>' + esc(f.age_group) + '</td><td>' + esc(f.tags) + '</td><td>' + esc(f.message) + '</td><td>' + esc(f.name) + '</td></tr>');
    return '<p>Copies of feedback sent from the home page since this feature was installed.</p>' + table(['Date', 'Rating', 'Age group', 'Tags', 'Message', 'Name'], rows);
  },
  // Test data preview. Nothing is deleted until the operator ticks the box and
  // types the exact phrase; the purge itself runs through a server RPC.
  async test() {
    const p = await A().previewTestData();
    const total = p.testProfiles + p.testLearners + p.testProgress + p.testLeaderboard;
    return '<h3>Preview (nothing is deleted yet)</h3><div class="kv"><div><b>' + p.testProfiles + '</b>test accounts</div><div><b>' + p.testLearners + '</b>test learners</div><div><b>' + p.testProgress + '</b>test progress records</div><div><b>' + p.testLeaderboard + '</b>test leaderboard rows</div></div>' +
      '<p>Only rows flagged as test data are affected. Genuine learners and scores are never touched.</p>' +
      (total ? '<div class="warn"><label><input type="checkbox" id="tconfirm"> I have read the preview above and want to permanently delete these test records.</label><p><label for="ttype">Type <b>DELETE TEST DATA</b> to continue:</label><br><input type="text" id="ttype" autocomplete="off"></p><button class="row-btn danger" id="tgo" type="button" disabled>Delete test data</button></div>' : '<p>No test data found.</p>');
  },






  // Story browser: opening, acts, chapters, guardians, ending, learn summaries
  // and retry lines, filtered to the selected age band version.
  async story() {
    if (!S()) return '<p>The story file did not load, so there is nothing to show.</p>';
    const path = SPATH();
    const flat = (arr) => (arr || []).reduce((a, s) => a.concat(s), []);
    const op = S().opening(path), en = S().ending(path);
    let h = '<div class="stbar"><div class="stver" role="group" aria-label="Story version">' +
      [['kid', 'Ages 6–10'], ['teen', 'Ages 11–14'], ['std', 'Ages 15+']].map((v) =>
        '<button type="button" data-ver="' + v[0] + '" aria-pressed="' + (storyVer === v[0]) + '">' + v[1] + '</button>'
      ).join('') + '</div>' +
      '<a class="row-btn" href="webgame.html">Open the game with everything unlocked</a></div>' +
      '<p class="stnote">Players meet these scenes in this order. The version buttons show the exact lines each age group sees. As an administrator, the game opens with every section and chapter available, including the optional Mastery section.</p>';

    h += '<details class="stsec" open><summary><span class="sttag">Start</span><b>' + esc(op.title) + '</b><em>Opening · before Chapter 1</em></summary><div class="stbody">' +
      storyBlock('Opening cinematic', 'Full-screen story screen ending with the Begin Mission button', 'First visit, once per learner; replayable from Settings', flat(op.scenes), 'opening') +
      '<p class="stobj"><b>Objective line</b> ' + esc(op.objective) + '</p>' +
      '</div></details>';

    STORY_ACTS.forEach((a, i) => {
      const act = S().act(i, path), end = S().actEnd(i, path);
      h += '<details class="stsec"><summary><span class="sttag">Act ' + (i + 1) + '</span><b>' + esc(a.t) + '</b><em>' +
        a.ch.length + ' chapters then the guardian · ' + esc(CH_TITLES[a.boss]) + (a.bonus ? ' · optional bonus' : '') + '</em></summary><div class="stbody">' +
        storyBlock('Act opening', 'Act title card', 'First time this section is entered', act && act.lines, 'act-' + i);
      a.ch.forEach((c, j) => {
        const brief = S().brief(c), win = S().win(c, path);
        if (!brief.length && !win.length) return;
        h += '<div class="stchap"><h3>Section ' + (i + 1) + ' · Chapter ' + (j + 1) + ' · ' + esc(CH_TITLES[c]) + '</h3>' +
          storyBlock('Briefing', 'Story card above the mission', 'Each time this chapter is opened', brief, 'brief-' + c) +
          storyBlock('Chapter complete', 'Story card after the last mission', 'When the chapter is finished', win, 'win-' + c) +
          '</div>';
      });
      h += '<div class="stchap"><h3>Section ' + (i + 1) + ' · Guardian · ' + esc(CH_TITLES[a.boss]) + '</h3>' +
        storyBlock('Guardian intro', 'Guardian screen before the fight', 'When the guardian level starts', S().bossIntro(a.boss), 'bossin-' + a.boss) +
        storyBlock('Guardian defeated', 'Victory card', 'When the guardian is defeated', S().bossOutro(a.boss), 'bossout-' + a.boss) +
        '</div>' +
        storyBlock('Act closing', 'Closing card between acts', a.bonus ? 'After the bonus guardian, leading into the ending' : 'After the guardian, before the next section', end, 'actend-' + i) +
        '</div></details>';
    });

    h += '<details class="stsec"><summary><span class="sttag">End</span><b>' + esc(en.title) + '</b><em>Ending · after the final guardian</em></summary><div class="stbody">' +
      storyBlock('Ending cinematic', 'Full-screen ending with the Back to menu button', 'After the final guardian; also plays when the bonus section is skipped', flat(en.scenes), 'ending') +
      '</div></details>';



    h += '<details class="stsec"><summary><span class="sttag">Learn</span><b>What you learned</b><em>Result screen · after each chapter and guardian</em></summary><div class="stbody">';
    for (let ci = 0; ci < 30; ci++) {
      const lines = S().learned(ci);
      if (!lines.length) continue;
      h += '<div class="stchap"><h3>' + esc(CH_TITLES[ci] || ('Chapter ' + (ci + 1))) + '</h3>' +
        '<div class="stlines">' + lines.map((t) => '<div class="sline sp-s" style="opacity:1;transform:none"><b>Summary</b><span>' + esc(t) + '</span></div>').join('') + '</div></div>';
    }
    h += '</div></details>';


    const fails = S().fails ? S().fails() : [];
    if (fails.length) {
      h += '<details class="stsec"><summary><span class="sttag">Retry</span><b>Try-again feedback</b><em>Rotates after every failed run</em></summary><div class="stbody">' +
        storyBlock('Failure messages', 'Message line under the mission', 'Each time a run does not pass', fails) +
        '</div></details>';
    }
    return h;
  },




  // Streak milestone gallery with a live preview of the reward popup.
  async streaks() {
    const M = (window.TLP_STREAK && TLP_STREAK.MILESTONES) || [];
    if (!M.length) return '<p>The streak file did not load, so there is nothing to show.</p>';
    const rows = M.map((m, i) =>
      '<button type="button" class="msrow ' + m.tier + (m.rare ? ' veryrare' : '') + '" data-ms="' + m.d + '" style="animation-delay:' + (i * 45) + 'ms">' +
      '<span class="msday">' + m.d + '<small>days</small></span>' +
      '<span class="msname"><b>' + esc(m.name) + '</b><small>' + esc(m.line) + '</small></span>' +
      '<span class="mstier">' + (m.rare ? 'Very rare' : TLP_STREAK.tierName(m.tier)) + '</span>' +
      '</button>').join('');
    return '<p class="stnote">One streak per learner. It counts one local day at a time, a missed day resets it, and each milestone is earned once. Day 365 is the rare reward.</p>' +
      '<div class="msdemo" id="msDemo"><small>Popup preview</small><p>Click a milestone to see the exact reward popup players receive.</p></div>' +
      '<div class="mstair">' + rows + '</div>';
  },






  // Connection status and row counts for every exportable dataset. The fetches
  // run in parallel and each is allowed to fail without blocking the report.
  async sync() {
    const A2 = A();
    const grab = (p) => Promise.resolve(p).catch(() => null);
    const [d, profs, learners, board, bugs, fb] = await Promise.all([
      grab(A2.runDiagnostics()),
      grab(A2.getAllProfiles()),
      grab(A2.getAllLearners()),
      grab(A2.getAdminLeaderboardEntries()),
      grab(A2.getBugReports()),
      grab(A2.getAllFeedback())
    ]);
    const n = (x) => (x ? x.length : 0);
    const cloud = A2.isCloudConfigured ? A2.isCloudConfigured() : !!d;
    const live = cloud ? (d ? 'Connected' : 'Reachable, diagnostics empty') : 'Not configured';
    const row = (label, count, csv) =>
      '<tr><td><b>' + label + '</b></td><td>' + count + '</td><td>' +
      (csv ? '<button class="row-btn" type="button" data-csv="' + csv + '">Download CSV</button>' : '') + '</td></tr>';
    return '<h3>Supabase</h3><div class="kv">' +
      '<div><b>' + esc(live) + '</b>connection</div>' +
      '<div><b>' + n(profs) + '</b>accounts</div>' +
      '<div><b>' + n(learners) + '</b>learners</div>' +
      '<div><b>' + n(board) + '</b>leaderboard rows</div>' +
      '<div><b>' + n(fb) + '</b>feedback</div></div>' +
      '<p>Supabase is the live record. Everything on every other tab is read from it when you open that tab.</p>' +
      '<table><thead><tr><th>Data</th><th>Rows</th><th>Export</th></tr></thead><tbody>' +
      row('Learners', n(learners), 'learners') +
      row('Accounts', n(profs), 'users') +
      row('Individual leaderboard', n(board), 'board') +
      row('Feedback', n(fb), 'feedback') +
      row('Bug reports', n(bugs), 'bugs') +
      '</tbody></table>' +
      '<h3>Google Sheets</h3><p>The home page sends its player tally to the Apps Script endpoint in <code>js/script.js</code>, and feedback is copied there too. Use the CSV buttons above to drop the same rows into the sheet without retyping anything. Nothing leaves this browser except when you download or use the sheet itself.</p>' +
      (d ? '<h3>Diagnostics</h3><pre class="diag">' + esc(JSON.stringify(d, null, 2)) + '</pre>' : '');
  }
};


/** * Builds a CSV from one of the datasets and starts the download. * @param {'learners'|'users'|'board'|'feedback'|'bugs'} kind Dataset to export. */
async function exportCsv(kind) {
  const A2 = A();
  try {
    let rows = [];
    if (kind === 'learners') {
      const list = await A2.getAllLearners();
      rows = [['player_id', 'name', 'path', 'difficulty', 'owner', 'is_test']].concat(list.map((l) =>
        [l.player_id || l.playerId || '', l.name || '', l.assigned_path || l.assignedPath || '', l.current_diff || l.currentDiff || '',
         (l.parent_user_id || l.parentUserId) ? 'parent' : 'self', (l.is_test || l.isTest) ? 'test' : '']));
    } else if (kind === 'users') {
      const list = await A2.getAllProfiles();
      rows = [['name', 'role', 'admin', 'test', 'created']].concat(list.map((p) =>
        [p.display_name || p.displayName || '', p.role || '', p.is_admin ? 'yes' : '', p.is_test_account || p.isTestAccount ? 'test' : '', p.created_at || p.createdAt || '']));
    } else if (kind === 'board') {
      const list = await A2.getAdminLeaderboardEntries();
      rows = [['name', 'path', 'difficulty', 'score', 'stars', 'test', 'updated']].concat(list.map((e) =>
        [e.display_name || '', e.learning_path || '', e.game_diff || '', e.total_score || 0, e.total_stars || 0, e.is_test ? 'test' : '', e.updated_at || '']));
    } else if (kind === 'feedback') {
      const list = await A2.getAllFeedback();
      rows = [['date', 'rating', 'age_group', 'tags', 'message', 'name']].concat(list.map((f) =>
        [f.created_at || '', f.rating || '', f.age_group || '', f.tags || '', f.message || '', f.name || '']));
    } else if (kind === 'bugs') {
      const list = await A2.getBugReports();
      rows = [['date', 'title', 'page', 'description', 'steps', 'status', 'admin_notes']].concat(list.map((b) =>
        [b.created_at || '', b.title || '', b.page_feature || '', b.description || '', b.steps_to_reproduce || '', b.status || '', b.admin_notes || '']));
    }
    if (rows.length) downloadCsv(kind, rows);
  } catch (e) {
    say('Could not export: ' + (e && e.message ? e.message : 'unknown error'), true);
  }
}







/** * Switches the visible admin tab, remembers it, and renders its HTML. * @param {string} name Key in TABS. */
async function show(name) {
  current = name;
  try { localStorage.setItem('tlp-admin-tab', name); } catch (e) {}
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
  const panel = $('#panel');
  panel.textContent = 'Loading...'; say('');
  // A slow tab must not replace the one opened after it.
  const turn = show.turn = (show.turn || 0) + 1;
  try { const html = await TABS[name](); if (turn === show.turn) panel.innerHTML = html; }
  catch (e) { if (turn !== show.turn) return; panel.textContent = ''; say('Could not load: ' + (e && e.message ? e.message : 'unknown error'), true); }
}

// One delegated click handler for tabs, story versions, streak previews, CSV
// buttons and every row action. Keeps listeners off freshly rendered markup.
document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.matches('.tabs button')) { LG.stop(); return show(t.dataset.tab); }
  if (t.dataset.lg === 'list') return show('live');
  if (t.dataset.lg === 'watch') return LG.watch(t.dataset.code);
  if (t.dataset.lg === 'cmd') return LG.send(t.dataset.cmd);
  if (t.closest('.stver button')) {
    const v = t.closest('.stver button').dataset.ver;
    if (v && v !== storyVer) { storyVer = v; try { localStorage.setItem('tlp-admin-ver', storyVer); } catch (e) {} show('story'); }
    return;
  }
  if (t.closest('.msrow')) {
    const b = t.closest('.msrow');
    const m = (window.TLP_STREAK && TLP_STREAK.MILESTONES || []).find((x) => String(x.d) === b.dataset.ms);
    const demo = $('#msDemo');
    if (m && demo) demo.innerHTML = TLP_STREAK.popHtml(m);
    return;
  }
  if (t.dataset.csv) { exportCsv(t.dataset.csv); return; }
  if (t.classList.contains('bsave')) {
    const tr = t.closest('tr');
    try { await A().updateBugReportStatus(tr.dataset.id, tr.querySelector('.bst').value, tr.querySelector('.bnote').value); say('Saved.'); }
    catch (err) { say('Could not save: ' + err.message, true); }
  }
  if (t.classList.contains('batt')) {
    try { const url = await A().getAttachmentUrl(t.dataset.path); window.open(url, '_blank', 'noopener'); } catch (err) { say('Could not open the attachment: ' + err.message, true); }
  }
  if (t.classList.contains('lfref')) {
    try {
      const r = await A().adminRefreshLifeline(t.dataset.lid);
      say('Lifeline refilled: ' + (r ? r.left + '/' + r.max : 'done') + '.');
      show('learners');
    } catch (err) { say('Could not refill lifeline: ' + err.message, true); }
    return;
  }
  if (t.classList.contains('bdel')) {
    if (!confirm('Remove this leaderboard entry?')) return;
    try { await A().deleteLeaderboardEntry(t.closest('tr').dataset.id); say('Entry removed.'); show('board'); }
    catch (err) { say('Could not remove: ' + err.message, true); }
  }
  if (t.id === 'tgo') {
    try { const r = await A().purgeTestData(); say('Done. ' + JSON.stringify(r)); show('test'); }
    catch (err) { say('Could not delete: ' + err.message, true); }
  }
});
// Enables the purge button only when the confirmation box is ticked and the
// exact phrase has been typed, matching the server side safety check.
document.addEventListener('input', () => {
  const c = $('#tconfirm'), ty = $('#ttype'), go = $('#tgo');
  if (c && ty && go) go.disabled = !(c.checked && ty.value.trim() === 'DELETE TEST DATA');
});






/** * Admin page bootstrap. Verifies a real administrator session before revealing * the dashboard; the is_current_user_admin() check is enforced again by the * database on every query, so this is only the UI gate. */
async function adminBoot() {
  const gate = $('#gate');
  try {
    await A().init();
    const u = A().getCurrentUser();
    if (!u) { gate.hidden = false; gate.innerHTML = 'Please <a href="auth.html">sign in</a> with an administrator account.'; return; }
    if (!A().isCurrentUserAdmin()) { gate.hidden = false; gate.innerHTML = 'This page is for the site administrator only. <a href="auth.html">Sign in</a> with an administrator account to continue.'; return; }
    $('#app').hidden = false; gate.hidden = true;
    const _at = (function(){try{return localStorage.getItem('tlp-admin-tab')}catch(e){return null}})();
    const _av = (function(){try{return localStorage.getItem('tlp-admin-ver')}catch(e){return null}})();
    if (_av) storyVer = _av;
    show(_at || 'overview');
  } catch (e) {
    gate.hidden = false; gate.textContent = 'Could not check your access: ' + (e && e.message ? e.message : 'unknown error');
  }
}
// Exposed for tooling/debugging; the IIFE below runs it on load.
window.adminBoot = adminBoot;
adminBoot();
