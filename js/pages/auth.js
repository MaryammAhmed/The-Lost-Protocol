/*
 * Module: Sign In and Registration Page Controller
 * Handles learner Player ID sign in, email registration with birth month
 * and year validation, privacy consent gating, confirmation resend cooldowns,
 * password recovery flows, and QR magic link redemption.
 */

const $ = (s) => document.querySelector(s);
const A = () => window.TLP_AUTH;
// Escape HTML special characters before inserting dynamic text into markup.
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));










/*
 * Deep link handling. Supabase returns recovery and confirmation results in the * URL hash (implicit flow) or query string (PKCE), and the parent dashboard * sends QR codes as #qr=... . Everything is parsed once here, before any DOM * listener is wired, so boot() can choose a view without a flash of the form. */
const initialHash = window.location.hash.replace(/^#/, '');
const hashParams = new URLSearchParams(initialHash);
const queryParams = new URLSearchParams(window.location.search);

const isRecoveryLink = hashParams.get('type') === 'recovery' || queryParams.get('type') === 'recovery';



// QR sign in codes are 43 character base64url strings from the learner qr
// function. Reject anything else now so malformed links fail before a request.
const qrRaw = String(hashParams.get('qr') || '');
const qrCode = /^[A-Za-z0-9_-]{40,64}$/.test(qrRaw) ? qrRaw : '';



// Auth links report failures as error / error_description. Decode the URL
// encoding (+ stands for a space) so the text can be shown safely, never as HTML.
const linkError = hashParams.get('error_description')
  ? decodeURIComponent(String(hashParams.get('error_description')).replace(/\+/g, ' '))
  : queryParams.get('error_description')
    ? decodeURIComponent(String(queryParams.get('error_description')).replace(/\+/g, ' '))
    : hashParams.get('error') || queryParams.get('error') || '';







/*
 * Sign up choices. The descriptions are plain language on purpose: learners and * parents read them before an account exists, so they explain pace and hint * policy rather than naming internal difficulty ids. */
const PATHS = [
  { id: 'g16', n: 'Grades 1 to 6', d: 'For primary-school learners. Each idea is introduced in the simplest possible way, with short explanations, generous hints and plenty of encouragement.' },
  { id: 'g710', n: 'Grades 7 to 10', d: 'For lower-secondary learners. Ideas are explained clearly, and the challenge increases steadily as the learner progresses.' },
  { id: 'g1112', n: 'Grades 11 to 12', d: 'For upper-secondary learners. Explanations are concise, hints are limited, and tasks call for more independent reasoning.' },
  { id: 'adult', n: 'College and adult', d: 'For university students and adults. Material is presented directly, with minimal guidance and more demanding problems.' }
];
const DIFFS = [
  { id: 'beg', n: 'Beginner', d: 'For learners with no programming experience. Complete Beginner first. Finishing it unlocks Intermediate, and finishing Intermediate unlocks Professional.' },
  { id: 'int', n: 'Intermediate', d: 'For learners with some experience. Finishing Intermediate unlocks Professional. Beginner stays locked until the whole game has been finished on Professional.' },
  { id: 'pro', n: 'Professional', d: 'For experienced learners. Hints are restricted and block limits apply. After finishing Professional, Beginner and Intermediate become available to revisit.' }
];
// Restore the last sign up selection so returning users do not reselect it.
// A corrupt or unavailable store must never block the page.
let role = 'learner', pathId = 'g710', diffId = 'int';
try { const _a = JSON.parse(localStorage.getItem('tlp-auth-sel') || 'null'); if (_a) { if (_a.role) role = _a.role; if (_a.pathId) pathId = _a.pathId; if (_a.diffId) diffId = _a.diffId; } } catch (e) {}







/** * Shows or clears the single alert banner at the top of the auth card. * @param {string} msg Text to display; an empty string clears the banner. * @param {'ok'|'err'} [kind] Visual style for the message. */
function say(msg, kind) {
  const a = $('#alert');
  a.textContent = msg || '';
  a.className = 'alert' + (msg ? ' show ' + (kind || 'err') : '');
  if (msg) a.scrollIntoView({ block: 'nearest' });
}

// Shared 60 second cooldown for "resend confirmation". Supabase rate limits
// these calls, so a local countdown avoids pointless failures and duplicate mail.
let resendReadyAt = 0, resendTimer = null;
/** * Drives the resend button countdown, re scheduling itself once per second * until the cooldown expires, then re enables the button. * @param {HTMLButtonElement|null} btn Button to update. * @param {string} email Address reused if the button is clicked again. */
function scheduleResend(btn, email) {
  clearTimeout(resendTimer);
  if (!btn) return;
  const left = Math.ceil((resendReadyAt - Date.now()) / 1000);
  if (left > 0) {
    btn.disabled = true;
    btn.textContent = 'Resend in ' + left + 's';
    resendTimer = setTimeout(() => scheduleResend(btn, email), 1000);
  } else {
    btn.disabled = false;
    btn.textContent = 'Resend confirmation email';
  }
}
/** * Replaces the alert with a confirmation panel that includes a rate limited * resend button. All interpolated text is escaped by esc(), and the literal * token EMAIL in the message becomes the bolded address. * @param {string} email Address to resend to. * @param {string} title Heading text. * @param {string} message Body copy. * @param {'ok'|'err'} [kind] Visual style. */
function showConfirmation(email, title, message, kind) {
  say('');
  const alertEl = $('#alert');
  alertEl.className = 'alert show ' + (kind || 'ok');
  alertEl.innerHTML = '<strong>' + esc(title) + '</strong>'
    + '<p class="note">' + esc(message).replace('EMAIL', '<b>' + esc(email) + '</b>') + '</p>'
    + '<div class="confirm-actions"><button class="btn ghost sm" id="resendConfirm" type="button">Resend confirmation email</button></div>'
    + '<p class="note confirm-status" id="confirmStatus" role="status" aria-live="polite"></p>';
  $('#resendConfirm').onclick = async () => {
    const btn = $('#resendConfirm'), status = $('#confirmStatus');
    if (!btn || !status || Date.now() < resendReadyAt) return;
    btn.disabled = true;
    btn.textContent = 'Sending…';
    status.textContent = '';
    try {
      await A().resendEmailConfirmation(email);
      resendReadyAt = Date.now() + 60000;
      status.textContent = 'A new confirmation email has been requested. Check your inbox and spam folder.';
    } catch (err) {
      const text = (err && err.message) || 'Could not resend the email.';
      // Supabase reports repeated sends as a rate limit error; reuse the local
      // cooldown instead of surfacing the raw provider message.
      const rateLimited = /only request this after|rate limit|too many/i.test(text);
      if (rateLimited) resendReadyAt = Date.now() + 60000;
      status.textContent = rateLimited
        ? 'Please wait a minute before requesting another email.'
        : text + ' Check the address, then try again.';
    } finally {
      scheduleResend(btn, email);
    }
  };
  scheduleResend($('#resendConfirm'), email);
  alertEl.scrollIntoView({ block: 'nearest' });
}


// Switches between the mutually exclusive cards (forms, signed in session,
// forgot, reset, QR). Uses the hidden attribute so all markup stays reachable.
function showView(which) {
  $('#formsView').hidden = which !== 'forms';
  $('#sessionView').hidden = which !== 'session';
  $('#forgotView').hidden = which !== 'forgot';
  $('#resetView').hidden = which !== 'reset';
  $('#qrView').hidden = which !== 'qr';
}


/** * Renders a group of selectable cards and keeps aria pressed in sync. * @param {HTMLElement} el Container to fill. * @param {Array<{id:string,n:string,d:string}>} list Options. * @param {string} current Initially selected id. * @param {(id:string)=>void} onPick Called with the chosen id. */
function cards(el, list, current, onPick) {
  el.innerHTML = list.map((x) => '<button type="button" class="pick" data-id="' + x.id + '" aria-pressed="' + (x.id === current) + '"><b>' + esc(x.n) + '</b><span>' + esc(x.d) + '</span></button>').join('');
  el.querySelectorAll('.pick').forEach((b) => b.onclick = () => {
    el.querySelectorAll('.pick').forEach((o) => o.setAttribute('aria-pressed', o === b));
    onPick(b.dataset.id);
  });
}
// Re renders the age group cards after the role changes and remembers the pick.
function renderPaths() {
  cards($('#pathCards'), PATHS, pathId, (v) => { pathId = v; try { localStorage.setItem('tlp-auth-sel', JSON.stringify({ role, pathId, diffId })); } catch (e) {} });
}
renderPaths();
cards($('#diffCards'), DIFFS, diffId, (v) => { diffId = v; try { localStorage.setItem('tlp-auth-sel', JSON.stringify({ role, pathId, diffId })); } catch (e) {} });








// Toggles between the sign in and sign up forms and persists the last choice.
function tab(up) {
  $('#tabIn').setAttribute('aria-pressed', !up);
  $('#tabUp').setAttribute('aria-pressed', up);
  $('#loginForm').hidden = up;
  $('#regForm').hidden = !up;
  try { localStorage.setItem('tlp-auth-tab', up ? '1' : '0'); } catch (e) {}
  say('');
}
$('#tabIn').onclick = () => tab(false);

$('#tabUp').onclick = () => openConsent();









/*
 * Sign up consent gate. A new account must accept the privacy notice once per * page load before the registration form appears. The modal checkbox is * mirrored into the form so the submit handler can enforce the same rule. */
let consentSeen = false;
const pv = () => $('#pvM');

// Handle close pv logic.
function closePv() {
  pv().hidden = true;
}

// Opens the privacy modal, or skips it if consent was already accepted this visit.
function openConsent() {
  if (consentSeen) return tab(true);

  $('#pvOk').checked = false;
  $('#pvGo').disabled = true;
  pv().hidden = false;
  $('#pvOk').focus();
}

$('#pvOk').addEventListener('change', () => {
  $('#pvGo').disabled = !$('#pvOk').checked;
});

$('#pvGo').onclick = () => {
  if (!$('#pvOk').checked) return;
  consentSeen = true;

  $('#rgConsent').checked = true;
  closePv();
  tab(true);
  $('#rgName').focus();
};

$('#pvCancel').onclick = closePv;
$('#pvX').onclick = closePv;

pv().addEventListener('click', (e) => { if (e.target === pv()) closePv(); });
// Register global listener to keep UI state synchronized.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !pv().hidden) closePv();
});

