/*
 * Module: Early Theme and Motion Controller
 * Executed inside the document head so theme attributes and reduced effects
 * classes are applied before first paint, preventing light or dark flicker.
 * Reads and persists user choices in localStorage and builds the header toggle.
 */

(function () {
  'use strict';
  // Storage key holding the user's explicit choice: 'auto', 'light' or 'dark'.
  // Keeping it short and namespaced avoids clashing with other local data.
  var KEY = 'tlp-theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  var KNOWN = { auto: 1, light: 1, dark: 1 };



  /*
 * The switch is injected from JavaScript rather than living in the page * markup so that it can be placed into whichever header variant a page uses. * Styles are injected here too, keeping the widget self contained: pages that * do not link a theme CSS file still get a working, correctly sized control. */
  var css = '.themetog{display:inline-flex;align-items:center;gap:2px;height:34px;padding:3px;border:1px solid var(--line);border-radius:999px;background:color-mix(in srgb,var(--fg) 6%,transparent);color:var(--mut);cursor:pointer;flex:0 0 auto;transition:border-color .2s}' +
    '.themetog:hover{border-color:var(--a)}' +
    '.themetog:focus-visible{outline:2px solid var(--a);outline-offset:2px}' +
    '.themetog span{width:26px;height:26px;border-radius:999px;display:grid;place-items:center;transition:background .2s,color .2s}' +
    '.themetog svg{width:15px;height:15px}' +
    '.themetog span.on{background:var(--a);color:var(--ink)}' +
    '.wrap.has-menu .themetog{margin-left:auto}' +



    '.top>.themetog{align-self:center;margin-top:0}' +




    '@media(max-width:620px){.top>.themetog{margin-left:auto}}';
  var style = document.createElement('style');
  style.id = 'tlpThemeSwitchCss';
  style.textContent = css;
  (document.head || root).appendChild(style);

  // Icons are inline SVG so the control needs no extra network requests and
  // inherits currentColor from the active theme. aria hidden keeps them out of
  // the accessibility tree: the button itself carries the spoken label.
  var SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.2 8.2 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>';

  /*
 * Reflects the active theme in the switch: aria checked, a spoken label, * and the highlighted sun/moon icon. Called after every theme change and * after the button is inserted into the DOM. No op when the switch is absent. */
  function syncSwitch() {
    var b = document.querySelector('.themetog');
    if (!b) return;
    var dark = root.getAttribute('data-theme') === 'dark';
    var label = dark ? 'Switch to light theme' : 'Switch to dark theme';
    b.setAttribute('aria-checked', dark ? 'true' : 'false');
    b.setAttribute('aria-label', label);
    b.title = label;
    var sun = b.querySelector('.t-sun'), moon = b.querySelector('.t-moon');
    if (sun) sun.classList.toggle('on', !dark);
    if (moon) moon.classList.toggle('on', dark);
  }

  /*
 * Creates the switch button and inserts it into the page chrome. * Tries the site header nav first (before the menu button so the two controls * sit together), then falls back to the game's .top toolbar. * @param {boolean} force, when true, append the button even if the preferred * anchor is missing or the nav is not ready yet; when false, bail out and * let a later placement attempt retry. * @returns {boolean} true when the button was inserted (or already existed). */
  function buildSwitch(force) {
    if (document.querySelector('.themetog')) return true;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'themetog';
    b.setAttribute('role', 'switch');
    b.innerHTML = '<span class="t-sun">' + SUN + '</span><span class="t-moon">' + MOON + '</span>';
    b.addEventListener('click', function () {
      TLP_THEME.set(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });

    // Placement priority: the site wide header nav comes first (insert before
    // the menu button so both controls stay grouped), then the game toolbar.
    var wrap = document.querySelector('header nav .wrap');
    if (wrap) {
      var menu = document.getElementById('navMenuBtn');


      if (menu && menu.parentNode === wrap) {
        wrap.insertBefore(b, menu);
      } else if (!force) {
        return false;
      } else {
        wrap.appendChild(b);
      }
      syncSwitch();
      return true;
    }
    var top = document.querySelector('.top');
    if (top) {



      var tools = top.querySelector('.tools');
      var logo = top.querySelector('.logo');
      var entry = top.querySelector('.ui-entry') || top.querySelector('#topMenuToggle');
      var prefs = top.querySelector('.top-prefs');
      if (prefs) prefs.insertBefore(b, prefs.firstChild);
      else if (tools && tools.parentNode === top) top.insertBefore(b, tools.nextSibling);
      else if (entry && entry.parentNode === top) top.insertBefore(b, entry);
      else if (logo && logo.parentNode === top) top.insertBefore(b, logo.nextSibling);
      else top.appendChild(b);
      syncSwitch();
      return true;
    }
    return false;
  }

  /*
 * Reads the stored preference, guarding against corrupted or outdated values * (localStorage can contain anything if a previous version wrote it), and * falls back to 'auto' so the OS setting decides. * @returns {'auto'|'light'|'dark'} */
  function pref() {
    try { var v = localStorage.getItem(KEY); if (v && KNOWN[v]) return v; } catch (e) {}
    return 'auto';
  }
  /*
 * Turns the preference into the concrete theme to paint. 'auto' follows the * OS through matchMedia; when matchMedia is unavailable (very old browser) * the app defaults to dark, which matches the game's original look. * @returns {'light'|'dark'} */
  function resolved() {
    var p = pref();
    if (p === 'light' || p === 'dark') return p;
    return 'dark';
  }
  /*
 * Applies the resolved theme to the document and keeps everything else in * sync. Side effects: sets data theme on <html> (all CSS keys off it), sets * color scheme so native form controls match, updates the browser toolbar * colour, repaints the switch, and broadcasts a tlp theme change event so * canvas/background code can restyle itself. */
  function apply() {
    var v = resolved();
    root.setAttribute('data-theme', v);

    // colorScheme also tells the browser how to render scrollbars and inputs.
    root.style.colorScheme = v;
    // Keep the mobile browser chrome (theme color) matching the page background.
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', v === 'light' ? '#f3f7fb' : '#080d16');
    syncSwitch();
    // CustomEvent detail exposes both the painted theme and the raw preference
    // so listeners can distinguish "auto" from an explicit light/dark choice.
    try { window.dispatchEvent(new CustomEvent('tlp-theme-change', { detail: { theme: v, pref: pref() } })); } catch (e) {}
  }

  // Follow OS theme flips live, but only while the user has not picked a side.
  if (mq) {
    var onChange = function () { if (pref() === 'auto') apply(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  // Another tab changed the preference: mirror it here without writing back.
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });

  /*
 * Paint the saved theme immediately, before first render, to avoid a flash of * the wrong colours while the rest of the page initialises. * The public API below is then exposed for other modules. */
  apply();
  // Expose the public module interface on window.
  window.TLP_THEME = {
    // Current stored preference ('auto' is not resolved to a concrete theme).
    pref: pref,
    // The theme actually painted on <html>, read back from data theme.
    theme: function () { return root.getAttribute('data-theme'); },
    // Persists a valid choice and repaints. Invalid values are ignored so a
    // typo cannot leave the page without a theme.
    set: function (p) {
      if (!KNOWN[p]) return;
      try { localStorage.setItem(KEY, p); } catch (e) {}
      apply();
    },
    apply: apply,
    setHighContrast: function (on) {
      // A CSS custom property is used rather than a class so components can
      // adjust individual colours without a second selector.
      try { localStorage.setItem('tlp-high-contrast', on); } catch (e) {}
      if (on) { root.style.setProperty('--contrast', 'high'); }
      else { root.style.setProperty('--contrast', 'normal'); }
      apply();
    },
    setFontSize: function (size) {
      // Three named sizes are mapped to root font sizes; unknown values fall
      // back to normal. Rem based typography then scales with the root.
      try { localStorage.setItem('tlp-font-size', size); } catch (e) {}
      var sizes = { 'normal': '16px', 'large': '18px', 'larger': '20px' };
      root.style.fontSize = sizes[size] || sizes['normal'];
      apply();
    }
  };



  // The nav is rendered by other scripts at different times per page, so we
  // re attempt placement when it announces readiness rather than polling.
  window.addEventListener('tlp-nav-ready', function () { buildSwitch(false); });
  /*
 * Decides how aggressively to place the switch based on load progress. * On the home page the nav appears later, so retry once after 700ms; on * simpler pages insert straight away and let buildSwitch pick the anchor. */
  function place() {
    if (document.querySelector('.themetog')) return;
    if (!document.querySelector('header nav .wrap') && document.querySelector('.top')) { buildSwitch(true); return; }
    if (!window.TLP) { buildSwitch(true); return; }
    buildSwitch(false);

    setTimeout(function () { if (!document.querySelector('.themetog')) buildSwitch(true); }, 700);
  }
  // Run at DOM ready at the latest; theme.js is loaded early, so the document
  // is often still parsing when this executes.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', place);
  else place();

  /*
   * Moods. Each one is a soft, fixed accent pair. The chosen mood is stored once
   * and applied here, so every page shows it before the first paint. The hue
   * also colours the code blocks. Nothing drifts or cycles on its own.
   */
  var MOODS = [
    { id: 'protocol', name: 'Protocol', h: 200, dot: 'linear-gradient(135deg,#E94B5A 50%,#27C9D8 50%)' },
    { id: 'ocean', name: 'Ocean', h: 205 }, { id: 'dusk', name: 'Dusk', h: 262 },
    { id: 'rose', name: 'Rose', h: 335 }, { id: 'amber', name: 'Amber', h: 34 }, { id: 'moss', name: 'Moss', h: 150 }
  ];
  // Older versions stored a bare hue, or "auto" for the drifting mode.
  var OLD_MOODS = { '200': 'ocean', '265': 'dusk', '340': 'rose', '32': 'amber', '145': 'moss' };
  function moodId() {
    var v = null;
    try { v = localStorage.getItem('tlp-mood'); } catch (e) {}
    v = OLD_MOODS[v] || v;
    return MOODS.some(function (m) { return m.id === v; }) ? v : 'protocol';
  }
  function applyMood() {
    var id = moodId(), m = MOODS.filter(function (x) { return x.id === id; })[0];
    root.setAttribute('data-mood', id);
    root.style.setProperty('--h', String(m.h));
    document.querySelectorAll('.sw[data-mood-id]').forEach(function (b) {
      var on = b.getAttribute('data-mood-id') === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    try { window.dispatchEvent(new CustomEvent('tlp-mood-change', { detail: { id: id, hue: m.h } })); } catch (e) {}
  }
  function setMood(id) {
    try { localStorage.setItem('tlp-mood', id); } catch (e) {}
    applyMood();
  }
  // Fills the page's mood row, or adds one to the shared menu.
  function mountMoods() {
    if (document.querySelector('.sw[data-mood-id]')) return;
    var host = document.getElementById('themes');
    if (!host) {
      var tools = document.querySelector('#navPanel .navpanel-tools');
      if (!tools) return;
      host = document.createElement('div');
      host.className = 'mood-row';
      host.innerHTML = '<small>Mood</small>';
      tools.appendChild(host);
    }
    MOODS.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'sw'; b.title = m.name;
      b.setAttribute('aria-label', m.name + ' mood');
      b.setAttribute('data-mood-id', m.id);
      b.style.setProperty('--sw', m.dot || 'hsl(' + m.h + ' 58% 62%)');
      b.onclick = function () { setMood(m.id); };
      host.appendChild(b);
    });
    applyMood();
  }
  window.TLP_MOOD = { list: MOODS, get: moodId, set: setMood };
  applyMood();
  window.addEventListener('tlp-nav-ready', mountMoods);
  window.addEventListener('storage', function (e) { if (e.key === 'tlp-mood') applyMood(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountMoods); else mountMoods();
})();
