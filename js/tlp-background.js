/*
 * Module: Background Atmosphere Preferences
 * Persists background canvas modes (stars, aurora, waves, nebula, matrix,
 * bokeh, orbit, comets, fireflies, prism, or flat) and dispatches preference
 * events alongside motion reduction settings.
 */

(function () {
  'use strict';

  // Idempotent guard: the script can be included twice (e.g. by a page and by
  // a component loader); the first instance owns the global.
  if (window.TLP_BACKGROUND && typeof window.TLP_BACKGROUND.set === 'function') return;

  /*
 * Reads the background currently applied to the page body. Using a dataset
 * attribute lets CSS/the canvas layer decide the visuals while this module
 * only stores and reports the choice.
 * @returns {string} one of the allowed mode names, or 'auto'
 */
  function sitebg() {
    try { return document.body ? (document.body.dataset.sitebg || 'auto') : 'auto'; }
    catch (e) { return 'auto'; }
  }

  /*
 * Persists a validated background choice for the active learner.
 * The allowlist prevents arbitrary strings from being written into the
 * settings object (and therefore from becoming CSS or canvas input later).
 * Settings are bucketed per learner id so two profiles on one device keep
 * independent looks; guests share the 'guest' bucket.
 * Side effects: writes localStorage and fires tlp prefs change so live
 * renderers can react without reloading the page.
 * @param {string} mode, background mode name.
 */
  function setPref(mode) {
    var allowed = ['auto', 'stars', 'aurora', 'waves', 'nebula', 'matrix',
      // Allowlist is deliberately explicit: these names are used as dataset
      // values and later as class names by the background renderer.
      'bokeh', 'orbit', 'comets', 'fireflies', 'prism', 'none'];
    if (allowed.indexOf(mode) < 0) return;
    try {
      // Fall back to a shared 'guest' bucket when nobody is signed in, so the
      // preference still survives reloads on the anonymous home screen.
      var id = 'guest';
      var l = window.TLP_AUTH && TLP_AUTH.getActiveLearner && TLP_AUTH.getActiveLearner();
      if (l && l.id) id = l.id;
      var key = 'tlp-settings:' + id;
      var p = JSON.parse(localStorage.getItem(key) || '{}');
      p.sitebg = mode;
      localStorage.setItem(key, JSON.stringify(p));
    } catch (e) {}
    // A plain Event is enough: consumers only need to know "something changed"
    // and can re read get() for the current values.
    try { window.dispatchEvent(new Event('tlp-prefs-change')); } catch (e) {}
  }

  // Expose the module public API on window.
  window.TLP_BACKGROUND = {

    /*
 * Public setter used by the settings UI. Accepts either a mode string or a
 * bundle { bg, motion, locked } so one call can update several prefs.
 * Legacy names ('rain') and motion aliases are normalised here to keep old
 * saved settings working. Returns nothing; invalid input is ignored.
 */
    set: function (value) {
      // Older builds called the matrix effect "rain"; map it forward.
      if (value === 'rain') value = 'matrix';
      if (value === 'reduce' || value === 'no-motion') {
        // Reduction is delegated to the FX helper, which owns the actual
        // animation toggle; background also breaks out to avoid styling it.
        if (window.TLP && TLP.FX) TLP.FX.set(true);
        return;
      }
      if (typeof value === 'string') { setPref(value); return; }
      if (value && typeof value === 'object') {
        // Bundle form: apply each provided field; fields that are absent are
        // left untouched, which makes partial updates from the UI safe.
        if (typeof value.bg === 'string') this.set(value.bg);
        if (value.motion === 'no-motion' || value.motion === 'reduced') {
          if (window.TLP && TLP.FX) TLP.FX.set(true);
        } else if (value.motion === 'auto' || value.motion === 'normal') {
          if (window.TLP && TLP.FX) TLP.FX.set(false);
        }
        if (value.locked === false) this.unlock();
        else if (value.locked === true) this.lock();
      }
    },
    // Reports both dimensions of the current setting so a settings screen can
    // render its controls without reading localStorage itself.
    get: function () {
      return { bg: sitebg(), motion: (window.TLP && TLP.FX && TLP.FX.get()) ? 'reduced' : 'auto' };
    },

    // A lock is advisory: the canvas layer checks it before randomising the
    // background, so a pinned choice is not overwritten on the next page.
    lock: function () { try { localStorage.setItem('tlp-bg-locked', '1'); } catch (e) {} },
    unlock: function () { try { localStorage.setItem('tlp-bg-locked', '0'); } catch (e) {} }
  };
})();
