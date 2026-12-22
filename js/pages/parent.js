/*
 * Module: Parent and Educator Dashboard Controller
 * Allows parents and teachers to create managed learner accounts, mint QR
 * sign in codes, reset passwords, review daily progress digests, print or
 * email reports, and inspect rankings scoped to their own learners.
 */

const $ = (s) => document.querySelector(s);
const A = () => window.TLP_AUTH;
// Escape HTML special characters before inserting dynamic text into markup.
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PN = { g16: 'Grades 1 to 6', g710: 'Grades 7 to 10', g1112: 'Grades 11 to 12', adult: 'College and adult' };
const DN = { beg: 'Beginner', int: 'Intermediate', pro: 'Professional' };
const DHELP = { beg: 'Beginner: the learner completes Beginner first. Finishing it unlocks Intermediate, then Professional.',
  int: 'Intermediate: finishing it unlocks Professional. Beginner unlocks only after the whole game is finished on Professional.',
  pro: 'Professional: hints are restricted. After finishing, Beginner and Intermediate become available.' };


// Guardian mission keys (chapter boss). There are five guardians, so the parent
// dashboard can show an "x of 5" progress bar without loading the story map.
const BOSS_KEYS = ['3-0', '9-0', '14-0', '19-0', '24-0'];
let learners = [], selected = null, chatControl = null, chatOpener = null;

// Modal helpers and close wiring shared by every dialog on this page. Escape
// closes the panels and returns focus to the button that opened chat access.
const open = (id) => { $(id).hidden = false; }, close = (id) => { $(id).hidden = true; };
['add', 'pw', 'del', 'qr', 'chat'].forEach((k) => { $('#' + k + 'X').onclick = () => { close('#' + k + 'M'); qrShut(); if (k === 'chat' && chatOpener) chatOpener.focus(); }; });
$('#aCancel').onclick = () => close('#addM'); $('#pwCancel').onclick = () => close('#pwM'); $('#delCancel').onclick = () => close('#delM'); $('#cClose').onclick = () => { close('#addM'); load(); };
$('#chatClose').onclick = () => { close('#chatM'); if (chatOpener) chatOpener.focus(); };
$('#qrClose').onclick = () => { close('#qrM'); qrShut(); };
// Register global listener to keep UI state synchronized.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const chatWasOpen = !$('#chatM').hidden; ['#addM', '#pwM', '#delM', '#qrM', '#chatM'].forEach(close); qrShut(); if (chatWasOpen && chatOpener) chatOpener.focus(); } });







/** * Reduces raw progress_records for one learner to dashboard numbers. * Stars are capped at three per mission, guardians are counted from BOSS_KEYS, * and "below" counts missions that have not yet reached three stars. * @param {object} l Learner row. * @param {Array<object>} recs Progress records for all learners. * @returns {{stars:number,missions:number,bosses:number,score:number,below:number,lastActive:string|null}} */
function summarize(l, recs) {
  const mine = recs.filter((r) => r.learner_id === l.id);
  const cur = mine.find((r) => r.learning_path === (l.assigned_path) && r.game_diff === l.current_diff) || mine[0];
  const prog = (cur && cur.prog) || {};
  const vals = Object.entries(prog).filter(([k, v]) => /^\d+-\d+$/.test(k) && Number(v) >= 1);
  const stars = vals.reduce((a, [, v]) => a + Math.min(3, Number(v)), 0);
  const bosses = BOSS_KEYS.filter((k) => Number(prog[k]) >= 1).length;
  const below = vals.filter(([, v]) => Number(v) < 3).length;
  return { stars, missions: vals.length, bosses, score: stars * 100, below, lastActive: (cur && cur.updated_at) || null };
}








