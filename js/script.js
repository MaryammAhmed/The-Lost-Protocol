/*
 * Module: Home Page Controller
 * Powers index.html with the canvas rain effect, skippable intro sequence,
 * glitch title triggers, hash routing for the About view, PWA install tips,
 * the live player tally, Today summary card, and offline feedback queue.
 */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
/*
 * Home page controller. * * The page is mostly atmosphere: a mood hue system that recolours the whole * site through the CSS custom property h, a code rain canvas, pointer * effects, and scroll reveals. On top of that sit the functional pieces: the * intro sequence, a tiny hash router, the today card backed by saved progress, * the install prompt, and the feedback modal (which posts to a Google Apps * Script endpoint and queues failures locally). */

/* ==== Mood / appearance state ==== */
// Each mood is a name plus a hue in degrees. The hue drives every accent colour.
const MOODS = [["Ocean", 200], ["Dusk", 265], ["Rose", 340], ["Amber", 32], ["Moss", 145]];
let hue = 200;
let auto = true;
let saved = null;

// Restore the previously chosen mood. Storage can throw in private browsing,
// so a failed read simply falls back to the drifting "auto" mode.
try {
    saved = localStorage.getItem('tlp-mood');
} catch (e) {
}

if (saved && saved !== 'auto') {
    auto = false;
    hue = +saved;
}

// Applies a hue to the document and keeps the module level value in sync.
// Everything visual reads h, so one write repaints the theme.
const setHue = h => {
    hue = h;
    root.style.setProperty('--h', h.toFixed(1));
};

$('#themes').insertAdjacentHTML('beforeend', MOODS.map(([n, h]) => `<button class="sw" data-v="${h}" title="${n}" aria-label="${n}" style="background:hsl(${h} 75% 58%)"></button>`).join('') + '<button class="sw auto" data-v="auto" title="Drift between moods" aria-label="Drift between moods"></button>');

// Reflects the current selection on the swatch buttons: in auto mode only the
// "drift" swatch is active, otherwise the matching hue swatch is highlighted.
function mark() {
    $$('.sw').forEach(s => s.classList.toggle('on', auto ? s.dataset.v === 'auto' : s.dataset.v == String(hue)));
}

let tw;
let tweening = false;

// Animates the hue to a target over 700ms. The delta is wrapped into the
// shortest arc ( 180..180) so a jump from 340 to 20 does not spin the long way
// round the colour wheel; the cubic ease out makes the change feel soft.
function goHue(t) {
    cancelAnimationFrame(tw);
    tweening = true;
    const s0 = hue;
    const d = ((t - s0 + 540) % 360) - 180;
    const t0 = performance.now();
    (function f(n) {
        const k = Math.min(1, (n - t0) / 700);
        const e = 1 - Math.pow(1 - k, 3);
        setHue((s0 + d * e + 360) % 360);
        if (k < 1) {
            tw = requestAnimationFrame(f);
        } else {
            tweening = false;
        }
    })(t0);
}

// Wire each swatch: pick a random drift target for auto, otherwise go to the
// swatch's hue, persist the choice, and refresh the active indicator.
$$('.sw').forEach(s => s.onclick = () => {
    const v = s.dataset.v;
    auto = v === 'auto';
    goHue(auto ? (hue + 90 + Math.random() * 120) % 360 : +v);
    try {
        localStorage.setItem('tlp-mood', v);
    } catch (e) {
    }
    mark();
});

setHue(hue);
mark();

// Slow automatic colour drift. 50ms ticks with a 0.6 degree step give a calm,
// continuous shift without touching layout; disabled for reduced motion or
// while a manual tween is already running.
setInterval(() => {
    if (auto && !still && !tweening) {
        setHue((hue + .6) % 360);
    }
}, 50);

/* ==== Code rain canvas ==== */
// One falling character per column. Columns remember their vertical position
// in font size units; the background colour is sampled periodically so the
// rain blends with whichever theme is active.
const cv = $('#rain');
const cx = cv.getContext('2d');
const GL = '01{}[]<>/=+;()#$%&LOGIC';
const fs = 16;
let cols = [];
let mx = -999;
let bgt = 0;
let bgm = [8, 12, 16];