// Switches sign in between email and Player ID. Player ID login hides the
// forgot password link because managed learners have no mailbox of their own.
function method(byId) {
  $('#mEmail').setAttribute('aria-pressed', !byId);
  $('#mId').setAttribute('aria-pressed', byId);
  $('#fEmail').hidden = byId;
  $('#fId').hidden = !byId;

  document.querySelector('.forgot-row').hidden = byId;
}
$('#mEmail').onclick = () => method(false);
$('#mId').onclick = () => method(true);



// Remember me defaults to on. tlp auth reads the same flag to choose
// localStorage (persistent) or sessionStorage (this tab only) for the session.
try { $('#liRemember').checked = localStorage.getItem('tlp-remember') !== '0'; } catch (e) {}

// Role picker: parents get a name field and no path cards, learners keep the
// age group and difficulty choices. Labels swap so the form reads naturally.
document.querySelectorAll('#regForm .pick[data-role]').forEach((b) => b.onclick = () => {
  role = b.dataset.role;
  document.querySelectorAll('#regForm .pick[data-role]').forEach((o) => o.setAttribute('aria-pressed', o === b));


  if (b.dataset.path) pathId = b.dataset.path;
  else if (pathId === 'adult') pathId = 'g710';
  renderPaths();
  $('#pathLabel').textContent = pathId === 'adult' ? 'Learning path' : 'Age group';
  $('#learnerFields').hidden = role !== 'learner';
  try { localStorage.setItem('tlp-auth-sel', JSON.stringify({ role, pathId, diffId })); } catch (e) {}
  $('#rgNameLabel').textContent = role === 'parent' ? 'Full name' : 'Display name';
  $('#rgName').placeholder = role === 'parent' ? 'For example: Sandra Lewis' : 'Name shown on the leaderboards';
});
$('#rgName').placeholder = 'Name shown on the leaderboards';