// Daily grade copy shown next to each learner. Grades are derived from the
// digest delta in dailyDigest(), never stored, so they reset with the day.
const GRADE_WHY = {
  A: 'A strong session today: 300 or more points, or a guardian defeated.',
  B: 'Progress today: new stars or missions.',
  C: 'Active in the last three days, but nothing new today.',
  D: 'No activity for three days or more.'
};
// Local calendar day key (YYYY/MM/DD) used by the per learner daily digest.
function dayId() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
// Handle snapshot logic.
function snapshot(s) { return { score: s.score, stars: s.stars, missions: s.missions, bosses: s.bosses }; }
// Handle difference logic.
function difference(a, b) {
  const cut = (x, y) => Math.max(0, (Number(x) || 0) - (Number(y) || 0));
  return { score: cut(a.score, b.score), stars: cut(a.stars, b.stars), missions: cut(a.missions, b.missions), bosses: cut(a.bosses, b.bosses) };
}
/** * Compares today's snapshot with the first snapshot of the day to estimate * progress since midnight. The baseline lives in localStorage per learner, so * this works offline and needs no extra database writes. * @param {object} l Learner row (used for the storage key). * @param {object} s Summary from summarize(). * @returns {{delta:object, grade:'A'|'B'|'C'|'D', days:number}} */
function dailyDigest(l, s) {
  const key = 'tlp-digest:' + l.id;
  let box = null;
  try { box = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
  const snap = snapshot(s), today = dayId();
  let delta;
  if (!box || !box.snap) { box = { day: today, start: snap, snap: snap }; delta = difference(snap, snap); }
  else if (box.day !== today) { delta = difference(snap, box.snap); box = { day: today, start: snap, snap: snap }; }
  else { delta = difference(snap, box.start); box.snap = snap; }
  try { localStorage.setItem(key, JSON.stringify(box)); } catch (e) {}
  const days = s.lastActive ? Math.floor((Date.now() - new Date(s.lastActive).getTime()) / 86400000) : 99;
  let grade = 'D';
  if (delta.score >= 300 || delta.bosses > 0) grade = 'A';
  else if (delta.score > 0 || delta.stars > 0 || delta.missions > 0) grade = 'B';
  else if (days <= 2) grade = 'C';
  return { delta, grade, days };
}
// Human readable "last active" label. Invalid or future dates return ''.
function timeAgo(d) {
  const n = Date.now() - new Date(d).getTime();
  if (!isFinite(n)) return '';
  const m = Math.round(n / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return m + ' minutes ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' hour' + (h === 1 ? '' : 's') + ' ago';
  const dd = Math.round(h / 24);
  return dd + ' day' + (dd === 1 ? '' : 's') + ' ago';
}
// Picks one concrete next step for the learner, from the first chapter to
// Hardcore mode, based on stars, guardians and remaining low star missions.
function adviceFor(l, s) {
  const kid = l.assigned_path === 'g16';
  if (!s.missions) return kid ? 'Start with the first chapter together and read the lesson out loud before building the script.' : 'No missions finished yet. Start with Chapter 1 and read the lesson before building the script.';
  if (s.below > 0) return 'Replay ' + s.below + ' mission' + (s.below === 1 ? '' : 's') + ' that scored below three stars. Fewer blocks and a first-try clear raise the score fastest.';
  if (s.bosses < 5) return 'Every finished mission is at three stars. The next guardian is the right step up.';
  if (l.assigned_path === 'g1112' || l.assigned_path === 'adult') return 'All three stars everywhere. Try the next difficulty, then switch on Hardcore mode for the 1.5x score bonus.';
  return 'Every mission is at three stars. The Bonus sections and practice missions are the next challenge.';
}
/** * Builds the plain text daily report used by the email and copy report buttons. * @param {object} l Learner row. * @param {object} s Summary from summarize(). * @returns {string} Multi line report. */
function reportText(l, s) {
  const g = dailyDigest(l, s);
  return [
    'The Lost Protocol - daily report', '',
    'Learner: ' + l.name + ' (' + l.player_id + ')',
    'Age group: ' + (PN[l.assigned_path] || '') + ' - ' + (DN[l.current_diff] || ''),
    'Date: ' + new Date().toLocaleDateString(),
    'Total score: ' + s.score + ' (today +' + g.delta.score + ')',
    'Stars: ' + s.stars + ', missions: ' + s.missions + ', guardians: ' + s.bosses + ' of 5',
    'Grade today: ' + g.grade + ' - ' + GRADE_WHY[g.grade],
    'What to work on: ' + adviceFor(l, s),
    'Last activity: ' + (s.lastActive ? new Date(s.lastActive).toLocaleString() : 'none yet')
  ].join('\n');
}






// Suggests a readable temporary password (word + digits + short word) for a
// new learner; the parent can replace it before saving.
function genPw() {
  const w = ['Robot', 'Signal', 'Comet', 'Circuit', 'Planet', 'Rocket', 'Pixel', 'Orbit'];
  return w[Math.floor(Math.random() * w.length)] + (100 + Math.floor(Math.random() * 900)) + w[Math.floor(Math.random() * w.length)].slice(0, 3).toLowerCase();
}





let sums = [];
/** * Renders the learner list from the cached `sums` array, applying the search * box filter locally. Every learner provided string is escaped before insertion. */
function paint() {
  const q = ($('#pSearch').value || '').trim().toLowerCase();
  const shown = sums.filter(({ l }) => !q || String(l.name).toLowerCase().includes(q) || String(l.player_id).toLowerCase().includes(q));
  $('#cnt').textContent = shown.length;
  $('#cntLbl').textContent = shown.length === 1 ? 'learner' : 'learners';
  const note = $('#pFindNote');
  if (note) { note.hidden = !q; note.textContent = q ? shown.length + ' match' + (shown.length === 1 ? '' : 'es') + ' for "' + q + '"' : ''; }
  if (!shown.length) {
    $('#list').innerHTML = '<p class="meta">' + (q ? 'No learner matches that search.' : 'No learners yet. Use "Add a learner" to create the first Player ID.') + '</p>';
    return;
  }
  $('#list').innerHTML = shown.map(({ l, s }) => {
    const g = dailyDigest(l, s);
    return '<div class="lc2" data-id="' + esc(l.id) + '">' +
      '<div class="lhead"><div><h3>' + esc(l.name) + '</h3>' +
      '<div class="pid">' + esc(l.player_id) + ' <button class="btn ghost sm" data-act="copy" type="button">Copy</button></div></div>' +
      '<span class="grade g' + g.grade + '" title="' + esc(GRADE_WHY[g.grade]) + '">' + g.grade + '</span></div>' +
      '<div class="meta">' + esc(PN[l.assigned_path] || '') + ' · ' + esc(DN[l.current_diff] || '') + ' · ' + (s.lastActive ? 'last active ' + esc(timeAgo(s.lastActive)) : 'not started') + '</div>' +
      '<div class="chips"><span class="chip">' + s.stars + ' stars</span><span class="chip">' + s.missions + ' missions</span><span class="chip">' + s.bosses + ' of 5 guardians</span><span class="chip">' + s.score + ' points</span><span class="chip today">+' + g.delta.score + ' today</span></div>' +
      '<div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="5" aria-valuenow="' + s.bosses + '" aria-label="Guardians defeated"><i style="width:' + Math.round(s.bosses / 5 * 100) + '%"></i></div>' +
      '<div class="digest"><b>Daily report · grade ' + g.grade + '</b><span>' + esc(GRADE_WHY[g.grade]) + '</span><span>' + esc(adviceFor(l, s)) + '</span></div>' +
      '<div class="row2">' + (window.TLP_CONFIG && TLP_CONFIG.CHAT_ENABLED && l.created_by_educator ? '<button class="btn ghost sm" data-act="chat" type="button">Chat access</button>' : '') + '<button class="btn ghost sm" data-act="pw" type="button">Reset password</button><button class="btn ghost sm" data-act="qr" type="button">Sign-in QR</button><button class="btn ghost sm" data-act="del" type="button">Delete</button><button class="btn ghost sm" data-act="mail" type="button">Email report</button><button class="btn ghost sm" data-act="copyrep" type="button">Copy report</button></div></div>';
  }).join('');
}

// Loads state from localStorage and merges any synced cloud data.
/** * Loads learners owned by the signed in parent, fetches their progress * summaries in one call, then paints the cards and the family ranking table. * Cloud data is the source of truth; a failed summary call degrades to zeros. */
async function load() {
  try { const v = localStorage.getItem('tlp-parent-search'); if (v) { const inp = $('#pSearch'); if (inp) inp.value = v; } } catch (e) {}
  $('#list').innerHTML = '<p class="meta">Loading...</p>';
  const all = await A().getLearners();
  learners = all.filter((l) => l.parent_user_id === A().getCurrentUser().id);
  const recs = learners.length ? await A().getProgressSummaries(learners.map((l) => l.id)).catch(() => []) : [];
  sums = learners.map((l) => ({ l, s: summarize(l, recs) }));
  $('#rankSec').hidden = !learners.length;
  paint();
  if (!learners.length) return;
  const ranked = sums.slice().sort((a, b) => b.s.score - a.s.score || b.s.stars - a.s.stars);
  $('#rank').innerHTML = '<thead><tr><th>Rank</th><th>Learner</th><th>Player ID</th><th>Age group</th><th>Points</th><th>Stars</th><th>Today</th></tr></thead><tbody>' +
    ranked.map((x, i) => {
      const g = dailyDigest(x.l, x.s);
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(x.l.name) + '</td><td>' + esc(x.l.player_id) + '</td><td>' + esc(PN[x.l.assigned_path]) + '</td><td>' + x.s.score + '</td><td>' + x.s.stars + '</td><td>+' + g.delta.score + '</td></tr>';
    }).join('') + '</tbody>';
}

// Delegated handler for the per learner buttons (copy, reset password, chat
// access, QR, delete, email/copy report). Finds the learner from the card.
$('#list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const l = learners.find((x) => x.id === b.closest('.lc2').dataset.id); if (!l) return;
  selected = l;
  if (b.dataset.act === 'copy') { try { navigator.clipboard.writeText(l.player_id); b.textContent = 'Copied'; setTimeout(() => b.textContent = 'Copy', 1400); } catch (x) {} }
  if (b.dataset.act === 'pw') { $('#pwWho').textContent = l.name + ' (' + l.player_id + ')'; $('#pwNew').value = ''; $('#pwMsg').textContent = ''; open('#pwM'); }
  if (b.dataset.act === 'chat') { chatOpener = b; openChatControl(l); }
  if (b.dataset.act === 'qr') {
    $('#qrWho').textContent = 'Code for ' + l.name + ' (' + l.player_id + ').';
    $('#qrImg').innerHTML = ''; $('#qrUrl').value = ''; $('#qrStatus').textContent = ''; $('#qrStatus').className = 'qrstat'; qrNote('');
    open('#qrM');
    qrMake(l);
  }
  if (b.dataset.act === 'del') { $('#delLbl').textContent = 'Type the Player ID ' + l.player_id + ' to confirm'; $('#delTxt').value = ''; $('#delGo').disabled = true; $('#delMsg').textContent = ''; open('#delM'); }
  const sum = (sums.find((x) => x.l.id === l.id) || {}).s;
  if (b.dataset.act === 'mail' && sum) {
    const u = A().getCurrentUser() || {};
    location.href = 'mailto:' + encodeURIComponent(u.email || '') + '?subject=' + encodeURIComponent('Daily report for ' + l.name + ' (' + l.player_id + ')') + '&body=' + encodeURIComponent(reportText(l, sum));
  }
  if (b.dataset.act === 'copyrep' && sum) {
    try { navigator.clipboard.writeText(reportText(l, sum)); b.textContent = 'Copied'; setTimeout(() => b.textContent = 'Copy report', 1400); } catch (x) {}
  }
});







/** * Thin wrapper around the chat access RPCs. The database and RPCs decide what * the caller may read or change; this only normalises the error shape. * @param {string} name RPC name. * @param {object} args RPC arguments. * @returns {Promise<any>} RPC payload. */
async function chatRpc(name, args) {
  const { data, error } = await A().supabase.rpc(name, args);
  if (error) throw new Error(error.message || 'Could not update chat access.');
  return data;
}

// Reflects the current chat enabled flag on the modal toggle.
function paintChatControl() {
  const enabled = Boolean(chatControl && chatControl.enabled);
  $('#chatToggle').textContent = enabled ? 'Turn chat off' : 'Turn chat on';
  $('#chatToggle').setAttribute('aria-pressed', String(enabled));
  $('#chatToggle').classList.toggle('danger', enabled);
}

/** * Loads a learner's chat setting before showing the modal. The server returns * can_edit=false for learners the caller did not create, which is enforced in * the database rather than relying on this page. * @param {object} learner Learner row. */
async function openChatControl(learner) {
  chatControl = null;
  $('#chatWho').textContent = learner.name + ' (' + learner.player_id + ')';
  $('#chatControlMsg').textContent = 'Loading chat setting…';
  $('#chatToggle').disabled = true;
  $('#chatToggle').textContent = 'Loading…';
  $('#chatToggle').setAttribute('aria-pressed', 'false');
  open('#chatM');
  $('#chatClose').focus();
  try {
    chatControl = await chatRpc('chat_get_parent_control', { p_learner_id: learner.id });
    if (!chatControl.can_edit) throw new Error('You can only change chat access for learners you created.');
    $('#chatControlMsg').textContent = chatControl.enabled ? 'Chat is on for this learner.' : 'Chat is off for this learner.';
    paintChatControl();
  } catch (error) {
    chatControl = null;
    $('#chatControlMsg').textContent = error.message;
    $('#chatToggle').textContent = 'Unavailable';
  } finally { $('#chatToggle').disabled = !chatControl; }
}

$('#chatToggle').onclick = async () => {
  if (!chatControl) return;
  const enabled = !chatControl.enabled;
  $('#chatToggle').disabled = true;
  $('#chatControlMsg').textContent = enabled ? 'Turning chat on…' : 'Turning chat off…';
  try {
    chatControl = await chatRpc('chat_set_parent_control', { p_learner_id: chatControl.learner_id, p_enabled: enabled });
    $('#chatControlMsg').textContent = enabled ? 'Chat is on. The learner can now use friend-only messages and groups.' : 'Chat is off. Sending is paused for this learner.';
    paintChatControl();
  } catch (error) { $('#chatControlMsg').textContent = error.message; }
  finally { $('#chatToggle').disabled = false; }
};

/*
 * QR sign in state. The parent only sees the short lived token and a countdown; * polling asks the edge function whether the learner's device has redeemed it. * qrSeq invalidates in flight responses when the modal is reopened or closed. */
let qrLearner = null, qrToken = '', qrExpires = 0, qrCount = null, qrPoll = null, qrSeq = 0;

// Stops the countdown and status timers, if any are running.
function qrStop() {
  clearInterval(qrCount);
  clearInterval(qrPoll);
  qrCount = qrPoll = null;
}



// Handle qr shut logic.
function qrShut() {
  qrStop();
  qrSeq += 1;
}

// Updates the expiry countdown once per second and stops polling at zero.
function qrTick() {
  const left = qrExpires - Date.now();
  if (left <= 0) {
    qrStop();
    $('#qrStatus').textContent = '';
    qrNote('This code has expired. Make a new one.');
    return;
  }
  const s = Math.ceil(left / 1000);
  $('#qrStatus').textContent = 'Waiting for the learner · expires in ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}


// Writes the small status line under the QR image.
function qrNote(text, ok) {
  const m = $('#qrMsg');
  m.textContent = text;
  m.className = 'msg2' + (ok ? ' ok' : '');
}

/** * Polls the edge function for redemption state. Used or expired codes stop the * timers; transient errors are ignored so a brief network blip does not end the * flow while the code is still valid. */
async function qrCheck() {
  if (!qrToken) return;
  try {
    const s = await A().getLearnerSignInStatus(qrToken);
    if (s.used) {
      qrStop();
      qrToken = '';
      $('#qrImg').innerHTML = '';
      $('#qrUrl').value = '';
      $('#qrStatus').textContent = '';
      qrNote('The learner is signed in on that device.', true);
    } else if (s.expired) {
      qrStop();
      $('#qrStatus').textContent = '';
      qrNote('This code has expired. Make a new one.');
    }
  } catch (e) {                                                     }
}

/** * Creates a one time sign in code for a learner and renders it as a QR plus a * copyable link. If the QR library is missing the link is still usable. * @param {object} [l] Learner to target; defaults to the current selection. */
async function qrMake(l) {
  if (l) qrLearner = l;
  if (!qrLearner) return;
  qrStop();
  qrToken = '';
  qrExpires = 0;
  $('#qrImg').innerHTML = '';
  $('#qrUrl').value = '';
  $('#qrStatus').textContent = 'Making a code...';
  $('#qrStatus').className = 'qrstat';
  qrNote('');
  $('#qrNew').disabled = true;
  const seq = ++qrSeq;
  try {
    const r = await A().createLearnerSignInQr(qrLearner.id);
    if (seq !== qrSeq) return;
    qrToken = r.token;
    qrExpires = new Date(r.expiresAt).getTime();
    const url = new URL('auth.html', location.href);
    url.hash = 'qr=' + qrToken;
    $('#qrUrl').value = url.href;
    try {
      const q = qrcode(0, 'M');
      q.addData(url.href);
      q.make();
      $('#qrImg').innerHTML = q.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
    } catch (e) { $('#qrMsg').textContent = 'The QR image could not be drawn. Use the link below instead.'; }
    qrTick();
    qrCount = setInterval(qrTick, 1000);
    qrPoll = setInterval(qrCheck, 5000);
  } catch (err) {
    const m = String((err && err.message) || '');
    $('#qrStatus').textContent = '';
    $('#qrMsg').textContent = /rate_limited/.test(m) ? 'Too many codes in the last hour. Wait a few minutes, then try again.'
      : /not_educator/.test(m) ? 'Only Parent and Educator accounts can make sign-in codes.'
        : /not_found/.test(m) ? 'This learner cannot use a sign-in code.'
          : /network|fetch|failed to send|requested function|not found/i.test(m) ? 'The sign-in service is not available yet. Check the connection, or sign the learner in with their Player ID.'
            : 'Could not make a code: ' + m;
  } finally { $('#qrNew').disabled = false; }
}

$('#qrNew').onclick = () => qrMake();
$('#qrCopy').onclick = () => {
  if (!$('#qrUrl').value) return;
  try {
    navigator.clipboard.writeText($('#qrUrl').value);
    $('#qrCopy').textContent = 'Copied';
    setTimeout(() => { $('#qrCopy').textContent = 'Copy link'; }, 1400);
  } catch (e) {}
};
$('#qrUrl').onfocus = () => $('#qrUrl').select();

/** * Derives the starting path from the birth month/year typed by a parent. * Managed profiles use the relaxed under 13 rule because a guardian is present. * @returns {{age:number,path:string}|null} null when inputs are incomplete or invalid. */
function managedBirthPath() {
  const monthValue = $('#aBirthMonth').value, yearValue = $('#aBirthYear').value;
  const output = $('#aPath');
  if (!monthValue && !yearValue) {
    output.textContent = 'Enter a birth month and year to see the starting path.';
    return null;
  }
  try {
    const birth = A().validateBirth(Number(monthValue), Number(yearValue), { managed: true });
    output.textContent = 'Age ' + birth.age + ' · ' + PN[birth.path];
    return birth;
  } catch (e) {
    output.textContent = e.message;
    return null;
  }
}
$('#aBirthMonth').addEventListener('input', managedBirthPath);
$('#aBirthYear').addEventListener('input', managedBirthPath);

// "Add a learner" opens the form in create mode and resets its previous state.
$('#addBtn').onclick = () => { $('#addF').hidden = false; $('#aDone').hidden = true; $('#addF').reset(); managedBirthPath(); $('#aMsg').textContent = ''; $('#aDiffHelp').textContent = DHELP.int; open('#addM'); };
$('#aDiff').onchange = () => { $('#aDiffHelp').textContent = DHELP[$('#aDiff').value]; };
$('#aGen').onclick = () => { $('#aPw').value = genPw(); };
/*
 * Creates a managed learner through the learner admin edge function, which * issues the Player ID and login account. Error codes from that function are * mapped to guidance a parent can act on instead of raw provider text. */
$('#addF').addEventListener('submit', async (e) => {
  e.preventDefault(); const btn = $('#aGo'); btn.disabled = true; $('#aMsg').textContent = 'Creating...';
  try {
    const birth = managedBirthPath();
    if (!birth) { $('#aMsg').textContent = $('#aPath').textContent; return; }
    const pw = $('#aPw').value; if (pw.length < 10) return ($('#aMsg').textContent = 'Use at least 10 characters for the password.');
    const r = await A().createLearnerViaFunction({ name: $('#aName').value, gradeRange: birth.path, startDiff: $('#aDiff').value, password: pw });
    $('#cPid').textContent = r.playerId; $('#cPw').textContent = pw; $('#addF').hidden = true; $('#aDone').hidden = false;
  } catch (err) {
    const m = String(err.message || '');
    $('#aMsg').textContent = /weak_password/.test(m) ? 'The password must be 10 to 72 characters.' : /limit_reached/.test(m) ? 'You have reached the maximum number of learners.' :
      /not_educator/.test(m) ? 'Only Parent and Educator accounts can add learners.' : /FunctionsHttpError|Failed to send|Requested function/i.test(m) ? 'The learner service is not available yet. The site owner must deploy it.' : 'Could not create the learner: ' + m;
  } finally { btn.disabled = false; }
});
$('#cCopy').onclick = () => { try { navigator.clipboard.writeText('Player ID: ' + $('#cPid').textContent + '\nPassword: ' + $('#cPw').textContent); $('#cCopy').textContent = 'Copied'; } catch (e) {} };

// Resets a learner's password. The new password is shown once in the modal so
// the parent can hand it over; it is not stored anywhere on this page.
$('#pwGo').onclick = async () => {
  const pw = $('#pwNew').value; if (pw.length < 10) return ($('#pwMsg').textContent = 'The password must be at least 10 characters.');
  $('#pwGo').disabled = true; $('#pwMsg').textContent = 'Saving...';
  try { await A().resetLearnerPassword(selected.id, pw); $('#pwMsg').textContent = 'Saved. The new password is: ' + pw; }
  catch (err) { $('#pwMsg').textContent = 'Could not save: ' + err.message; } finally { $('#pwGo').disabled = false; }
};
// Deletion requires typing the learner's Player ID; the confirm button stays
// disabled until the text matches (case insensitive) the selected learner.
$('#delTxt').addEventListener('input', () => { $('#delGo').disabled = $('#delTxt').value.trim().toUpperCase() !== (selected && selected.player_id); });
$('#delGo').onclick = async () => {
  $('#delGo').disabled = true; $('#delMsg').textContent = 'Deleting...';
  try { await A().deleteLearnerAccount(selected.id, $('#delTxt').value); close('#delM'); load(); }
  catch (err) { $('#delMsg').textContent = 'Could not delete: ' + err.message; $('#delGo').disabled = false; }
};

$('#pSearch').addEventListener('input', () => { try { localStorage.setItem('tlp-parent-search', $('#pSearch').value || ''); } catch (e) {} paint(); });
$('#pPrint').onclick = () => window.print();

/** * Page bootstrap. Requires a signed in Parent/Educator account (administrators * are pointed at the admin dashboard), warns when cloud sync is unavailable, * then loads the learner list. */
(async function boot() {
  const g = $('#gate');
  try {
    await A().init();
    const u = A().getCurrentUser();
    if (!u) { $('#landing').hidden = false; return; }
    if (u.role !== 'parent') {
      g.hidden = false;
      g.innerHTML = '<b>This area is for Parent and Educator accounts.</b><p>Your account opens the game instead.</p><a class="btn sm" href="' + (u.isAdmin ? 'admin.html' : 'webgame.html') + '">Continue</a>';
      return;
    }
    if (!A().isCloudConfigured()) {
      g.hidden = false;
      g.style.borderColor = 'var(--a)';
      g.innerHTML = '<b>Local Demo Mode:</b> Cloud connection is not configured or offline. Learners created here are saved locally on this browser session.';
    }
    $('#app').hidden = false; await load();
  } catch (e) { g.hidden = false; g.textContent = 'Something went wrong: ' + (e && e.message || e); }
})();
// Surface unexpected async failures instead of leaving a blank dashboard.
window.addEventListener('unhandledrejection', (e) => { const g = $('#gate'); g.hidden = false; g.textContent = 'Something went wrong: ' + ((e.reason && e.reason.message) || e.reason); });