// Resizes the canvas to the viewport and rebuilds the column array. A random
// starting height staggers the drops instead of releasing them in one row.
function fit() {
    cv.width = innerWidth;
    cv.height = innerHeight;
    cols = Array.from({ length: Math.ceil(cv.width / fs) }, () => Math.random() * cv.height / fs);
}

addEventListener('resize', fit);
addEventListener('pointermove', e => mx = e.clientX);
fit();

// Draws one rain frame. A translucent fill fades the previous frame to create
// trails, then each column prints a glyph tinted by hue and proximity to the
// pointer (the "near" value brightens characters around the cursor).
function rain() {
    if (document.hidden || document.body.classList.contains('calm')) {
        return;
    }
    const nw = performance.now();
    if (nw - bgt > 400) {
        bgt = nw;
        bgm = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || [8, 12, 16];
    }
    const m = bgm;
    const light = (+m[0] + +m[1] + +m[2]) > 400;
    cx.fillStyle = `rgba(${m[0]},${m[1]},${m[2]},.13)`;
    cx.fillRect(0, 0, cv.width, cv.height);
    cx.font = fs + 'px monospace';
    cols.forEach((y, i) => {
        const x = i * fs;
        const near = Math.max(0, 1 - Math.abs(x - mx) / 160);
        cx.fillStyle = `hsl(${hue + (i % 9) * 7} 85% ${(light ? 36 : 60) + near * (light ? -12 : 18)}%)`;
        cx.fillText(GL[Math.random() * GL.length | 0], x, y * fs);
        cols[i] = y * fs > cv.height && Math.random() > .975 ? 0 : y + .45 + near * .5;
    });
}

// Frame throttle at roughly 20fps: the rain is decorative, so skipping frames
// keeps the canvas cheap on low powered devices while requestAnimationFrame
// still pauses automatically in background tabs.
let rl = 0;

// Handle loop logic.
function loop(t) {
    if (t - rl > 50) {
        rl = t;
        rain();
    }
    requestAnimationFrame(loop);
}

if (!still) {
    requestAnimationFrame(loop);
}

let lastG = 0;
let lastB = 0;

// Spawns a single short lived glyph that flies outward and fades. Used for the
// cursor trail and the click burst; the element removes itself on finish.
function glyph(x, y, dx, dy, dur) {
    const g = document.createElement('span');
    g.className = 'glyph';
    g.textContent = GL[Math.random() * GL.length | 0];
    g.style.cssText = `left:${x}px;top:${y}px`;
    document.body.appendChild(g);
    g.animate([{ transform: 'translate(0,0) scale(1)', opacity: .95 }, { transform: `translate(${dx}px,${dy}px) scale(.4) rotate(${dx}deg)`, opacity: 0 }], { duration: dur, easing: 'ease-out' }).onfinish = () => g.remove();
}

/* ==== Pointer and scroll effects ==== */
// Pointer move does three jobs: it feeds parallax ( px/ py), emits a sparse
// glyph trail for mouse users, and tilts nearby buttons by storing a small
// offset ( bx/ by) that CSS reads. Timestamps gate the work so a high rate
// pointer does not flood the main thread.
addEventListener('pointermove', e => {
    if (still || document.body.classList.contains('calm')) {
        return;
    }
    root.style.setProperty('--px', (e.clientX / innerWidth * 2 - 1).toFixed(3));
    root.style.setProperty('--py', (e.clientY / innerHeight * 2 - 1).toFixed(3));
    const n = performance.now();
    if (n - lastG > 45 && e.pointerType === 'mouse') {
        lastG = n;
        glyph(e.clientX + 8, e.clientY + 8, (Math.random() - .5) * 30, 28 + Math.random() * 30, 800);
    }
    if (n - lastB > 30) {
        lastB = n;
        $$('.btn').forEach(b => {
            const r = b.getBoundingClientRect();
            const dx = e.clientX - (r.left + r.width / 2);
            const dy = e.clientY - (r.top + r.height / 2);
            if (Math.abs(dx) < r.width / 2 + 90 && Math.abs(dy) < r.height / 2 + 90) {
                b.style.setProperty('--bx', dx * .18 + 'px');
                b.style.setProperty('--by', dy * .3 + 'px');
            } else {
                b.style.setProperty('--bx', '0px');
                b.style.setProperty('--by', '0px');
            }
        });
    }
});