/** * Chooses the landing page for a signed in user. * @param {{isAdmin?: boolean, role?: string}} user Session user. * @returns {string} Admin dashboard, parent dashboard, or the game. */
function where(user) {
  return user.isAdmin ? 'admin.html' : user.role === 'parent' ? 'parent.html' : 'webgame.html';
}







/** * Connects a password input to the strength meter and hint line, using * TLP_PASSWORD.score when it is loaded and a neutral hint otherwise. * @param {string} inputSel Password input selector. * @param {string} meterSel Meter element selector. * @param {string} hintSel Hint element selector. * @param {string} idleText Hint shown while the field is empty. */
function wireMeter(inputSel, meterSel, hintSel, idleText) {
  const input = $(inputSel), meter = $(meterSel), hint = $(hintSel);
  if (!input || !meter) return;
  const words = ['Too short', 'Weak', 'Okay', 'Good', 'Strong'];
  const update = () => {
    const pw = input.value;
    const min = (window.TLP_PASSWORD && TLP_PASSWORD.MIN) || 10;
    const s = window.TLP_PASSWORD ? TLP_PASSWORD.score(pw) : 0;
    meter.dataset.score = s;
    meter.setAttribute('aria-hidden', 'true');
    if (!pw) { hint.textContent = idleText; return; }
    hint.textContent = pw.length < min ? 'At least ' + min + ' characters, please.' : words[s] + ' password.';
  };
  input.addEventListener('input', update);
  update();
}
wireMeter('#rgPw', '#rgMeter', '#rgHint', 'Three unrelated words make a strong, easy password.');
wireMeter('#npPw', '#npMeter', '#npHint', 'Use at least 10 characters. Three unrelated words work well.');




