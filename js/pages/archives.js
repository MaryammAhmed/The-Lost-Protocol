/*
 * Module: The Archives - Edition 01
 * Restores an interactive newspaper from the 1920s-1940s. Handles page
 * turning (corner drag, buttons, dots, keyboard), the magnifier, a peeling
 * clipping, a torn-paragraph repair, the archivist quiz, a saved Time Capsule
 * collection and an original era-music loop.
 */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  /* ---- Saved progress ---- */
  var SAVE_KEY = (document.body && document.body.dataset.archiveKey) || 'tlp-archives-v1';
  var save = { page: 0, read: [], clip: false, gaps: [null, null], quiz: {}, capsule: [], finished: false, order: false };
  try {
    var raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      save.page = Number(raw.page) || 0;
      save.read = Array.isArray(raw.read) ? raw.read : [];
      save.clip = !!raw.clip;
      save.gaps = Array.isArray(raw.gaps) && raw.gaps.length === 2 ? raw.gaps : [null, null];
      save.quiz = raw.quiz && typeof raw.quiz === 'object' ? raw.quiz : {};
      save.capsule = Array.isArray(raw.capsule) ? raw.capsule : [];
      save.finished = !!raw.finished;
      save.order = !!raw.order;
    }
  } catch (e) {}
  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
  }

  /* ---- Sound ---- */
  var ac = null;
  var soundOn = true;
  function sfx(kind) {
    if (!soundOn) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var t = ac.currentTime;
      var cfg = { turn: [240, .22, 'triangle', .035], chime: [784, .3, 'sine', .06], bad: [150, .22, 'sawtooth', .05], tick: [520, .06, 'triangle', .04], paper: [180, .18, 'sawtooth', .03] }[kind] || [440, .1, 'sine', .04];
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = cfg[2];
      o.frequency.setValueAtTime(cfg[0], t);
      if (kind === 'turn' || kind === 'paper') o.frequency.exponentialRampToValueAtTime(80, t + cfg[1]);
      g.gain.setValueAtTime(cfg[3], t);
      g.gain.exponentialRampToValueAtTime(.0001, t + cfg[1]);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + cfg[1] + .02);
    } catch (e) {}
  }

  /* ---- Original era music (swing-ish loop, no recordings) ---- */
  var music = { ctx: null, timer: null, step: 0, on: false };
  // One groove per decade, all original loops.
  var ERA_GROOVES = {
    '1920s': { bpm: 150, lead: [0, 2, 4, 2, 1, 3, 5, 3], wave: 'triangle' },
    '1940s': { bpm: 152, lead: [0, 2, 4, 2, 1, 3, 5, 3], wave: 'triangle' },
    '1950s': { bpm: 156, lead: [0, 0, 2, 2, 3, 3, 2, 2], wave: 'square', rock: true },
    '1960s': { bpm: 136, lead: [0, 2, 1, 3, 2, 4, 1, 0], wave: 'triangle', rock: true },
    '1970s': { bpm: 118, lead: [0, 1, 2, 1, 3, 2, 4, 2], wave: 'sine', disco: true },
    '1980s': { bpm: 124, lead: [0, 4, 2, 4, 3, 4, 1, 4], wave: 'square', synth: true },
    '1990s': { bpm: 140, lead: [0, 0, 3, 3, 1, 1, 2, 2], wave: 'sawtooth', rock: true },
    '2000s': { bpm: 128, lead: [0, 2, 4, 2, 1, 3, 2, 4], wave: 'sine' },
    '2010s': { bpm: 126, lead: [0, 1, 2, 3, 4, 3, 2, 1], wave: 'triangle' },
    '2020s': { bpm: 110, lead: [0, 2, 3, 4, 2, 3, 1, 0], wave: 'sawtooth' }
  };
  function stopEra() {
    if (music.timer) { clearInterval(music.timer); music.timer = null; }
    if (music.ctx) { try { music.ctx.close(); } catch (e) {} }
    music.ctx = null; music.on = false; music.step = 0;
    var b = $('#arEraSound'), eq = $('#arEq');
    if (b) { b.innerHTML = '&#9654; Play the era sound'; b.setAttribute('aria-pressed', 'false'); }
    if (eq) eq.classList.remove('on');
  }
  function playEra() {
    if (music.on) { stopEra(); return; }
    if (!soundOn) return;
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      music.ctx = ctx; music.on = true; music.step = 0;
      var era = (document.body && document.body.dataset.era) || '1940s';
      var groove = ERA_GROOVES[era] || ERA_GROOVES['1940s'];
      var beat = 60 / groove.bpm / 2;
      var scale = [261.63, 293.66, 329.63, 392, 440, 523.25];
      var lead = groove.lead;
      var bass = [130.81, 130.81, 174.61, 196];
      function note(freq, dur, type, vol) {
        var t = ctx.currentTime;
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + .012);
        g.gain.exponentialRampToValueAtTime(.0001, t + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(t + dur + .02);
      }
      function brush() {
        var len = Math.floor(ctx.sampleRate * .05);
        var buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
        var src = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        src.buffer = buf; f.type = 'highpass'; f.frequency.value = 5200; g.gain.value = .025;
        src.connect(f); f.connect(g); g.connect(ctx.destination); src.start();
      }
      music.timer = setInterval(function () {
        if (!music.ctx) return;
        var s = music.step++ % 8;
        note(scale[lead[s]], beat * (groove.rock ? .6 : .9), groove.wave, .05);
        if (groove.rock && (s === 0 || s === 4)) note(70, .12, 'sine', .08);
        if (groove.disco) note(scale[lead[s]] * 2, beat * .35, 'sine', .022);
        if (groove.synth) note(scale[lead[s]] * .5, beat * .5, 'square', .018);
        if (s % 2 === 0) note(bass[(music.step >> 1) % bass.length], beat * 1.4, 'sine', .05);
        if (s === 2 || s === 6) brush();
      }, beat * 1000);
      var b = $('#arEraSound'), eq = $('#arEq');
      if (b) { b.innerHTML = '&#9632; Stop the era sound'; b.setAttribute('aria-pressed', 'true'); }
      if (eq) eq.classList.add('on');
    } catch (e) { stopEra(); }
  }

  /* ---- Pages ---- */
  var pages = $$('.ar-page');
  var pageCount = pages.length;
  var current = Math.max(0, Math.min(pageCount - 1, save.page || 0));

  function renderDots() {
    var dots = $('#arDots');
    if (!dots) return;
    dots.innerHTML = pages.map(function (_, i) {
      return '<button type="button" role="tab" data-page="' + i + '" aria-label="Page ' + (i + 1) + '" aria-selected="' + (i === current) + '" class="' + (i === current ? 'on' : '') + '"></button>';
    }).join('');
    dots.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () { goTo(+b.dataset.page); };
    });
  }

  function markRead(i) {
    if (i <= 0 || save.read.indexOf(i) >= 0) return;
    save.read.push(i);
    if (i === 1) award('tube');
    if (i === 2) award('record');
    if (save.read.length >= 4) award('newspaper');
    persist();
  }

  function goTo(i, quiet) {
    if (i < 0 || i >= pageCount) return;
    current = i;
    save.page = i;
    persist();
    pages.forEach(function (p, k) {
      p.hidden = k !== i;
      p.classList.toggle('on', k === i);
    });
    var prev = $('#arPrev'), next = $('#arNext');
    if (prev) prev.disabled = i === 0;
    if (next) next.disabled = i === pageCount - 1;
    renderDots();
    markRead(i);
    var book = $('#arBook');
    if (book && !quiet) {
      book.classList.remove('flipping');
      void book.offsetWidth;
      book.classList.add('flipping');
      setTimeout(function () { book.classList.remove('flipping'); }, 520);
    }
    if (!quiet) sfx('turn');
    updateProgress();
  }

  /* ---- Time Capsule ---- */
  function award(id) {
    if (save.capsule.indexOf(id) >= 0) return;
    save.capsule.push(id);
    persist();
    renderCapsule();
    sfx('chime');
    var el = document.querySelector('.ar-cap-item[data-cap="' + id + '"]');
    if (el) el.classList.add('owned');
  }

  function renderCapsule() {
    $$('.ar-cap-item').forEach(function (el) {
      el.classList.toggle('owned', save.capsule.indexOf(el.dataset.cap) >= 0);
    });
    var count = $('#arCapCount');
    if (count) count.textContent = save.capsule.length + ' / 6';
    var note = $('#arCapNote');
    if (note) note.textContent = save.capsule.length >= 6
      ? 'Collection complete. The whole decade fits in your pocket.'
      : 'Read the edition, inspect the plate and finish the activities to recover every artifact.';
    updateProgress();
  }

  function updateProgress() {
    var el = $('#arProgress');
    if (el) el.textContent = 'Time Capsule ' + save.capsule.length + ' / 6';
  }

  /* ---- Magnifier ---- */
  function wireLens() {
    var plate = $('.ar-cover-photo');
    if (!plate) return;
    var lens = plate.querySelector('.ar-lens');
    var img = plate.querySelector('.ar-photo-img');
    if (!lens || !img) return;
    lens.style.backgroundImage = getComputedStyle(img).backgroundImage;
    var drag = false;
    function move(e) {
      var r = plate.getBoundingClientRect();
      var x = Math.max(0, Math.min(r.width, e.clientX - r.left));
      var y = Math.max(0, Math.min(r.height, e.clientY - r.top));
      var lw = lens.offsetWidth, lh = lens.offsetHeight, zoom = 2.2;
      lens.style.left = (x - lw / 2) + 'px';
      lens.style.top = (y - lh / 2) + 'px';
      lens.style.backgroundSize = (r.width * zoom) + 'px ' + (r.height * zoom) + 'px';
      lens.style.backgroundPosition = (-(x * zoom - lw / 2)) + 'px ' + (-(y * zoom - lh / 2)) + 'px';
    }
    plate.addEventListener('pointerdown', function (e) { drag = true; plate.classList.add('grabbing'); try { plate.setPointerCapture(e.pointerId); } catch (x) {} move(e); });
    plate.addEventListener('pointermove', function (e) { if (drag) move(e); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (k) {
      plate.addEventListener(k, function () { drag = false; plate.classList.remove('grabbing'); });
    });
    var r = plate.getBoundingClientRect();
    move({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    plate._recenter = function () { var rr = plate.getBoundingClientRect(); move({ clientX: rr.left + rr.width / 2, clientY: rr.top + rr.height / 2 }); };
  }

  /* ---- Peeling clipping ---- */
  function peelClip(saveIt) {
    var clip = $('#arClip');
    if (!clip) return;
    clip.classList.add('gone');
    if (saveIt) { save.clip = true; persist(); sfx('paper'); }
  }

  function wireClip() {
    var clip = $('#arClip');
    if (!clip) return;
    if (save.clip) peelClip(false);
    var drag = null;
    clip.addEventListener('pointerdown', function (e) {
      if (clip.classList.contains('gone')) return;
      drag = { x: e.clientX, y: e.clientY };
      try { clip.setPointerCapture(e.pointerId); } catch (x) {}
      clip.style.transition = 'none';
    });
    clip.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      clip.style.transform = 'translate(' + dx + 'px,' + (dy * .3) + 'px) rotate(' + (dx / 26) + 'deg)';
    });
    function end() {
      if (!drag) return;
      var m = /translate\((-?[\d.]+)px/.exec(clip.style.transform || '');
      var dx = m ? Number(m[1]) : 0;
      drag = null;
      clip.style.transition = '';
      if (dx < -110) peelClip(true);
      else { clip.style.transform = ''; }
    }
    clip.addEventListener('pointerup', end);
    clip.addEventListener('pointercancel', end);
    clip.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); peelClip(true); } });
    clip.addEventListener('click', function () { if (!drag) peelClip(true); });
  }

  /* ---- Torn paragraph ---- */
  var GAP_WORDS = [['radio', 'television', 'telephone'], ['record', 'newspaper', 'radio']];
  var GAP_ANSWER = [0, 0];

  // Editions can supply their own word choices through data attributes.
  function initGaps() {
    $$('.ar-gap').forEach(function (b) {
      var i = +b.dataset.gap;
      if (b.dataset.words) GAP_WORDS[i] = b.dataset.words.split('|');
      if (b.dataset.answer) GAP_ANSWER[i] = Math.max(0, GAP_WORDS[i].indexOf(b.dataset.answer));
    });
  }

  function renderGaps() {
    $$('.ar-gap').forEach(function (b) {
      var i = +b.dataset.gap;
      var v = save.gaps[i];
      b.textContent = v == null ? 'choose' : GAP_WORDS[i][v];
      b.classList.toggle('ok', v === GAP_ANSWER[i]);
    });
    var ok = save.gaps[0] === GAP_ANSWER[0] && save.gaps[1] === GAP_ANSWER[1];
    var note = $('#arTextOk');
    if (note) note.hidden = !ok;
    if (ok) award('ticket');
  }

  function wireGaps() {
    initGaps();
    $$('.ar-gap').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.gap;
        if (save.gaps[i] === GAP_ANSWER[i]) return;
        var cur = save.gaps[i];
        save.gaps[i] = cur == null ? 0 : (cur + 1) % GAP_WORDS[i].length;
        persist();
        sfx('tick');
        renderGaps();
      };
    });
    renderGaps();
  }

  /* ---- Archivist quiz ---- */
  function qAnswer(qi) {
    var q = document.querySelector('.ar-q[data-q="' + qi + '"]');
    return q ? (+q.dataset.ans || 0) : 0;
  }

  function updateQuiz() {
    var answered = Object.keys(save.quiz).length;
    var correct = Object.keys(save.quiz).filter(function (k) { return Number(save.quiz[k]) === qAnswer(k); }).length;
    var score = $('#arQuizScore');
    if (answered < 3) {
      if (score) score.textContent = answered ? 'Answered ' + answered + ' of 3. Keep going.' : '';
      return;
    }
    award('key');
    if (correct === 3) award('newspaper');
    if (score) {
      score.innerHTML = 'You restored ' + correct + ' of 3 answers. ' +
        (correct === 3 ? 'The archivist approves - the edition is accurate.' : 'Some pages are still blurred. ') +
        '<button class="ar-btn" id="arQuizRetry" type="button" style="margin-left:8px">Try again</button>';
      var retry = $('#arQuizRetry');
      if (retry) retry.onclick = function () {
        save.quiz = {};
        persist();
        $$('.ar-q').forEach(function (q) {
          q.querySelectorAll('button').forEach(function (b) { b.disabled = false; b.classList.remove('ok', 'no'); });
        });
        sfx('tick');
        updateQuiz();
      };
    }
  }

  function wireQuiz() {
    $$('.ar-q').forEach(function (q) {
      var qi = +q.dataset.q;
      var picked = save.quiz[qi];
      q.querySelectorAll('button').forEach(function (b) {
        var ai = +b.dataset.a;
        if (picked != null) {
          b.disabled = true;
          if (ai === qAnswer(qi)) b.classList.add('ok');
          else if (ai === picked) b.classList.add('no');
        }
        b.onclick = function () {
          if (save.quiz[qi] != null) return;
          save.quiz[qi] = ai;
          persist();
          sfx(ai === 0 ? 'chime' : 'bad');
          q.querySelectorAll('button').forEach(function (x) {
            x.disabled = true;
            if (+x.dataset.a === qAnswer(qi)) x.classList.add('ok');
            else if (x === b) x.classList.add('no');
          });
          updateQuiz();
        };
      });
    });
    updateQuiz();
  }

  /* ---- Toolbar and wiring ---- */
  function wireToolbar() {
    var soundBtn = $('#arSound');
    if (soundBtn) soundBtn.onclick = function () {
      soundOn = !soundOn;
      soundBtn.setAttribute('aria-pressed', String(soundOn));
      soundBtn.innerHTML = soundOn ? '&#9834; Sound on' : '&#9834; Sound off';
      if (!soundOn) stopEra();
    };
    var themeBtn = document.querySelector('.themetog');
    if (themeBtn) themeBtn.addEventListener('click', function () {
      var root = document.documentElement;
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      if (window.TLP_THEME && TLP_THEME.set) TLP_THEME.set(next);
    });
    var start = $('#arBegin');
    if (start) start.onclick = function () { goTo(1); };
    var prev = $('#arPrev'), next = $('#arNext');
    if (prev) prev.onclick = function () { goTo(current - 1); };
    if (next) next.onclick = function () { goTo(current + 1); };
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(current - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(current + 1); }
    });
    var era = $('#arEraSound');
    if (era) era.onclick = playEra;
    var finish = $('#arFinish');
    if (finish) finish.onclick = function () {
      save.finished = true;
      award('card');
      persist();
      var note = $('#arFinishNote');
      if (note) note.textContent = save.capsule.length >= 6 ? 'Filed. Every artifact recovered - Edition 02 waits in the vault.' : 'Filed. Some artifacts are still missing - revisit the pages to recover them.';
      finish.disabled = true;
    };
    if (save.finished) {
      var f = $('#arFinish'), fn = $('#arFinishNote');
      if (f) f.disabled = true;
      if (fn) fn.textContent = 'Already filed. Edition 02 waits in the vault.';
    }
  }

  /* ---- Draggable page corner ---- */
  function wireCorner() {
    var corner = $('#arCorner');
    if (!corner) return;
    var drag = null;
    corner.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY };
      corner.classList.add('dragging');
      try { corner.setPointerCapture(e.pointerId); } catch (x) {}
    });
    corner.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = Math.min(0, e.clientX - drag.x), dy = Math.min(0, e.clientY - drag.y);
      corner.style.transform = 'translate(' + (dx / 3) + 'px,' + (dy / 3) + 'px)';
    });
    function up(e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag = null;
      corner.classList.remove('dragging');
      corner.style.transform = '';
      if (dx < -40 || dy < -40) goTo(current + 1);
    }
    corner.addEventListener('pointerup', up);
    corner.addEventListener('pointercancel', function () { drag = null; corner.classList.remove('dragging'); corner.style.transform = ''; });
    corner.addEventListener('click', function () { if (current < pageCount - 1) goTo(current + 1); });
  }

  /* ---- Arrange the events (built from this edition's timeline) ---- */
  function buildOrderActivity() {
    var list = document.querySelector('.ar-timeline');
    if (!list || document.getElementById('arOrder')) return;
    var items = Array.prototype.slice.call(list.querySelectorAll('li')).slice(0, 4).map(function (li) {
      return {
        y: (li.querySelector('b') || {}).textContent || '',
        t: (li.querySelector('span') || {}).textContent || ''
      };
    });
    if (items.length < 3) return;
    var shuffled = items.slice();
    for (var i = shuffled.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var tmp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = tmp; }
    if (shuffled.map(function (x) { return x.y; }).join('|') === items.map(function (x) { return x.y; }).join('|')) shuffled.reverse();
    var box = document.createElement('div');
    box.className = 'ar-order-task';
    box.innerHTML = '<h3>Arrange the events</h3><p class="ar-task-hint">Oldest first. Drag a card, or use the arrows.</p>' +
      '<ol class="ar-order" id="arOrder">' + shuffled.map(function (x) {
        return '<li class="ar-order-item" draggable="true" data-y="' + x.y + '"><b>' + x.y + '</b><span>' + x.t + '</span><i class="ar-order-grip" aria-hidden="true">&#8942;&#8942;</i><span class="ar-order-btns"><button type="button" data-up aria-label="Move up">&#8593;</button><button type="button" data-down aria-label="Move down">&#8595;</button></span></li>';
      }).join('') + '</ol><div class="ar-order-foot"><button type="button" class="ar-btn" id="arOrderCheck">Check the order</button><span id="arOrderFb" aria-live="polite"></span></div>';
    list.parentNode.insertBefore(box, list);
    wireOrder(box, items);
  }

  function wireOrder(box, correct) {
    var list = box.querySelector('#arOrder');
    var drag = null;
    var feedback = function (text, ok) {
      var fb = box.querySelector('#arOrderFb');
      if (!fb) return;
      fb.textContent = text;
      fb.className = ok ? 'ok' : 'no';
    };
    list.addEventListener('click', function (e) {
      var b = e.target.closest('[data-up],[data-down]');
      if (!b) return;
      var li = b.closest('.ar-order-item');
      if (b.hasAttribute('data-up') && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
      else if (b.hasAttribute('data-down') && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
      sfx('tick');
    });
    list.addEventListener('dragstart', function (e) {
      var li = e.target.closest('.ar-order-item');
      if (!li) return;
      drag = li;
      li.classList.add('dragging');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', li.dataset.y); } catch (x) {}
    });
    list.addEventListener('dragover', function (e) {
      if (!drag) return;
      e.preventDefault();
      var over = e.target.closest('.ar-order-item');
      if (!over || over === drag) return;
      var r = over.getBoundingClientRect();
      list.insertBefore(drag, (e.clientY - r.top) > r.height / 2 ? over.nextElementSibling : over);
    });
    list.addEventListener('dragend', function () { if (drag) drag.classList.remove('dragging'); drag = null; });
    var check = box.querySelector('#arOrderCheck');
    if (check) check.onclick = function () {
      var now = Array.prototype.slice.call(list.querySelectorAll('.ar-order-item')).map(function (li) { return li.dataset.y; });
      var want = correct.map(function (x) { return x.y; });
      var ok = now.join('|') === want.join('|');
      feedback(ok ? 'Perfect order - the archive is restored.' : 'Not quite. Check the years and try again.', ok);
      if (ok) { sfx('chime'); box.classList.add('solved'); save.order = true; persist(); }
    };
    if (save.order) {
      correct.forEach(function (x) {
        var li = list.querySelector('[data-y="' + x.y + '"]');
        if (li) list.appendChild(li);
      });
      box.classList.add('solved');
      feedback('Already restored.', true);
    }
  }

  wireLens();
  wireClip();
  wireGaps();
  wireQuiz();
  wireToolbar();
  wireCorner();
  buildOrderActivity();
  renderCapsule();
  goTo(current, true);
  window.addEventListener('resize', function () { var p = document.querySelector('.ar-cover-photo'); if (p && p._recenter) p._recenter(); });
})();