// Click anywhere (except on interactive controls) for a nine glyph radial
// burst. Angles are spread by 9 and jittered so the pattern never looks canned.
addEventListener('pointerdown', e => {
    if (still || document.body.classList.contains('calm') || e.target.closest('.btn,.sw')) {
        return;
    }
    for (let i = 0; i < 9; i++) {
        const a = i / 9 * 6.28 + Math.random() * .5;
        const d = 50 + Math.random() * 60;
        glyph(e.clientX, e.clientY, Math.cos(a) * d, Math.sin(a) * d, 700);
    }
});

// Reading progress bar: percentage of the scrollable height that has passed.
// Guard against a non scrolling page (h <= 0) to avoid division by zero.
addEventListener('scroll', () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    $('#prog').style.width = (h > 0 ? scrollY / h * 100 : 0) + '%';
}, { passive: true });

// Splits text into per character spans so CSS can animate each letter. Words
// are wrapped first (preserving spaces) and the original string is kept in
// aria label, while the generated spans are hidden from assistive tech.
function split(el) {
    el.setAttribute('aria-label', el.textContent);
    const walk = n => [...n.childNodes].forEach(c => {
        if (c.nodeType === 3) {
            const f = document.createDocumentFragment();
            c.textContent.split(' ').forEach((w, i, a) => {
                if (w) {
                    const ws = document.createElement('span');
                    ws.className = 'w';
                    ws.setAttribute('aria-hidden', 'true');
                    [...w].forEach(ch => {
                        const l = document.createElement('span');
                        l.className = 'lt';
                        l.textContent = ch;
                        ws.append(l);
                    });
                    f.append(ws);
                }
                if (i < a.length - 1) {
                    f.append(' ');
                }
            });
            c.replaceWith(f);
        } else {
            walk(c);
        }
    });
    walk(el);
}

// Reveal on scroll observer: adds .in once, stops observing, and clears the
// stagger delay afterwards so later transitions are not delayed.
const rio = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) {
        e.target.classList.add('in');
        rio.unobserve(e.target);
        setTimeout(() => e.target.style.transitionDelay = '', 1400);
    }
}), { threshold: .15 });

// Tags fact rows and labels for staggered reveal; i % 4 creates a repeating
// four step cascade rather than a single long delay.
function reveals(c) {
    $$('.facts,.label', c).forEach((el, i) => {
        el.classList.add('rv');
        el.style.transitionDelay = (i % 4) * .1 + 's';
        rio.observe(el);
    });
}

split($('.hero h1'));
reveals($('#home'));

/* ==== Intro sequence ==== */
// Build the animated title one span per character. The non breaking space keeps
// the gap visible, and every span is pre paused until the curtain opens.
const ttl = $('#ttl');

"The Lost Protocol".split('').forEach((c, i) => {
    const s = document.createElement('span');
    s.textContent = c === ' ' ? '\u00a0' : c;
    s.style.animationDelay = (.2 + i * .05) + 's';
    s.style.animationPlayState = 'paused';
    ttl.appendChild(s);
});

// Second stage of the intro: reveal the tagline and start the title letters.
// 5300ms lines up with the CSS timeline of the first stage.
let t1 = setTimeout(() => {
    $('#intro').classList.add('two');
    $$('#ttl span').forEach(s => s.style.animationPlayState = 'running');
}, 5300);

// Dismisses the intro for this browser and remembers it. The 1s delay matches
// the fade out animation before the overlay is removed from the DOM.
function leave() {
    clearTimeout(t1);
    try {
        localStorage.setItem('tlp-seen', '1');
    } catch (e) {
    }
    $('#intro').classList.add('out');
    setTimeout(() => $('#intro')?.remove(), 1000);
}

$('#enter').onclick = leave;
$('#skip').onclick = leave;

// Returning visitors skip the intro entirely so the home page is immediate.
try {
    if (localStorage.getItem('tlp-seen')) {
        clearTimeout(t1);
        $('#intro').remove();
    }
} catch (e) {
}

// "Replay intro" clears the flag and reloads rather than trying to rebuild the
// staged animation state in place.
$('#replay').onclick = e => {
    e.preventDefault();
    try {
        localStorage.removeItem('tlp-seen');
    } catch (x) {
    }
    location.reload();
};


/* ==== Effects toggle ==== */
// Mirror the shared FX preference onto this page. TLP is optional (other pages
// load it), so guard before touching it.
function fxSet() {
    if (window.TLP) { TLP.FX.apply(); }
}