/*
 * Sign in. Email and Player ID share one form; tlp auth maps a Player ID to the * learner's synthetic email. Provider errors are translated to friendly text * because Supabase messages are developer facing ("Email not confirmed"). */
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('');
  const btn = $('#liGo');
  btn.disabled = true;
  try {


    try { localStorage.setItem('tlp-remember', $('#liRemember').checked ? '1' : '0'); } catch (e) {}
    // The visible field group decides which login path runs.
    const byId = !$('#fId').hidden;
    const r = byId
      ? await A().loginWithPlayerId({ playerId: $('#liId').value, password: $('#liPw').value })
      : await A().loginUser({ email: $('#liEmail').value, password: $('#liPw').value });
    location.href = where(r.user);
  } catch (err) {
    const m = (err && err.message) || 'Could not sign in.';
    if (/confirm/i.test(m)) {
      const email = !byId ? $('#liEmail').value.trim() : '';
      if (email) showConfirmation(email, 'Confirm your email to continue', 'Your account still needs email confirmation. We can send a new link to EMAIL. Check your spam folder too.', 'err');
      else say('Your email address has not been confirmed yet. Please open the confirmation email, or contact the site owner.');
    } else {
      say(/invalid login/i.test(m) ? 'The email or password is not correct.' : m);
    }
  } finally {
    btn.disabled = false;
  }
});




/*
 * Registration. Validates locally first (name, consent, password policy) so the * learner gets instant feedback, then lets tlp auth create the cloud or local * account. With email confirmation on there is no session yet, so the page * shows the confirmation panel instead of redirecting into the game. */
$('#regForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('');
  const name = $('#rgName').value.trim();
  if (name.length < 2) return say('Please enter a name of at least 2 characters.');
  if (!$('#rgConsent').checked) return say('Please confirm that you have read the privacy notice.');
  const btn = $('#rgGo');
  btn.disabled = true;
  try {


    const pw = $('#rgPw').value;
    const pwCheck = await window.TLP_PASSWORD.check(pw);
    if (!pwCheck.ok) return say(pwCheck.msg);
    const r = await A().registerUser({
      email: $('#rgEmail').value,
      password: pw,
      role,
      displayName: name,
      learnerName: name,
      gradeRange: pathId,
      currentDiff: diffId
    });
    if (r.requiresEmailConfirmation) {
      showView('forms');
      tab(false);
      showConfirmation($('#rgEmail').value.trim(), 'Check your inbox', 'We have requested a confirmation email for EMAIL. It can take a few minutes. Open the link in that email, then return here to sign in. Check your spam folder too.', 'ok');
    } else {
      location.href = where(r.user);
    }
  } catch (err) {
    say((err && err.message) || 'Could not create the account.');
  } finally {
    btn.disabled = false;
  }
});








// Password recovery request. The response is deliberately generic so the page
// never reveals whether a given address has an account.
$('#forgotLink').onclick = () => {
  say('');
  showView('forgot');

  $('#fpEmail').value = $('#liEmail').value.trim();
  $('#fpEmail').focus();
};

$('#forgotBack').onclick = () => {
  say('');
  showView('forms');
};

