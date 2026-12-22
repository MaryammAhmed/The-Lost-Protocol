/*
 * Module: History Lab
 * An animated timeline of the internet and programming. Each era is styled
 * differently, carries a "meanwhile" pop-culture moment, and can be read aloud
 * (narration starts off). Unison Jr is a small companion you can teach, talk
 * to, or "call", always with on-screen subtitles.
 */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  var ERAS = [
    { id: 'origin', label: 'Origins', range: '1936-1958', title: 'The machine age' },
    { id: 'classic', label: 'Paper Years', range: '1969-1989', title: 'The paper years' },
    { id: 'web', label: 'The Web', range: '1991-1998', title: 'The dial-up years' },
    { id: 'mobile', label: 'Mobile', range: '2007-2009', title: 'The pocket years' },
    { id: 'ai', label: 'AI Era', range: '2022-now', title: 'The thinking years' }
  ];
  var ERA_BY_ID = {};
  ERAS.forEach(function (e) { ERA_BY_ID[e.id] = e; });

  // Hand-drawn SVG plates: one engraving per era, used as the draggable photo.
  var ERA_ART = {
    origin: 'assets/history/era-origin.svg',
    classic: 'assets/history/era-classic.svg',
    web: 'assets/history/era-web.svg',
    mobile: 'assets/history/era-mobile.svg',
    ai: 'assets/history/era-ai.svg'
  };
  // A line of fashion and the music people were dancing to in each era.
  var ERA_VIBE = {
    origin: { fashion: 'hats, sharp suits, high-waisted trousers and practical work coats', music: 'swing and big-band horns' },
    classic: { fashion: 'bell-bottoms, platform shoes and tie-dye - then punk leather', music: 'rock riffs and disco' },
    web: { fashion: 'flannel shirts, baggy jeans, chokers and tiny sunglasses', music: 'grunge and early techno' },
    mobile: { fashion: 'low-rise jeans, trucker hats, skinny scarves and flip phones', music: 'Y2K pop and ringtone hooks' },
    ai: { fashion: 'oversized hoodies, cargo pants, chunky sneakers and smart glasses', music: 'synthwave and hyperpop' }
  };

  var DATA = [
    { year: 1936, era: 'origin', tag: 'Foundations', title: 'The Turing machine', by: 'Alan Turing',
      text: 'Turing imagined a machine that reads symbols on a tape and follows simple rules. Every computer since is, in a deep sense, a Turing machine.',
      pop: 'Charlie Chaplin releases "Modern Times".' },
    { year: 1946, era: 'origin', tag: 'Hardware', title: 'ENIAC, the first electronic computer', by: 'J. Presper Eckert and John Mauchly',
      text: 'A room-sized machine with 18,000 vacuum tubes, programmed by rewiring and by six women mathematicians who wrote its first routines.',
      pop: '"It\'s a Wonderful Life" hits cinemas.' },
    { year: 1958, era: 'origin', tag: 'Hardware', title: 'The integrated circuit', by: 'Jack Kilby and Robert Noyce',
      text: 'Instead of wiring separate parts, engineers could etch a whole circuit onto one chip. That chip is the ancestor of every phone and laptop.',
      pop: 'Elvis Presley is inducted into the US Army.' },
    { year: 1969, era: 'classic', tag: 'Internet', title: 'ARPANET sends its first message', by: 'Charley Kline and Leonard Kleinrock',
      text: 'The first message was meant to be "LOGIN". The system crashed after "LO". Two letters were enough to start a network.',
      pop: 'Woodstock, the Moon landing and The Beatles\' "Abbey Road" - all in one year.' },
    { year: 1971, era: 'classic', tag: 'Internet', title: 'Email gets its @ sign', by: 'Ray Tomlinson',
      text: 'Tomlinson needed a way to separate a person from a machine, so he borrowed @ from the keyboard. We have used it ever since.',
      pop: 'Led Zeppelin IV, with "Stairway to Heaven", is released.' },
    { year: 1972, era: 'classic', tag: 'Languages', title: 'The C programming language', by: 'Dennis Ritchie',
      text: 'C was small, fast and portable. Operating systems, games and the languages you use today still stand on its shoulders.',
      pop: 'Pong arrives in arcades; David Bowie releases "Ziggy Stardust".' },
    { year: 1983, era: 'classic', tag: 'Internet', title: 'TCP/IP and the modern internet', by: 'Vint Cerf and Bob Kahn',
      text: 'On 1 January 1983 ARPANET switched to TCP/IP. Any network speaking it could join, which is why the internet is the internet.',
      pop: 'Michael Jackson\'s "Thriller" era begins; "Return of the Jedi" is in cinemas.' },
    { year: 1989, era: 'classic', tag: 'Web', title: 'A proposal for the World Wide Web', by: 'Tim Berners-Lee',
      text: 'At CERN he combined hyperlinks, HTTP, URLs and HTML into one idea: pages that point to other pages. His boss\'s note said "vague, but exciting".',
      pop: 'Nirvana releases "Bleach"; Taylor Swift is born in December.' },
    { year: 1991, era: 'web', tag: 'Languages', title: 'Python is released', by: 'Guido van Rossum',
      text: 'Python traded speed for readability, with indentation instead of braces. It became many people\'s first language - including ours at university.',
      pop: 'Nirvana\'s "Nevermind"; the very first website goes live at CERN.' },
    { year: 1995, era: 'web', tag: 'Languages', title: 'JavaScript is born', by: 'Brendan Eich',
      text: 'Eich wrote it in about ten days at Netscape. The web got a way to react to clicks, and every browser learned to run it.',
      pop: 'Oasis\'s "Wonderwall"; "Toy Story" is the first fully computer-animated film.' },
    { year: 1998, era: 'web', tag: 'Internet', title: 'Google is founded', by: 'Larry Page and Sergey Brin',
      text: 'They ranked pages by who linked to them, not by how often they said a keyword. Search stopped being a guessing game.',
      pop: 'The Backstreet Boys\' debut album; the "Titanic" soundtrack still dominates.' },
    { year: 2007, era: 'mobile', tag: 'Hardware', title: 'The iPhone puts the internet in a pocket', by: 'Steve Jobs and Apple',
      text: 'A touch screen, a real browser and no stylus. Within a few years every app had to work on a phone - including games like this one.',
      pop: 'Rihanna\'s "Umbrella"; Radiohead releases "In Rainbows" as pay-what-you-want.' },
    { year: 2009, era: 'mobile', tag: 'Internet', title: 'WhatsApp makes messaging simple', by: 'Jan Koum and Brian Acton',
      text: 'Two engineers wanted a tiny app that told friends how you were doing. Messaging became the internet\'s front door for billions.',
      pop: 'Lady Gaga\'s "Poker Face"; Beyoncé releases "Single Ladies".' },
    { year: 2022, era: 'ai', tag: 'AI', title: 'Generative AI assistants arrive', by: 'OpenAI and many other labs',
      text: 'Large language models started explaining code, writing hints and answering questions in plain language. The tutor in this game is one of them - with a strict programming-only rule.',
      pop: 'Beyoncé\'s "Renaissance"; Taylor Swift\'s "Midnights".' },
    { year: 2026, era: 'ai', tag: 'You are here', title: 'The Lost Protocol', by: 'Team The Divine Protocol - Joumana, Raghad and Maryam',
      text: 'A browser game with a bilingual robot tutor, seeded puzzles, a time-travel debugger and co-op modes. Built as a final-year project at the Faculty of Computer Studies.',
      pop: 'You are reading this now. That makes you part of the timeline too.' }
  ];

  var state = { era: 'all', sound: true, narrate: false };
  var current = DATA.slice();

  /* ---- Sound effects (tiny Web Audio synth) ---- */
  var ac = null;
  function sound(kind) {
    if (!state.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var t = ac.currentTime;
      var cfg = { click: [520, .06, 'triangle', .05], paper: [200, .2, 'sawtooth', .03], chime: [784, .3, 'sine', .06], ring: [880, .28, 'square', .045], connect: [523, .4, 'sine', .06] }[kind] || [440, .1, 'sine', .04];
      var o = ac.createOscillator();
      var g = ac.createGain();
      o.type = cfg[2];
      o.frequency.setValueAtTime(cfg[0], t);
      if (kind === 'paper') o.frequency.exponentialRampToValueAtTime(90, t + .18);
      g.gain.setValueAtTime(cfg[3], t);
      g.gain.exponentialRampToValueAtTime(.0001, t + cfg[1]);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + cfg[1] + .02);
      if (kind === 'connect' || kind === 'chime') {
        var o2 = ac.createOscillator(), g2 = ac.createGain();
        o2.type = 'sine';
        o2.frequency.setValueAtTime(cfg[0] * 1.5, t + .1);
        g2.gain.setValueAtTime(.04, t + .1);
        g2.gain.exponentialRampToValueAtTime(.0001, t + .5);
        o2.connect(g2); g2.connect(ac.destination);
        o2.start(t + .1); o2.stop(t + .55);
      }
    } catch (e) {}
  }

  /* ---- Era music (original chord loops, no recordings) ---- */
  var music = { ctx: null, timer: null, era: null, step: 0 };
  var ERA_PATTERNS = {
    origin: { bpm: 150, scale: [261.63, 329.63, 392, 440, 523.25], bass: [130.81, 130.81, 174.61, 196], lead: [0, 2, 4, 2, 1, 3, 4, 2], leadWave: 'triangle', kick: [0, 4], snare: [], hat: [2, 6] },
    classic: { bpm: 140, scale: [196, 246.94, 293.66, 392, 493.88], bass: [98, 98, 110, 98], lead: [0, 0, 2, 2, 3, 3, 2, 2], leadWave: 'sawtooth', kick: [0, 3], snare: [4, 7], hat: [1, 3, 5, 7], power: true },
    web: { bpm: 132, scale: [220, 261.63, 329.63, 392, 440], bass: [110, 110, 110, 146.83], lead: [0, 0, 1, 1, 2, 2, 1, 1], leadWave: 'square', kick: [0, 2, 4, 6], snare: [4, 7], hat: [1, 3, 5, 7], power: true, fastHat: true },
    mobile: { bpm: 126, scale: [261.63, 329.63, 392, 523.25, 659.25], bass: [130.81, 130.81, 164.81, 196], lead: [0, 1, 2, 1, 3, 2, 4, 2], leadWave: 'sine', kick: [0, 2, 4, 6], snare: [2, 6], hat: [1, 3, 5, 7], clap: [2, 6] },
    ai: { bpm: 112, scale: [220, 277.18, 329.63, 440, 554.37], bass: [110, 110, 110, 164.81], lead: [0, 1, 2, 3, 4, 3, 2, 1], leadWave: 'sawtooth', kick: [0, 4], snare: [2, 6], hat: [0, 1, 2, 3, 4, 5, 6, 7] }
  };
  function stopEraMusic() {
    if (music.timer) { clearInterval(music.timer); music.timer = null; }
    if (music.ctx) { try { music.ctx.close(); } catch (e) {} }
    music.ctx = null; music.era = null; music.step = 0;
    $$('.era-sound').forEach(function (b) { b.classList.remove('on'); b.innerHTML = '&#9654; Era sound'; });
    $$('.he-era .eq').forEach(function (e) { e.remove(); });
  }
  function playEraMusic(era, btn) {
    if (music.era === era) { stopEraMusic(); return; }
    stopEraMusic();
    if (!state.sound) return;
    try {
      var ac = new (window.AudioContext || window.webkitAudioContext)();
      music.ctx = ac; music.era = era; music.step = 0;
      var pat = ERA_PATTERNS[era] || ERA_PATTERNS.web;
      var beat = 60 / pat.bpm / 2;
      var note = function (freq, dur, type, vol) {
        var t = ac.currentTime;
        var o = ac.createOscillator(), g = ac.createGain();
        o.type = type || pat.wave;
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(.0001, t);
        g.gain.exponentialRampToValueAtTime(vol || .05, t + .012);
        g.gain.exponentialRampToValueAtTime(.0001, t + dur);
        o.connect(g); g.connect(ac.destination);
        o.start(t); o.stop(t + dur + .02);
      };
      var hat = function (vol) {
        var len = Math.floor(ac.sampleRate * .06);
        var buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
        var src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
        src.buffer = buf; f.type = 'highpass'; f.frequency.value = 6500; g.gain.value = vol || .03;
        src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
      };
      var thump = function () {
        var t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(140, t);
        o.frequency.exponentialRampToValueAtTime(46, t + .16);
        g.gain.setValueAtTime(.09, t);
        g.gain.exponentialRampToValueAtTime(.0001, t + .2);
        o.connect(g); g.connect(ac.destination);
        o.start(t); o.stop(t + .22);
      };
      var snare = function () {
        var len = Math.floor(ac.sampleRate * .12);
        var buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
        var src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
        src.buffer = buf; f.type = 'bandpass'; f.frequency.value = 1800; g.gain.value = .04;
        src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
      };
      music.timer = setInterval(function () {
        if (!music.ctx) return;
        var s = music.step++ % 8;
        var i = pat.lead[s];
        note(pat.scale[i], beat * .85, pat.leadWave, .05);
        if (pat.power) note(pat.scale[i] * 1.5, beat * .8, 'sawtooth', .02);
        if (s % 2 === 0) note(pat.bass[(music.step >> 1) % pat.bass.length], beat * 1.5, 'triangle', .05);
        if (pat.kick.indexOf(s) >= 0) thump();
        if (pat.snare && pat.snare.indexOf(s) >= 0) snare();
        if (pat.hat.indexOf(s) >= 0) hat(pat.fastHat ? .02 : .032);
      }, beat * 1000);
      if (btn) { btn.classList.add('on'); btn.innerHTML = '&#9632; Stop the era'; }
      var eq = document.createElement('span');
      eq.className = 'eq'; eq.setAttribute('aria-hidden', 'true');
      eq.innerHTML = '<i></i><i></i><i></i><i></i>';
      if (btn && btn.parentNode) btn.parentNode.insertBefore(eq, btn.nextSibling);
    } catch (e) { stopEraMusic(); }
  }

  /* ---- Narration (off by default) ---- */
  function speak(text, pitch) {
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text || ''));
      u.rate = .98;
      u.pitch = pitch || 1;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function narrateEntry(it) {
    if (!it) return;
    speak(it.year + '. ' + it.title + '. ' + it.by + '. ' + it.text + ' Meanwhile: ' + it.pop);
  }

  /* ---- Timeline bar ---- */
  function renderBar() {
    var bar = $('#histBar');
    if (!bar) return;
    var segs = [{ id: 'all', label: 'All eras', range: '1936-now' }].concat(ERAS);
    segs.forEach(function (e) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'hbar-seg' + (state.era === e.id ? ' on' : '');
      b.dataset.era = e.id;
      b.innerHTML = '<b>' + esc(e.label) + '</b>' + esc(e.range);
      b.onclick = function () {
        state.era = e.id;
        $$('.hbar-seg').forEach(function (x) { x.classList.toggle('on', x === b); });
        moveFill();
        renderList();
        sound('click');
      };
      bar.appendChild(b);
    });
    requestAnimationFrame(moveFill);
    window.addEventListener('resize', moveFill);
  }

  function moveFill() {
    var bar = $('#histBar');
    var fill = $('#histFill');
    var on = bar && bar.querySelector('.hbar-seg.on');
    if (!bar || !fill || !on) return;
    fill.style.left = on.offsetLeft + 'px';
    fill.style.width = on.offsetWidth + 'px';
  }

  /* ---- Entries ---- */
  function renderList() {
    var list = $('#histList');
    if (!list) return;
    stopEraMusic();
    current = DATA.filter(function (it) { return state.era === 'all' || it.era === state.era; });
    var html = '';
    var lastEra = null;
    current.forEach(function (it, i) {
      if (it.era !== lastEra) {
        var e = ERA_BY_ID[it.era];
        var vibe = ERA_VIBE[it.era] || ERA_VIBE.ai;
        html += '<div class="he-era" data-era="' + it.era + '"><div class="he-era-top"><span>' + esc(e.range) + '</span><b>' + esc(e.title) + '</b></div>' +
          '<p class="he-vibe"><b>Then:</b> ' + esc(vibe.fashion) + '. <span>Music: ' + esc(vibe.music) + '.</span></p>' +
          '<button type="button" class="era-sound" data-era-sound="' + it.era + '">&#9654; Era sound</button></div>';
        lastEra = it.era;
      }
      html += card(it, i);
    });
    list.innerHTML = html;
    wireList();
  }

  function card(it, i) {
    var cls = { origin: 'era-paper', classic: 'era-paper', web: 'era-web', mobile: 'era-mag', ai: 'era-ai' }[it.era] || 'era-ai';
    var art = ERA_ART[it.era] || ERA_ART.ai;
    return '<article class="he ' + cls + '" data-id="' + i + '" style="--i:' + i + '">' +
      '<div class="he-top"><span class="he-year">' + it.year + '</span><span class="he-tag">' + esc(it.tag) + '</span>' +
      '<button class="he-listen" type="button" data-hear="' + i + '">&#9654; Listen</button></div>' +
      '<figure class="he-plate" aria-label="Era illustration. Drag the glass to inspect it.">' +
        '<div class="he-plate-img" style="background-image:url(' + art + ');background-position:' + ((i % 3) * 50) + '% 50%"></div>' +
        '<div class="he-lens" aria-hidden="true"></div>' +
        '<span class="he-plate-cap">Drag the glass</span>' +
      '</figure>' +
      '<h2 class="he-title">' + esc(it.title) + '</h2><p class="he-by">' + esc(it.by) + '</p>' +
      '<div class="he-body"><p class="he-text">' + esc(it.text) + '</p>' +
      '<aside class="he-meanwhile"><span>Meanwhile</span><b>' + esc(it.pop) + '</b></aside></div>' +
      '<div class="he-foot"><button class="he-teach" type="button" data-teach="' + i + '">Teach Unison Jr</button></div></article>';
  }

  // Lets the magnifying glass be dragged across a photo plate.
  function wirePlate(plate) {
    var lens = plate.querySelector('.he-lens');
    var artImg = plate.querySelector('.he-plate-img');
    if (!lens) return;
    if (artImg) lens.style.backgroundImage = artImg.style.backgroundImage;
    var drag = false;
    var move = function (e) {
      var r = plate.getBoundingClientRect();
      var x = Math.max(0, Math.min(r.width, e.clientX - r.left));
      var y = Math.max(0, Math.min(r.height, e.clientY - r.top));
      var lw = lens.offsetWidth, lh = lens.offsetHeight, zoom = 2.3;
      lens.style.left = (x - lw / 2) + 'px';
      lens.style.top = (y - lh / 2) + 'px';
      lens.style.backgroundSize = (r.width * zoom) + 'px ' + (r.height * zoom) + 'px';
      lens.style.backgroundPosition = (-(x * zoom - lw / 2)) + 'px ' + (-(y * zoom - lh / 2)) + 'px';
    };
    plate.addEventListener('pointerdown', function (e) {
      drag = true;
      plate.classList.add('grabbing');
      try { plate.setPointerCapture(e.pointerId); } catch (x) {}
      move(e);
    });
    plate.addEventListener('pointermove', function (e) { if (drag) move(e); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (k) {
      plate.addEventListener(k, function () { drag = false; plate.classList.remove('grabbing'); });
    });
    var r = plate.getBoundingClientRect();
    move({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    plate._recenter = function () {
      var rr = plate.getBoundingClientRect();
      move({ clientX: rr.left + rr.width / 2, clientY: rr.top + rr.height / 2 });
    };
  }

  function wireList() {
    $$('.he-listen').forEach(function (b) {
      b.onclick = function () { narrateEntry(current[+b.dataset.hear]); sound('click'); };
    });
    $$('.he-teach').forEach(function (b) {
      b.onclick = function () {
        var it = current[+b.dataset.teach];
        if (it) jrLearn(it.year + ': ' + it.title + ' - ' + it.text);
      };
    });
    $$('.he-plate').forEach(wirePlate);
    $$('.era-sound').forEach(function (b) {
      b.onclick = function () { playEraMusic(b.dataset.eraSound, b); };
    });
    $$('.he').forEach(function (el) {
      el.addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        sound('paper');
        if (state.narrate) narrateEntry(current[+el.dataset.id]);
      });
    });
  }

  /* ---- Unison Jr ---- */
  var JR = { memory: [] };
  try { JR.memory = JSON.parse(localStorage.getItem('tlp-jr-memory') || '[]'); } catch (e) {}
  if (!Array.isArray(JR.memory)) JR.memory = [];

  function jrSave() { try { localStorage.setItem('tlp-jr-memory', JSON.stringify(JR.memory.slice(0, 12))); } catch (e) {} }
  function jrSpeak(text) {
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text || ''));
      u.pitch = 1.45;
      u.rate = 1.04;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function jrSub(text, quiet) {
    var el = $('#jrSub');
    if (el) el.textContent = text;
    if (!quiet) jrSpeak(text);
  }
  function renderMemory() {
    var box = $('#jrMemory');
    if (!box) return;
    box.innerHTML = JR.memory.length
      ? JR.memory.map(function (m, i) {
          return '<span class="jr-mem"><span>' + esc(m) + '</span><button type="button" data-forget="' + i + '" aria-label="Forget this fact">&times;</button></span>';
        }).join('')
      : '<span class="jr-memory-empty">Nothing learned yet - teach me a fact!</span>';
    $$('#jrMemory [data-forget]').forEach(function (b) {
      b.onclick = function () {
        JR.memory.splice(+b.dataset.forget, 1);
        jrSave(); renderMemory();
        jrSub('Okay, I forgot that one.', true);
      };
    });
  }
  function openJr() {
    var panel = $('#jrPanel'), orb = $('#jrOrb');
    if (panel) panel.hidden = false;
    if (orb) orb.setAttribute('aria-expanded', 'true');
  }
  function closeJr() {
    var panel = $('#jrPanel'), orb = $('#jrOrb');
    if (panel) panel.hidden = true;
    if (orb) orb.setAttribute('aria-expanded', 'false');
  }
  function jrLearn(fact) {
    fact = String(fact || '').trim().slice(0, 180);
    if (!fact) return;
    JR.memory.unshift(fact);
    JR.memory = JR.memory.slice(0, 12);
    jrSave(); renderMemory(); openJr();
    jrSub('I learned: ' + fact);
    sound('chime');
  }
  function jrAnswer(text) {
    var t = String(text || '');
    if (/hello|hi|hey|salam/i.test(t)) return 'Hi! I am Unison Jr. Did you read a timeline entry today?';
    if (/what.*(remember|know|learn)/i.test(t)) return JR.memory.length ? 'I remember: ' + JR.memory.slice(0, 3).join(' / ') : 'Nothing yet! Teach me a fact and I will keep it.';
    if (/loop/i.test(t)) return 'A loop repeats things! I learned that in The Lost Protocol. Teach me one more fact about loops?';
    if (/who.*(made|built|invented)|when.*(made|built|invented)/i.test(t)) return 'Good question! Open a card on the timeline and press "Teach Unison Jr" - then I will know it too.';
    if (/\?$/.test(t)) return 'Hmm, I am a little student, not a full tutor yet. Teach me the answer and I will remember it.';
    return 'Interesting! Tell me one fact from it and I will remember: "teach me ..."';
  }

  function wireJr() {
    var orb = $('#jrOrb');
    if (orb) orb.onclick = function () {
      if ($('#jrPanel') && $('#jrPanel').hidden) { openJr(); sound('click'); }
      else closeJr();
    };
    if ($('#jrClose')) $('#jrClose').onclick = closeJr;
    var form = $('#jrForm');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('#jrInput');
      var v = input.value.trim();
      if (!v) return;
      input.value = '';
      if (/\?$/.test(v)) jrSub(jrAnswer(v));
      else jrLearn(v);
    });
    // Keeps one recognizer alive at a time, asks for the microphone first and
    // reports real errors instead of failing silently.
    function jrListen(onText) {
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { jrSub('I cannot hear you in this browser. Type below instead.', true); var box = $('#jrInput'); if (box) box.focus(); return; }
      if (JR.rec) { try { JR.rec.stop(); } catch (e) {} return; }
      var begin = function () {
        try {
          var rec = new SR();
          JR.rec = rec;
          rec.lang = (window.TLP_ARABIC && TLP_ARABIC.isActive && TLP_ARABIC.isActive()) ? 'ar-SA' : 'en-US';
          rec.continuous = false;
          rec.interimResults = true;
          rec.maxAlternatives = 1;
          var talked = false;
          jrSub('Listening... speak now.', true);
          sound('click');
          rec.onstart = function () { var b = $('#jrTalk'); if (b) b.classList.add('listening'); };
          rec.onresult = function (ev) {
            var finalText = '', interim = '';
            for (var i = ev.resultIndex; i < ev.results.length; i++) {
              var t = ev.results[i][0].transcript;
              if (ev.results[i].isFinal) finalText += t; else interim += t;
            }
            if (interim) jrSub('... ' + interim.trim(), true);
            if (finalText) {
              talked = true;
              var text = finalText.trim();
              jrSub('You said: ' + text, true);
              if (onText) onText(text);
              else if (/learn|remember|teach/i.test(text)) jrLearn(text.replace(/^teach me\s*/i, ''));
              else jrSub(jrAnswer(text));
            }
          };
          rec.onerror = function (ev) {
            var code = ev.error || '';
            jrSub(code === 'not-allowed' || code === 'service-not-allowed'
              ? 'Microphone permission is blocked. Allow it in the browser, or type below.'
              : code === 'no-speech'
                ? 'I did not hear any speech. Try again, a little closer to the microphone.'
                : code === 'audio-capture'
                  ? 'No microphone was found. Check your device settings.'
                  : code === 'network'
                    ? 'The speech service is offline. Type it instead.'
                    : 'I could not hear that (' + code + '). Try again or type it.', true);
          };
          rec.onend = function () {
            JR.rec = null;
            var b = $('#jrTalk'); if (b) b.classList.remove('listening');
            if (!talked) jrSub('I am still here - type it if the microphone will not cooperate.', true);
          };
          rec.start();
        } catch (e) { JR.rec = null; jrSub('Could not start listening. Type it instead.', true); }
      };
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          setTimeout(begin, 140);
        }).catch(function () {
          jrSub('Microphone permission is blocked. Allow it in the browser, or type below.', true);
        });
      } else begin();
    }
    if ($('#jrTalk')) $('#jrTalk').onclick = function () { jrListen(); };
    // Add a voice button to the call reply row on every edition.
    var callForm = $('#jrCallForm');
    if (callForm && !document.getElementById('jrCallTalk')) {
      var cm = document.createElement('button');
      cm.type = 'button'; cm.id = 'jrCallTalk'; cm.className = 'btn sm ghost';
      cm.innerHTML = '&#127908;'; cm.setAttribute('aria-label', 'Speak your reply');
      callForm.appendChild(cm);
    }
    if ($('#jrCallTalk')) $('#jrCallTalk').onclick = function () {
      jrListen(function (text) {
        var sub = $('#jrCallSub');
        if (sub) sub.textContent = 'You: ' + text;
        setTimeout(function () {
          var reply = jrAnswer(text);
          if (sub) sub.textContent = 'Unison Jr: ' + reply;
          jrSpeak(reply);
        }, 420);
      });
    };
    if ($('#jrCall')) $('#jrCall').onclick = startCall;
    if ($('#jrHangup')) $('#jrHangup').onclick = endCall;
    if ($('#jrCallForm')) $('#jrCallForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('#jrCallInput');
      var v = input.value.trim();
      if (!v) return;
      input.value = '';
      var sub = $('#jrCallSub');
      if (sub) sub.textContent = 'You: ' + v;
      setTimeout(function () {
        var reply = jrAnswer(v);
        if (sub) sub.textContent = 'Unison Jr: ' + reply;
        jrSpeak(reply);
      }, 420);
    });
  }

  var callRing = null;
  function startCall() {
    var ov = $('#jrCallOverlay');
    if (!ov) return;
    ov.hidden = false;
    ov.classList.add('ringing');
    $('#jrCallState').textContent = 'Ringing...';
    $('#jrCallSub').textContent = '';
    sound('ring');
    if (callRing) clearTimeout(callRing);
    callRing = setTimeout(function () { if (!ov.hidden) sound('ring'); }, 950);
    setTimeout(function () {
      if (ov.hidden) return;
      ov.classList.remove('ringing');
      $('#jrCallState').textContent = 'Connected';
      var hello = 'Hi! Unison Jr here. You reached me. What did you learn today?';
      $('#jrCallSub').textContent = hello;
      jrSpeak(hello);
      sound('connect');
    }, 2200);
  }
  function endCall() {
    var ov = $('#jrCallOverlay');
    if (ov) { ov.hidden = true; ov.classList.remove('ringing'); }
    if (callRing) { clearTimeout(callRing); callRing = null; }
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    sound('click');
  }

  /* ---- Toolbar wiring ---- */
  function wireToolbar() {
    var soundBtn = $('#soundBtn');
    if (soundBtn) soundBtn.onclick = function () {
      state.sound = !state.sound;
      soundBtn.setAttribute('aria-pressed', String(state.sound));
      soundBtn.innerHTML = state.sound ? '&#9834; Sound on' : '&#9834; Sound off';
      if (state.sound) sound('click');
      else stopEraMusic();
    };
    var narrBtn = $('#narrBtn');
    if (narrBtn) narrBtn.onclick = function () {
      state.narrate = !state.narrate;
      narrBtn.setAttribute('aria-pressed', String(state.narrate));
      narrBtn.innerHTML = state.narrate ? '&#9632; Narrate on' : '&#9654; Narrate off';
      if (!state.narrate && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
      sound('click');
    };
    var themeBtn = document.querySelector('.themetog');
    if (themeBtn) themeBtn.addEventListener('click', function () {
      var root = document.documentElement;
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      if (window.TLP_THEME && TLP_THEME.set) TLP_THEME.set(next);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && $('#jrCallOverlay') && !$('#jrCallOverlay').hidden) endCall();
    });
  }

  renderBar();
  renderList();
  renderMemory();
  wireJr();
  wireToolbar();
  window.addEventListener('resize', function () {
    $$('.he-plate').forEach(function (p) { if (p._recenter) p._recenter(); });
  });
})();