$('#fx').onclick = () => {
    if (window.TLP) { TLP.FX.set(!TLP.FX.get()); }
};

fxSet();







/* ==== Install prompt ==== */
// Browsers differ here: Chrome/Edge fire beforeinstallprompt, while iOS has no
// programmatic install, so iPhone/iPad users get a manual "how to" tip.
const installBtn = $('#install');
const installTip = $('#installTip');
const alreadyInstalled = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iosDevice = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installEvent = null;
let installTipTimer = 0;

// Shows the iOS instructions and auto hides them after a while; repeated taps
// reset the timer instead of stacking timeouts.
function showInstallTip() {
    installTip.hidden = false;
    clearTimeout(installTipTimer);
    installTipTimer = setTimeout(() => {
        installTip.hidden = true;
    }, 6000);
}

if (installBtn && !alreadyInstalled) {
    if (iosDevice) {
        installBtn.hidden = false;
        installBtn.addEventListener('click', showInstallTip);
        installTip.addEventListener('click', () => {
            installTip.hidden = true;
        });
    } else {
        addEventListener('beforeinstallprompt', e => {
            e.preventDefault();
            installEvent = e;
            installBtn.hidden = false;
        });
        installBtn.addEventListener('click', async () => {
            if (!installEvent) {
                return;
            }
            installEvent.prompt();
            await installEvent.userChoice;
            installEvent = null;
            installBtn.hidden = true;
        });
        addEventListener('appinstalled', () => {
            installEvent = null;
            installBtn.hidden = true;
        });
    }
}
/* ==== About page data ==== */
// Author profile used by the #/about route. Kept inline because the page is a
// single static document with no build step.
const ME={photo:"assets/Screenshot_20261013_112542.jpg",name:"Joumana Amir Eldeeb",lines:[
"I'm Joumana, a final-year student at the Faculty of Computer Studies. The Lost Protocol is my final-year project, supervised by Dr. Ramadan Babers.",
"I picked this idea because programming can feel abstract when you are just starting out. Loops, variables and logic are much easier to understand when you can watch a little robot do exactly what your code says.",
"I built The Lost Protocol as a web game so anyone can play it in a browser with nothing to install. It has five sections, twenty chapters and five guardians to defeat, plus optional Bonus sections: four Mastery missions and a sixth guardian.",
"If you are new to coding, I hope this makes it feel a lot less scary. Thanks for stopping by."]};
// Renders the animated about view into #aboutme and wires the portrait picker.
// A chosen photo is downscaled to at most 900px and stored as a JPEG data URL
// so it survives reloads without needing a server.
function meView(){
const el=$('#aboutme');
el.innerHTML=`<div class="au-scene">
  <div class="au-bg" aria-hidden="true"></div>
  <div class="au-glow" aria-hidden="true"><i></i><i></i><i></i></div>
  <div class="wrap au-wrap">
    <article class="au-card">
      <div class="au-hero">
        <figure class="au-photo">
          <label class="photo empty" id="ph" tabindex="0" aria-label="Add your picture">
            <img id="phimg" alt="Portrait of ${ME.name}" hidden>
            <span id="phtxt">Click to add your picture<small>JPG or PNG</small></span>
            <input id="phin" type="file" accept="image/*" hidden>
          </label>
        </figure>
        <div class="au-hero-copy">
          <span class="au-kick">about me</span>
          <h1 class="au-title am-title" aria-label="Hi, I'm Joumana"><span class="au-word" style="--i:0">Hi,</span> <span class="au-word" style="--i:1">I'm</span> <span class="au-word au-word-accent" style="--i:2">Joumana</span></h1>
          <p class="au-team">Final-year project &middot; The Lost Protocol</p>
        </div>
      </div>
      <div class="au-copy">${ME.lines.map((t,i)=>`<p style="--i:${i}">${t}</p>`).join('')}</div>
      <div class="au-foot"><span class="au-heart" aria-hidden="true">&#9829;</span> Supervised by Dr. Ramadan Babers &middot; Faculty of Computer Studies</div>
      <a class="au-back" href="#/"><span class="au-back-ico" aria-hidden="true">&#8592;</span><span>Back to the game</span></a>
    </article>
  </div>
</div>`;
const img=$('#phimg'),txt=$('#phtxt');
const show=src=>{img.onerror=()=>{img.hidden=true;txt.hidden=false;$('#ph').classList.add('empty')};img.src=src;img.hidden=false;txt.hidden=true;$('#ph').classList.remove('empty')};
let saved='';try{saved=localStorage.getItem('tlp-photo')||''}catch(e){}
if(ME.photo||saved)show(ME.photo||saved);
$('#ph').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('#phin').click()}});
$('#phin').onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();
r.onload=()=>{const im=new Image();im.onload=()=>{const m=Math.min(1,900/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*m);c.height=Math.round(im.height*m);c.getContext('2d').drawImage(im,0,0,c.width,c.height);const d=c.toDataURL('image/jpeg',.85);show(d);try{localStorage.setItem('tlp-photo',d)}catch(x){}};im.src=r.result};
r.readAsDataURL(f)}}