$('#forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('');
  const email = $('#fpEmail').value.trim();
  if (!email) return say('Please enter the email address for your account.');
  const btn = $('#fpGo');
  btn.disabled = true;
  try {
    await A().requestPasswordReset(email);
    say('If an account exists for ' + email + ', a reset link is on its way. Open the link on this device to choose a new password. It can take a few minutes, so please also check your spam folder.', 'ok');
  } catch (err) {
    say((err && err.message) || 'Could not send the reset link. Please try again.');
  } finally {
    btn.disabled = false;
  }
});








// Password reset. This form only runs inside the recovery session created by
// the email link; updatePassword() changes the currently signed in user.
$('#resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say('');
  const p1 = $('#npPw').value;
  const p2 = $('#npPw2').value;
  if (p1 !== p2) return say('The two passwords do not match.');
  const btn = $('#npGo');
  btn.disabled = true;
  try {
    const pwCheck = await window.TLP_PASSWORD.check(p1);
    if (!pwCheck.ok) return say(pwCheck.msg);
    await A().updatePassword(p1);
    say('Your password has been changed. Taking you to the game…', 'ok');
    setTimeout(() => { location.href = 'index.html'; }, 900);
  } catch (err) {
    say((err && err.message) || 'Could not change the password. Open the reset link again.');
    btn.disabled = false;
  }
});









/*
 * QR sign in. A parent/educator generates a one time code that this device * redeems for a magic link session. The token is stripped from the URL after a * successful or abandoned attempt so it cannot be replayed from history. */
$('#qrBack').onclick = () => {


  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  say('');
  refresh();
};

$('#qrGo').onclick = async () => {
  say('');
  const btn = $('#qrGo');
  btn.disabled = true;
  $('#qrIntro').textContent = 'Signing in…';
  let spent = false;
  try {
    const r = await A().redeemLearnerSignInToken(qrCode);
    spent = true;
    await A().completeLearnerSignIn(r.magicToken, $('#qrRemember').checked);
    $('#qrIntro').textContent = 'Signed in as ' + r.learner.name + ' (' + r.learner.playerId + '). Opening the game…';

    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    setTimeout(() => { location.href = 'webgame.html'; }, 900);
  } catch (err) {
    const m = String((err && err.message) || '');
    $('#qrIntro').textContent = 'A parent or teacher made a one-time code for this device. Continuing signs it in to that learner\'s account.';
    say(spent ? 'The code was accepted, but this browser could not finish signing in. Ask the parent or teacher for a new one.'
      : /expired/.test(m) ? 'This code has expired or has already been used. Ask the parent or teacher to show a new one.'
        : /network|fetch|failed to send|requested function/i.test(m) ? 'The sign-in service could not be reached. Check the connection and try again.'
          : 'That code could not be used. Ask the parent or teacher to show a new one.');
    btn.disabled = false;
  }
};







// Fetches the latest conversations, invites, and block list from Supabase.
/** * Rebuilds the signed in "session" card: display name, role label, Player ID, * landing links and delete account copy. Shows the forms view when signed out. * Reads from tlp auth only; it never mutates server state. */
async function refresh() {
  await A().init();
  if (!A().isCloudConfigured()) say('The online service is not configured, so accounts are stored only in this browser.', 'err');
  const u = A().getCurrentUser();

  if (!u) {
    showView('forms');
    return;
  }

  showView('session');
  const l = A().getActiveLearner();
  const isAdult = u.role === 'learner' && l && !l.isGuest && (l.assigned_path || l.assignedPath) === 'adult';
  $('#sName').textContent = u.displayName;
  $('#sRole').textContent = u.isAdmin ? 'Administrator' : u.role === 'parent' ? 'Parent or Educator account' : isAdult ? 'Adult learner account' : 'Learner account';
  $('#goAdmin').hidden = !u.isAdmin;
  $('#goMain').textContent = u.role === 'parent' ? 'Open the Parent and Educator area' : 'Open the game';
  $('#goMain').href = u.role === 'parent' ? 'parent.html' : 'webgame.html';
  if (u.isAdmin) $('#goMain').hidden = true;



  const danger = document.querySelector('.acct .danger');
  if (danger) danger.hidden = !!u.isAdmin;

  $('#sId').hidden = true;

  if (u.role === 'learner' && l && !l.isGuest) {
    $('#sId').hidden = false;
    $('#sPid').textContent = l.player_id || '';
    const p = PATHS.find((x) => x.id === (l.assigned_path || l.assignedPath));
    const d = DIFFS.find((x) => x.id === (l.current_diff || l.currentDiff));
    $('#sInfo').textContent = (p ? p.n : '') + ' · ' + (d ? d.n : '') + '. Your Player ID is shown on the leaderboards. Keep your password private.';
  } else if (u.role === 'parent') {
    $('#sInfo').textContent = 'Create learner profiles in the Parent and Educator area. Each learner receives a Player ID that they use to sign in.';
  }

  $('#delWarn').textContent = u.isAdmin
    ? 'The owner administrator account cannot be deleted from here.'
    : u.role === 'parent'
      ? 'Deleting this account permanently removes all learner profiles you created, with their progress and scores. This cannot be undone.'
      : 'Deleting this account permanently removes your progress, scores and Player ID. This cannot be undone.';

  $('#delText').disabled = $('#delBtn').disabled = !!u.isAdmin;
}