function route() {
    const ab = location.hash.replace('#/', '') === 'about';
    $('#home').hidden = ab;
    $('#aboutme').hidden = !ab;
    document.title = ab ? 'The Lost Protocol · About us' : 'The Lost Protocol';
    if (ab) {
        usView();
    }
    const abLink = $('#navAbout');
    if (abLink) {
        abLink.classList.toggle('on', ab);
    }
    scrollTo({ top: 0, behavior: 'auto' });
}

addEventListener('hashchange', route);
route();


// Random ambient glitch: briefly adds .on to glitch elements and occasionally
// zaps the whole body. Reschedules itself with a 3.5 to 8.5s random interval.
function glitchTick() {
    if (!document.body.classList.contains('calm') && !still && !document.hidden) {
        $$('.glitch').forEach(g => {
            g.classList.add('on');
            setTimeout(() => g.classList.remove('on'), 380);
        });
        if (Math.random() < .35) {
            document.body.classList.add('zap');
            setTimeout(() => document.body.classList.remove('zap'), 240);
        }
    }
    setTimeout(glitchTick, 3500 + Math.random() * 5000);
}

setTimeout(glitchTick, 1800);

/* ==== Player tally ==== */
// Optional remote count from the Apps Script sheet. When empty, only the local
// tlp players map is used, so the page still works fully offline.
const TALLY_URL = 'https://script.google.com/macros/s/AKfycbwvRM3L2nG52o5t1Rfzu0qFn1zKEN3JZTFTVHHt9ehh3eyla89hO9wR2Wp_WpmEVs3t/exec';
let remoteT = null;

// Counts locally stored players by difficulty, then overlays the remote total
// when it is available. Pluralisation is handled inline to avoid extra strings.
function renderTally() {
    const el = $('#tally');
    if (!el) return;
    let P = {};
    try {
        P = JSON.parse(localStorage.getItem('tlp-players') || '{}');
    } catch (e) {}
    const c = { beg: 0, int: 0, pro: 0 };
    Object.values(P).forEach(v => { if (c[v] !== undefined) c[v]++; });
    if (remoteT) Object.assign(c, remoteT);
    el.innerHTML = (c.beg + c.int + c.pro) ?
        `Players so far: <b>${c.beg}</b> beginner${c.beg === 1 ? '' : 's'} · <b>${c.int}</b> intermediate · <b>${c.pro}</b> professional${c.pro === 1 ? '' : 's'}` :
        'No players yet. Pick a level in the game and be the first.';
}

renderTally();

if (TALLY_URL) {
    fetch(TALLY_URL).then(r => r.json()).then(t => {
        if (t && typeof t.beg === 'number') {
            remoteT = t;
            renderTally();
        }
    }).catch(() => {});
}

/* ==== Feedback modal ==== */
// In memory draft of the feedback form. Star rating is 0 to 5; tags are the chip
// labels currently switched on.
const FB = { rating: 0, tags: [] };






// Opens a clean form every time and focuses the message box after the modal is
// visible (the short delay lets the browser finish layout).
function openFb() {
    $('#fb').hidden = false;
    $('#fbform').hidden = false;
    $('#fbok').hidden = true;
    $('#fbnote').textContent = '';
    setTimeout(() => $('#fbmsg').focus(), 60);
}

// Handle close fb logic.
function closeFb() {
    $('#fb').hidden = true;
}