// Destructive account deletion is gated on typing the exact phrase, and is
// disabled entirely for the owner administrator account.
$('#delText').addEventListener('input', () => {
  $('#delBtn').disabled = $('#delText').value !== 'DELETE MY ACCOUNT AND ALL PROGRESS' || !!(A().getCurrentUser() || {}).isAdmin;
});

$('#delBtn').onclick = async () => {
  if (!confirm('This permanently deletes the account and all progress. Continue?')) return;
  try {
    await A().deleteMyAccount($('#delText').value);
    location.href = 'index.html';
  } catch (err) {
    say(err.message || 'Could not delete the account.');
  }
};

$('#signOut').onclick = async () => {
  await A().logoutUser();
  location.reload();
};

$('#copyPid').onclick = () => {
  try {
    navigator.clipboard.writeText($('#sPid').textContent);
    $('#copyPid').textContent = 'Copied';
    setTimeout(() => { $('#copyPid').textContent = 'Copy'; }, 1500);
  } catch (e) {}
};











/** * Page bootstrap. Initialises auth once, then routes to the QR, link error, * recovery, confirmed, or normal session view. Confirmation links are checked * before refresh() so the "email confirmed" message is not overwritten. */
(async function boot() {
  // A QR link wins over everything else: it is a deliberate action on this device.
  if (qrRaw) {
    if (!qrCode) {
      showView('forms');
      say('That sign-in code is not valid. Ask the parent or teacher to show a new one.', 'err');
      return;
    }
    showView('qr');


    try { await A().init(); } catch (e) {}
    const other = $('#qrOther');
    const u = A().getCurrentUser();
    if (u) {
      other.hidden = false;
      other.textContent = (u.displayName || u.email || 'Another account') + ' is already signed in on this device. Signing in will replace that session.';
    }
    try { $('#qrRemember').checked = localStorage.getItem('tlp-remember') !== '0'; } catch (e) {}
    $('#qrGo').focus();
    return;
  }
  // Expired, already used or malformed email links arrive with an error in the URL.
  if (linkError) {
    showView('forms');
    say(isRecoveryLink
      ? 'That reset link is no longer valid: ' + linkError + ' Please request a new one.'
      : 'That confirmation link is no longer valid: ' + linkError + ' Sign in with your email and password to request a new confirmation email.', 'err');
    return;
  }
  // Recovery links establish a temporary session and show the new password form.
  if (isRecoveryLink) {
    showView('reset');
    try {
      await A().init();
      $('#npPw').focus();
    } catch (e) {
      say('This reset link could not be verified. Please request a new one.', 'err');
      showView('forgot');
    }
    return;
  }

  try {
    await A().init();
    const confirmStatus = await A().getEmailConfirmationStatus();
    if (confirmStatus && confirmStatus.error) {
      showView('forms');
      say('We could not verify that confirmation link. Sign in with your email and password to request a new confirmation email.', 'err');
      return;
    }
    if (confirmStatus && confirmStatus.confirmed) {
      const alertEl = $('#alert');
      alertEl.className = 'alert show ok';
      alertEl.innerHTML = `
        <div style="text-align:center;padding:6px 0">
          <div style="font-size:32px;margin-bottom:6px">🎉</div>
          <strong style="font-size:16px;display:block;margin-bottom:4px">Email confirmed!</strong>
          <span>Your account is active. You are now signed in — heading to the game.</span>
        </div>`;
      alertEl.scrollIntoView({ block: 'nearest' });
      const u = A().getCurrentUser();
      setTimeout(() => { location.href = u ? where(u) : 'webgame.html'; }, 1800);
      return;
    }
  } catch (e) {}
  refresh();
})();