// Reads the offline feedback queue. Corrupt or missing data yields an empty
// list so one bad write cannot permanently block submissions.
function fbQueue() {
    try {
        return JSON.parse(localStorage.getItem('tlp-fb-queue') || '[]');
    } catch (e) {
        return [];
    }
}

// Posts one feedback record as text/plain to avoid a CORS preflight, then
// validates the JSON reply. Errors are rethrown with human readable guidance
// because the common failures are a wrong deployment URL or access setting.
function fbPost(p) {
    return fetch(TALLY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(p)
    }).then(r => r.text()).then(t => {
        let r;
        try {
            r = JSON.parse(t);
        } catch (e) {
            throw new Error('The link did not answer like the sheet script. Check that it ends with /exec and that access is set to Anyone.');
        }
        if (!r || r.error) throw new Error('The script replied "' + (r && r.error) + '". The deployed script may be an older version: choose Deploy, Manage deployments, edit, New version.');
        return r;
    });
}

// Best effort retry of queued feedback on page load. The queue is cleared first
// and failed items are appended again, so a retry can never duplicate an item
// that already succeeded.
function fbFlush() {
    if (!TALLY_URL) return;
    const q = fbQueue();
    if (!q.length) return;
    try {
        localStorage.setItem('tlp-fb-queue', '[]');
    } catch (e) {}
    q.forEach(p => fbPost(p).catch(() => {
        try {
            localStorage.setItem('tlp-fb-queue', JSON.stringify(fbQueue().concat([p])));
        } catch (e) {}
    }));
}

// Validates and submits the feedback form. Guards: honeypot, empty content,
// and a 20s cooldown per device. If the endpoint is missing or unreachable the
// payload is queued locally and the user still sees a success state.
function fbSubmit(e) {
    e.preventDefault();
    if ($('#fbhp').value) return;
    const msg = $('#fbmsg').value.trim();
    if (!FB.rating && msg.length < 3) {
        $('#fbnote').textContent = 'Please pick a star rating or write a few words.';
        return;
    }
    let last = 0;
    try {
        last = +localStorage.getItem('tlp-fb-last') || 0;
    } catch (err) {}
    if (Date.now() - last < 20000) {
        $('#fbnote').textContent = 'You just sent one. Please wait a moment before sending another.';
        return;
    }
    let level = '';
    try {
        level = localStorage.getItem('tlp-diff') || '';
    } catch (err) {}
    const p = {
        type: 'feedback',
        rating: FB.rating,
        tags: FB.tags.join(', '),
        message: msg.slice(0, 800),
        name: $('#fbname').value.trim().slice(0, 40),
        ageGroup: ($('#fbage') ? $('#fbage').value : ''),
        level,
        page: 'home',
        time: new Date().toISOString()
    };
    const btn = $('#fbsend');
    btn.disabled = true;
    const done = text => {
        try {
            localStorage.setItem('tlp-fb-last', String(Date.now()));
        } catch (err) {}
        $('#fbokmsg').textContent = text;
        $('#fbform').hidden = true;
        $('#fbok').hidden = false;
        $('#fbf').reset();
        FB.rating = 0;
        FB.tags = [];
        $$('#fbstars button,#fbchips button').forEach(b => b.classList.remove('on'));
        btn.disabled = false;
    };
    if (!TALLY_URL) {
        try {
            localStorage.setItem('tlp-fb-queue', JSON.stringify(fbQueue().concat([p])));
        } catch (err) {}
        done('Saved on this device. It will be sent to the project sheet as soon as it is connected.');
        return;
    }
    fbPost(p).then(() => { if (window.TLP_AUTH && window.TLP_AUTH.saveFeedbackCopy) { window.TLP_AUTH.saveFeedbackCopy(p); } done('Your feedback was sent. Thank you for helping us improve.'); }).catch(err => {
        try {
            localStorage.setItem('tlp-fb-queue', JSON.stringify(fbQueue().concat([p])));
        } catch (e2) {}
        done('It was saved on this device and will be retried next time you open the site. Reason: ' + (err && err.message ? err.message : 'could not reach the link') + ' (if it says Failed to fetch, the link or its access setting is wrong).');
    });
}

$('#fbBtn').onclick = openFb;
$('#fbx').onclick = closeFb;
$('#fbBug').onclick = () => { closeFb(); if (window.TLP) { TLP.openBugReport('Home page'); } };
$('#fbdone').onclick = closeFb;
$('#fb').addEventListener('click', e => { if (e.target.id === 'fb') closeFb(); });
// Register global listener to keep UI state synchronized.
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#fb').hidden) closeFb(); });
$('#fbf').addEventListener('submit', fbSubmit);
$('#fbstars').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    FB.rating = +b.dataset.v;
    $$('#fbstars button').forEach(s => s.classList.toggle('on', +s.dataset.v <= FB.rating));
});
$('#fbchips').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    b.classList.toggle('on');
    FB.tags = $$('#fbchips button.on').map(x => x.textContent);
});
try {
  const report = JSON.parse(sessionStorage.getItem('tlp-feedback-prefill') || 'null');
  if (report && report.message) {
    $('#fbmsg').value = String(report.message).slice(0, 800);
    FB.tags = ['Friend safety'];
    sessionStorage.removeItem('tlp-feedback-prefill');
    openFb();
  }
} catch (e) {}
fbFlush();








/* ==== Today card / home progress ==== */
// Local date key in YYYY M D form. Deliberately not zero padded so it matches
// keys written by other pages and older saves.
function dayStamp() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

// Reads a saved value through the auth layer's per learner key so the home page
// shows the active learner's data rather than a shared guest bucket.
function savedProgressItem(item) {
    try {
        if (!window.TLP_AUTH || !TLP_AUTH.getActiveSaveKey) return null;
        return localStorage.getItem(TLP_AUTH.getActiveSaveKey(item));
    } catch (e) {
        return null;
    }
}

// Fills the "Today" card: learner name, streak status, daily goal counts and
// the continue/start label. Parents do not see the card. Every external module
// (auth, streak, storage) is optional, so each read is guarded or defaulted.
async function renderToday() {
    const card = $('#today');
    if (!card) return;
    let user = null;
    let learner = null;
    try {
        if (window.TLP_AUTH) {
            await TLP_AUTH.init();
            user = TLP_AUTH.getCurrentUser();
            learner = TLP_AUTH.getActiveLearner();


            const np = document.getElementById('navParent');
            if (np) {
                const staff = (TLP_AUTH.isCurrentUserStaff && TLP_AUTH.isCurrentUserStaff()) ||
                              (TLP_AUTH.isCurrentUserAdmin && TLP_AUTH.isCurrentUserAdmin());
                np.hidden = !staff;
            }
        }
    } catch (e) {
    }

    if (user && user.role === 'parent') {
        card.hidden = true;
        return;
    }

    const who = $('#tcWho');
    who.textContent = learner && !learner.isGuest && learner.name
        ? 'for ' + String(learner.name).trim().split(' ')[0]
        : '';

    const streak = window.TLP_STREAK
        ? TLP_STREAK.get()
        : { count: 0, last: '', next: null, left: 0 };
    const today = window.TLP_STREAK ? TLP_STREAK.today() : dayStamp();
    $('#tcStreak').textContent = String(streak.count || 0);
    if (!streak.count) {
        $('#tcStreakNote').textContent = 'Your streak starts with one mission.';
    } else if (streak.last !== today) {
        $('#tcStreakNote').textContent = 'day streak · play today to keep it';
    } else if (streak.next) {
        $('#tcStreakNote').textContent = 'day streak · ' + streak.left + ' day' + (streak.left === 1 ? '' : 's') + ' to ' + streak.next.name;
    } else {
        $('#tcStreakNote').textContent = 'day streak · every milestone earned';
    }

    let daily = null;
    try {
        daily = JSON.parse(savedProgressItem('daily') || 'null');
    } catch (e) {
    }
    if (daily && daily.date === dayStamp() && Array.isArray(daily.ids)) {
        const goals = daily.goals || {};
        const claimed = daily.claimed || [];
        const done = daily.ids.filter((id) => (daily.prog[id] || 0) >= (goals[id] || Infinity)).length;
        const ready = daily.ids.filter((id) => claimed.indexOf(id) < 0 && (daily.prog[id] || 0) >= (goals[id] || Infinity)).length;
        if (!done) {
            $('#tcDaily').textContent = '3';
            $('#tcDailyNote').textContent = 'daily goals today';
        } else {
            $('#tcDaily').textContent = done + '/3';
            $('#tcDailyNote').textContent = ready
                ? ready + ' reward' + (ready === 1 ? '' : 's') + ' ready to claim'
                : claimed.length >= 3 ? 'all daily goals complete' : 'daily goals done';
        }
    } else {
        $('#tcDaily').textContent = '3';
        $('#tcDailyNote').textContent = 'daily goals waiting today';
    }

    let started = false;
    try {
        const progress = JSON.parse(savedProgressItem('prog') || 'null');
        started = !!(progress && Object.keys(progress).length);
    } catch (e) {
    }
    $('#tcGoLabel').textContent = started ? 'Continue' : 'Start the first mission';
    card.hidden = false;
}

renderToday();






// Shows the word of the day once per calendar day. The localStorage check is
// intentionally loose: if storage is unavailable the widget simply renders.
function renderHomeWotd() {
    var el = document.getElementById('home-wotd');
    if (!el || !window.TLP_WOTD) return;
    try {
        if (localStorage.getItem('tlp-wotd-seen') === new Date().toDateString()) return;
    } catch (e) {}
    el.style.marginTop = '12px';
    TLP_WOTD.render('#home-wotd');
}
renderHomeWotd();






// Paints a lightweight progress snapshot written by the game page. It only
// fills blank areas (who/streak) and appends a stats row, so it can never
// overwrite fresher data from renderToday().
function renderHomeProgress() {
    var snapshot = null;
    try { snapshot = JSON.parse(localStorage.getItem('tlp-home-snapshot') || 'null'); } catch (e) {}
    if (!snapshot) return;


    var who = document.getElementById('tcWho');
    if (who && snapshot.name && !who.textContent) {
        who.textContent = 'for ' + snapshot.name.split(' ')[0];
    }


    var card = document.getElementById('today');
    if (!card) return;
    card.hidden = false;


    var streakEl = document.getElementById('tcStreak');
    var streakNote = document.getElementById('tcStreakNote');
    if (streakEl && !parseInt(streakEl.textContent, 10) && snapshot.streak) {
        streakEl.textContent = String(snapshot.streak);
        if (streakNote) streakNote.textContent = 'day streak · keep it going today';
    }


    if (!document.getElementById('tc-progress')) {
        var statsEl = card.querySelector('.tc-stats');
        if (statsEl && (snapshot.stars || snapshot.done)) {
            var row = document.createElement('div');
            row.id = 'tc-progress';
            row.style.cssText = 'display:flex;gap:14px;padding:6px 14px 2px;font-size:13px;color:var(--mut,#aab)';
            row.innerHTML = '<span>· <b style="color:var(--fg,#f3efe8)">' + (snapshot.stars || 0) + '</b> stars total</span>' +
                '<span>· <b style="color:var(--fg,#f3efe8)">' + (snapshot.done || 0) + '</b> missions done</span>';
            statsEl.after(row);
        }
    }
}
renderHomeProgress();








// Escapes text before inserting it into innerHTML. Handles the five characters
// that can break out of element or attribute context.
function escH(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// Shows whether the visitor is a signed in learner or a guest, with the
// appropriate link. Only the first name is shown to keep the line compact.
function paintHomeWho() {
    var who = document.getElementById('homeWho');
    if (!who) return;
    var l = null;
    try { l = window.TLP_AUTH && TLP_AUTH.getActiveLearner ? TLP_AUTH.getActiveLearner() : null; } catch (e) {}
    var name = l && l.name ? String(l.name).trim() : '';
    var signed = l && !l.isGuest && name;
    who.innerHTML = signed
        ? 'Playing as <b>' + escH(name.split(' ')[0]) + '</b> · progress syncs to your account · <a href="auth.html">switch</a>'
        : 'Playing as <b>Guest</b> · progress stays on this device · <a href="auth.html">log in to sync</a>';
}
paintHomeWho();
// Mounts the optional lifeline widget once. The _lfMounted flag prevents a
// duplicate mount if this block runs again after a partial reload.
(function mountHomeLife() {
    var el = document.getElementById('homeLife');
    if (el && window.TLP_LIFE && !el._lfMounted) { el._lfMounted = true; TLP_LIFE.mount(el); }
})();


// Re run the card after the auth layer has painted the name, so the "for X"
// line and guest/signed in label are consistent on first load.
var _origRenderToday = renderToday;
renderToday = async function () { await _origRenderToday(); paintHomeWho(); };
renderToday();
