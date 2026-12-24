/*
 * Module: 3D World, Character and Mission Stage
 * Draws the player's avatar as a live 3D character that watches the pointer,
 * reacts to clicks and explains the interface. It also draws the neon world
 * behind the page and mirrors the mission track as floating 3D platforms.
 * The mission engine is never modified from here: the stage only reads the
 * classes and CSS variables that pages/webgame.js already writes on #track.
 * Without WebGL nothing is replaced and the original 2D interface stays.
 */

import * as T from './vendor/three.module.min.js';

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const osCalm = matchMedia('(prefers-reduced-motion: reduce)');
const still = () => osCalm.matches || !!(window.TLP && TLP.FX && TLP.FX.get());
const arabic = () => !!(window.TLP_ARABIC && TLP_ARABIC.isActive());
const lerp = (a, b, k) => a + (b - a) * k;
const ease = k => 1 - Math.pow(1 - k, 3);
const pointer = { x: innerWidth / 2, y: innerHeight / 2 };

/* ---------- Colours ---------- */
// Theme colours use color-mix(), which three.js cannot parse, so the browser
// paints one pixel and the result is read back.
const px = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
function css(name) {
  const probe = document.createElement('i');
  probe.style.cssText = 'display:none;color:var(' + name + ')';
  document.body.appendChild(probe);
  px.clearRect(0, 0, 1, 1);
  px.fillStyle = getComputedStyle(probe).color;
  px.fillRect(0, 0, 1, 1);
  probe.remove();
  const d = px.getImageData(0, 0, 1, 1).data;
  return new T.Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, T.SRGBColorSpace);
}

/* ---------- Views: one canvas, one scene, drawn only while visible ---------- */
const views = [];
function makeView(canvas, fov, tick, maxFps) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(fov, 1, .1, 120);
  const v = { canvas, renderer, scene, camera, tick, on: false, last: 0, t: 0, gap: maxFps ? 1000 / maxFps - 4 : 0, resized: null };
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, maxFps ? 1 : 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (v.resized) v.resized();
    v.last = 0;
  };
  v.ro = new ResizeObserver(size); v.ro.observe(canvas);
  v.io = new IntersectionObserver(e => { v.on = e[e.length - 1].isIntersecting; }); v.io.observe(canvas);
  views.push(v);
  size();
  return v;
}
function lights(v) {
  const room = new T.Scene(), g = new T.BoxGeometry();
  room.background = new T.Color('#141a2b');
  // Each row: position x y z, size x y z, brightness of one studio light panel.
  [[0, 6, 0, 8, .2, 8, 5], [-6, 2, 3, .2, 6, 5, 3], [6, 2, 1, .2, 5, 5, 2.4], [0, 2, 7, 5, 2, .2, 1.6]].forEach(b => {
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: new T.Color(b[6], b[6], b[6]) }));
    m.position.set(b[0], b[1], b[2]); m.scale.set(b[3], b[4], b[5]); room.add(m);
  });
  const pm = new T.PMREMGenerator(v.renderer);
  v.scene.environment = pm.fromScene(room, .03).texture;
  pm.dispose();
  const key = new T.DirectionalLight('#ffffff', 1.6); key.position.set(3, 6, 6);
  const rimA = new T.PointLight(css('--a'), 40, 30), rimB = new T.PointLight(css('--b'), 40, 30);
  rimA.position.set(-4, 3, -3); rimB.position.set(4, 2, -3);
  v.scene.add(key, rimA, rimB, new T.AmbientLight('#8fa4d8', .5));
}
function loop(now) {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  const calm = still();
  for (let i = views.length - 1; i >= 0; i--) {
    const v = views[i];
    // Reduced effects: the picture refreshes four times a second with time frozen.
    if (!v.on || now - v.last < (calm ? 250 : v.gap)) continue;
    const dt = calm ? 0 : Math.min(.05, (now - v.last) / 1000);
    v.last = now; v.t += dt;
    v.tick(v.t, dt, calm);
    v.renderer.render(v.scene, v.camera);
  }
}

/* ---------- Shapes ---------- */
// Rounded box: a sphere pushed out towards a cube. Higher n means squarer.
function pillow(w, h, d, n) {
  const g = new T.SphereGeometry(1, 40, 28), p = g.attributes.position; n = n || 4;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 / Math.pow(Math.pow(Math.abs(x), n) + Math.pow(Math.abs(y), n) + Math.pow(Math.abs(z), n), 1 / n);
    p.setXYZ(i, x * k * w / 2, y * k * h / 2, z * k * d / 2);
  }
  g.computeVertexNormals();
  return g;
}
const toy = (c, o) => new T.MeshPhysicalMaterial(Object.assign({ color: c, roughness: .32, metalness: .12, clearcoat: .8, clearcoatRoughness: .2 }, o));
const lamp = (c, k) => new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k || 1.6, roughness: .4 });
function add(parent, geo, mat, x, y, z, rx, ry, rz) {
  const m = new T.Mesh(geo, mat);
  m.position.set(x || 0, y || 0, z || 0); m.rotation.set(rx || 0, ry || 0, rz || 0);
  parent.add(m);
  return m;
}
const pivot = (parent, x, y, z) => { const g = new T.Group(); g.position.set(x, y, z); parent.add(g); return g; };
const free = root => root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });

/* ---------- Character ---------- */
const EARS = { cat: 'point', fox: 'point', tiger: 'round', panda: 'round', dog: 'flop', horse: 'point', bunny: 'long', axolotl: 'gill', dragon: 'horn', giraffe: 'stalk' };
function ears(head, kind, main, tip, glow) {
  [-1, 1].forEach(s => {
    if (kind === 'point') { add(head, new T.ConeGeometry(.26, .52, 4), main, s * .48, .72, 0, 0, Math.PI / 4, -s * .22); add(head, new T.ConeGeometry(.14, .32, 4), tip, s * .48, .69, .1, 0, Math.PI / 4, -s * .22); }
    else if (kind === 'round') { add(head, new T.SphereGeometry(.25, 20, 16), main, s * .56, .58, 0); add(head, new T.SphereGeometry(.15, 16, 12), tip, s * .56, .59, .14); }
    else if (kind === 'flop') add(head, pillow(.26, .72, .3, 3), main, s * .8, .16, .02, 0, 0, s * .22);
    else if (kind === 'long') { add(head, new T.CapsuleGeometry(.13, .62, 6, 14), main, s * .32, 1, 0, 0, 0, -s * .14); add(head, new T.CapsuleGeometry(.065, .46, 6, 10), tip, s * .33, 1, .1, 0, 0, -s * .14); }
    else if (kind === 'gill') [-.5, 0, .5].forEach(a => add(head, new T.CapsuleGeometry(.055, .34, 6, 10), tip, s * .9, .12 + a * .5, 0, 0, 0, s * (a - Math.PI / 2)));
    else if (kind === 'horn') add(head, new T.ConeGeometry(.13, .5, 14), glow, s * .42, .74, 0, -.25, 0, -s * .35);
    else if (kind === 'stalk') { add(head, new T.CapsuleGeometry(.045, .34, 6, 10), main, s * .34, .78, 0, 0, 0, -s * .25); add(head, new T.SphereGeometry(.11, 16, 12), glow, s * .4, 1.02, 0); }
    else add(head, new T.CylinderGeometry(.2, .2, .14, 24), tip, s * .8, .02, 0, 0, 0, Math.PI / 2);
  });
}
// ponytail: band, flower, laurel and the outfit/pet slots have no 3D model yet;
// they still show in every 2D portrait. Add a case here to model one.
function hat(head, id, main, tip, glow) {
  const gold = toy('#ffc93c', { metalness: .8, roughness: .22 }), dark = toy('#1b1f33'), red = toy('#ef4565');
  if (id === 'cap') { add(head, new T.SphereGeometry(.62, 28, 14, 0, 6.3, 0, 1.5), red, 0, .34, 0); add(head, new T.CylinderGeometry(.42, .42, .06, 28), red, 0, .42, .5); }
  else if (id === 'beanie' || id === 'bucket') { add(head, new T.SphereGeometry(.66, 28, 14, 0, 6.3, 0, 1.5), tip, 0, .3, 0); if (id === 'beanie') add(head, new T.SphereGeometry(.14, 16, 12), red, 0, 1, 0); else add(head, new T.CylinderGeometry(.66, .86, .16, 32), tip, 0, .4, 0); }
  else if (id === 'crown') { add(head, new T.CylinderGeometry(.46, .4, .24, 28), gold, 0, .72, 0); for (let i = 0; i < 6; i++) add(head, new T.ConeGeometry(.1, .28, 10), gold, Math.sin(i * 1.047) * .4, .95, Math.cos(i * 1.047) * .4); }
  else if (id === 'halo') return add(head, new T.TorusGeometry(.46, .055, 12, 40), lamp('#ffe27a', 2), 0, 1.02, 0, Math.PI / 2);
  else if (id === 'wizard') { add(head, new T.CylinderGeometry(.82, .82, .06, 36), toy('#6d4be0'), 0, .6, 0); add(head, new T.ConeGeometry(.48, 1, 28), toy('#6d4be0'), 0, 1.1, 0, 0, 0, .1); }
  else if (id === 'tophat') { add(head, new T.CylinderGeometry(.68, .68, .06, 32), dark, 0, .6, 0); add(head, new T.CylinderGeometry(.42, .4, .58, 32), dark, 0, .9, 0); add(head, new T.CylinderGeometry(.425, .425, .12, 32), red, 0, .7, 0); }
  else if (id === 'phones') { add(head, new T.TorusGeometry(.82, .06, 12, 40, Math.PI), dark, 0, .06, 0); [-1, 1].forEach(s => add(head, new T.CylinderGeometry(.27, .27, .2, 24), red, s * .84, .02, 0, 0, 0, Math.PI / 2)); }
  else if (id === 'horns') [-1, 1].forEach(s => add(head, new T.ConeGeometry(.12, .42, 14), red, s * .4, .7, .1, 0, 0, -s * .4));
  else if (id === 'visor') add(head, pillow(1.3, .3, .3, 5), new T.MeshPhysicalMaterial({ color: '#22e0ff', transparent: true, opacity: .4, roughness: .1 }), 0, .1, .62);
  else if (id === 'bow') [-1, 1].forEach(s => add(head, new T.ConeGeometry(.15, .3, 14), red, s * .15, -.68, .42, 0, 0, s * Math.PI / 2));
  else if (id === 'prop') { const p = pivot(head, 0, .86, 0); add(p, new T.BoxGeometry(.9, .03, .14), red); add(head, new T.CylinderGeometry(.03, .03, .24, 8), dark, 0, .74, 0); return p; }
  else { add(head, new T.CylinderGeometry(.03, .04, .3, 10), main, 0, .74, 0); return add(head, new T.SphereGeometry(.11, 20, 16), glow, 0, .94, 0); }
  return null;
}

// Every reaction is a small function of progress k (0 to 1) that edits the pose.
const ACTS = {
  wave: [1.5, (k, p) => { p.ar = 2.5 + Math.sin(k * 22) * .35; p.hz = -.12; }],
  jump: [.8, (k, p) => { const u = Math.sin(k * Math.PI); p.y += u * .75; p.sq = 1 + Math.sin(k * Math.PI * 2) * .14; p.al = p.ar = 1 + u * 1.4; p.leg = u * .5; }],
  spin: [.9, (k, p) => { p.ry += ease(k) * Math.PI * 2; p.y += Math.sin(k * Math.PI) * .35; p.al = p.ar = 1.3; }],
  dance: [2.4, (k, p) => { const s = Math.sin(k * 30); p.rz = s * .14; p.y += Math.abs(s) * .16; p.al = 1.5 + s; p.ar = 1.5 - s; p.hz = -s * .16; }],
  nod: [.6, (k, p) => { p.hx += Math.sin(k * Math.PI * 4) * .2; }],
  shake: [.8, (k, p) => { p.hy += Math.sin(k * 26) * .4 * (1 - k); p.al = p.ar = .1; }],
  cheer: [1.8, (k, p) => { const u = Math.abs(Math.sin(k * Math.PI * 3)); p.y += u * .5; p.al = p.ar = 2.5 + Math.sin(k * 30) * .25; p.sq = 1 + (u - .5) * .12; }],
  think: [1.6, (k, p) => { const u = Math.sin(k * Math.PI); p.arx = -2.1 * u; p.hz = .16 * u; p.hx -= .12 * u; }],
  point: [1.5, (k, p) => { const u = Math.min(1, Math.sin(k * Math.PI) * 2); p.al = lerp(.25, 1.5, u); p.alx = -.5 * u; p.hz = .08 * u; }],
  sad: [1.6, (k, p) => { const u = Math.sin(k * Math.PI); p.hx += .38 * u; p.sq = 1 - .07 * u; p.al = p.ar = .08; }],
  poke: [.55, (k, p) => { p.sq = 1 - Math.sin(k * Math.PI * 3) * .22 * (1 - k); }]
};
const FACE = { cheer: 'happy', jump: 'happy', dance: 'happy', wave: 'happy', spin: 'happy', sad: 'sad', shake: 'sad', poke: 'wow', think: 'think' };

function makeCharacter() {
  const root = new T.Group();
  let body, head, armL, armR, legL, legR, top, tail, faceTex, core, faceKey = '', act = null, talkUntil = 0, blinkAt = 2, lx = 0, ly = 0;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 176;
  const c = cv.getContext('2d');

  function build() {
    free(root); root.clear(); faceKey = '';
    const av = window.TLP_AVATAR, cfg = av ? av.get() : {};
    const pal = cfg.pal || (av && av.palette(cfg.b)) || ['#35c9e8', '#67e8f9', '#fde047'];
    const main = toy(pal[0]), tip = toy(pal[1]), glow = lamp(pal[2], 1.3), dark = toy('#0a1122', { roughness: .12 });
    body = pivot(root, 0, 0, 0);
    add(body, pillow(1.02, .9, .8, 3.4), main, 0, .78, 0);
    add(body, pillow(.66, .56, .2, 3.4), tip, 0, .78, .34);
    core = add(body, new T.SphereGeometry(.17, 24, 18), glow, 0, .8, .44);
    legL = pivot(body, -.26, .42, 0); legR = pivot(body, .26, .42, 0);
    [legL, legR].forEach(l => { add(l, new T.CapsuleGeometry(.14, .12, 6, 14), main, 0, -.12, 0); add(l, pillow(.4, .22, .54, 3), tip, 0, -.31, .07); });
    armL = pivot(body, -.52, 1.04, 0); armR = pivot(body, .52, 1.04, 0);
    [armL, armR].forEach(a => { add(a, new T.CapsuleGeometry(.12, .34, 6, 14), main, 0, -.26, 0); add(a, new T.SphereGeometry(.19, 20, 16), tip, 0, -.56, 0); });
    head = pivot(body, 0, 1.82, 0);
    add(head, pillow(1.62, 1.26, 1.24, 3.6), main);
    add(head, pillow(1.28, .88, .3, 4.5), dark, 0, 0, .54);
    faceTex = new T.CanvasTexture(cv); faceTex.colorSpace = T.SRGBColorSpace;
    add(head, new T.PlaneGeometry(1.14, .78), new T.MeshBasicMaterial({ map: faceTex, transparent: true, toneMapped: false }), 0, 0, .705);
    ears(head, EARS[cfg.animal], main, tip, glow);
    top = hat(head, cfg.hat, main, tip, glow); if (top) top.userData.y = top.position.y;
    tail = null;
    if (EARS[cfg.animal] && !/axolotl|giraffe/.test(cfg.animal)) { tail = pivot(body, 0, .55, -.38); add(tail, cfg.animal === 'bunny' ? new T.SphereGeometry(.2, 16, 12) : new T.CapsuleGeometry(.1, .6, 6, 12), tip, 0, .22, -.2, -.7); }
  }
  function draw(mood, open, talk, dx, dy) {
    const key = [mood, open, talk, Math.round(dx * 8), Math.round(dy * 8)].join();
    if (key === faceKey) return;
    faceKey = key;
    c.clearRect(0, 0, 256, 176);
    c.fillStyle = c.strokeStyle = '#eafcff'; c.shadowColor = '#7ae9ff'; c.shadowBlur = 16; c.lineCap = 'round'; c.lineWidth = 13;
    const X = dx * 16, Y = dy * 10;
    [-1, 1].forEach(s => {
      const x = 128 + s * 52 + X, y = 72 + Y;
      c.beginPath();
      if (mood === 'happy') { c.arc(x, y + 12, 22, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); }
      else if (!open) { c.moveTo(x - 17, y); c.lineTo(x + 17, y); c.stroke(); }
      else if (mood === 'sad') { c.ellipse(x, y + 6, 15, 17, 0, 0, 7); c.fill(); c.beginPath(); c.moveTo(x - 20, y - 24 - s * 7); c.lineTo(x + 20, y - 24 + s * 7); c.lineWidth = 8; c.stroke(); c.lineWidth = 13; }
      else { const w = mood === 'wow'; c.ellipse(x, y, w ? 23 : 17, w ? 27 : mood === 'think' && s > 0 ? 13 : 24, 0, 0, 7); c.fill(); }
    });
    c.lineWidth = 9; c.beginPath();
    const mx = 128 + X * .7, my = 128 + Y * .6;
    if (talk) { c.ellipse(mx, my, 17, 5 + talk * 5, 0, 0, 7); c.fill(); }
    else if (mood === 'wow') { c.arc(mx, my, 9, 0, 7); c.stroke(); }
    else if (mood === 'sad') { c.arc(mx, my + 16, 18, Math.PI * 1.2, Math.PI * 1.8); c.stroke(); }
    else { c.arc(mx, my - 14, mood === 'happy' ? 25 : 19, Math.PI * .2, Math.PI * .8); c.stroke(); }
    faceTex.needsUpdate = true;
  }
  build();
  return {
    root, build,
    act(name) { if (!still() && ACTS[name]) act = { name, k: 0 }; },
    talk(ms) { talkUntil = performance.now() + ms; },
    // canvas: used to aim the head at the pointer. walk: limbs swing while travelling.
    update(t, dt, canvas, walk) {
      const r = canvas.getBoundingClientRect(), calm = !dt;
      const tx = Math.max(-1, Math.min(1, (pointer.x - r.left - r.width / 2) / (innerWidth * .4)));
      const ty = Math.max(-1, Math.min(1, (pointer.y - r.top - r.height * .4) / (innerHeight * .5)));
      lx = calm ? 0 : lerp(lx, tx, Math.min(1, dt * 7)); ly = calm ? 0 : lerp(ly, ty, Math.min(1, dt * 7));
      const p = { y: 0, ry: lx * .22, rz: 0, hx: ly * .28, hy: lx * .55, hz: 0, al: .25 + Math.sin(t * 2) * .06, ar: .25 + Math.sin(t * 2 + 1) * .06, alx: 0, arx: 0, leg: 0, sq: 1 + Math.sin(t * 2.4) * .014 };
      let mood = '';
      if (walk) { const s = Math.sin(t * 20); p.alx = s * .9; p.arx = -s * .9; p.leg = s * .7; }
      if (act) {
        const a = ACTS[act.name]; act.k += dt / a[0];
        if (act.k >= 1 || calm) act = null; else { a[1](act.k, p); mood = FACE[act.name] || ''; }
      }
      body.position.y = p.y; body.rotation.set(0, p.ry, p.rz);
      body.scale.set(2 - p.sq, p.sq, 2 - p.sq);
      head.rotation.set(p.hx, p.hy, p.hz); head.position.y = 1.82 + Math.sin(t * 2.4) * .02;
      armL.rotation.set(p.alx, 0, -p.al); armR.rotation.set(p.arx, 0, p.ar);
      legL.rotation.x = p.leg; legR.rotation.x = -p.leg;
      core.scale.setScalar(1 + Math.sin(t * 3.4) * .1);
      if (tail) tail.rotation.z = Math.sin(t * 4) * .35;
      if (top) { top.position.y = top.userData.y + Math.sin(t * 3) * .02; if (top.type === 'Group') top.rotation.y = t * 9; }
      if (t > blinkAt + .13) blinkAt = t + 1.6 + Math.random() * 3;
      const talking = !calm && performance.now() < talkUntil;
      draw(mood, !(t > blinkAt), talking ? 1 + Math.round(Math.abs(Math.sin(t * 13)) * 2) : 0, lx, ly);
    }
  };
}

/* ---------- Hosts: places the character can stand and speak ---------- */
const hosts = [];
const activeHost = () => hosts.find(h => h.view.on);
function bubble(parent) {
  const b = document.createElement('div');
  b.className = 'b3-say'; b.hidden = true;
  parent.appendChild(b);
  return b;
}
// en/ar: the line in both languages. announce: only read out what the player asked for.
function say(en, ar, actName, announce) {
  const h = activeHost();
  if (!h) return;
  const text = arabic() ? (ar || TLP_ARABIC.t(en) || en) : en, b = h.bubble;
  if (announce) b.setAttribute('aria-live', 'polite'); else b.removeAttribute('aria-live');
  b.dir = /[؀-ۿ]/.test(text) ? 'rtl' : 'ltr';
  b.hidden = false; b.textContent = text;
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  clearTimeout(h.timer);
  h.timer = setTimeout(() => { b.hidden = true; }, Math.max(3200, text.length * 75));
  h.who.talk(Math.min(2600, text.length * 38));
  if (actName) h.who.act(actName);
}

// A pedestal with orbiting rings and code cubes, used for the large heroes.
function heroHost(holder, zoom) {
  const canvas = document.createElement('canvas');
  canvas.className = 'b3-canvas'; canvas.setAttribute('aria-hidden', 'true');
  holder.appendChild(canvas);
  const who = makeCharacter(), rings = [], cubes = [];
  const v = makeView(canvas, 32, (t, dt) => {
    who.update(t, dt, canvas);
    rings.forEach((r, i) => { r.rotation.z = t * (i ? -.5 : .35); });
    cubes.forEach((q, i) => {
      const a = t * .45 + i * Math.PI * 2 / cubes.length;
      q.position.set(Math.cos(a) * 2.35, 1.35 - Math.sin(a) * .95 + Math.sin(t * 1.3 + i * 2) * .12, Math.sin(a) * 1.5);
      q.rotation.set(t * .6 + i, t * .8, 0);
    });
    v.camera.position.x = lerp(v.camera.position.x, (pointer.x / innerWidth - .5) * 1.3, dt * 3);
    v.camera.lookAt(0, 1.38, 0);
  });
  lights(v);
  v.camera.position.set(0, 2.2, 8.5 / zoom);
  const a = css('--a'), b = css('--b');
  add(v.scene, new T.CylinderGeometry(1.35, 1.6, .22, 6), toy('#141a2e', { metalness: .6 }), 0, -.13, 0, 0, Math.PI / 6);
  add(v.scene, new T.TorusGeometry(1.42, .035, 8, 6), lamp(a, 2.2), 0, -.02, 0, Math.PI / 2);
  rings.push(add(v.scene, new T.TorusGeometry(1.85, .016, 8, 64, 5.2), lamp(b, 2.2), 0, -.18, 0, Math.PI / 2));
  rings.push(add(v.scene, new T.RingGeometry(1.95, 2.05, 48, 1, 0, 4.4), new T.MeshBasicMaterial({ color: a, transparent: true, opacity: .5, side: T.DoubleSide }), 0, -.18, 0, -Math.PI / 2));
  ['#ffc93c', '#43e0a0', '#a78bfa', '#ff6b8b', '#4cc9ff'].forEach(col => cubes.push(add(v.scene, pillow(.34, .34, .34, 5), toy(col, { emissive: col, emissiveIntensity: .25 }))));
  v.scene.add(who.root);
  hosts.push({ view: v, who, bubble: bubble(holder), timer: 0 });
  canvas.addEventListener('click', poke);
}

/* ---------- Corner companion ---------- */
function companion() {
  const box = document.createElement('div');
  box.id = 'b3';
  box.innerHTML = '<canvas class="b3-canvas" aria-hidden="true"></canvas><button type="button" class="b3-hit" aria-label="Ask your robot for a tip"></button><button type="button" class="b3-x" aria-label="Hide the robot" title="Hide the robot">&times;</button>';
  document.body.appendChild(box);
  const canvas = $('canvas', box), who = makeCharacter();
  const v = makeView(canvas, 30, (t, dt) => who.update(t, dt, canvas));
  lights(v);
  v.camera.position.set(0, 2.1, 7.8); v.camera.lookAt(0, 1.62, 0);
  v.scene.add(who.root);
  hosts.push({ view: v, who, bubble: bubble(box), timer: 0 });
  const off = on => { box.classList.toggle('off', on); try { localStorage.setItem('tlp-buddy-off', on ? '1' : '0'); } catch (e) {} };
  try { box.classList.toggle('off', localStorage.getItem('tlp-buddy-off') === '1'); } catch (e) {}
  $('.b3-hit', box).onclick = () => { if (box.classList.contains('off')) { off(false); setTimeout(() => say('I am back!', 'أنا رجعت!', 'wave', true), 150); } else poke(); };
  $('.b3-x', box).onclick = () => off(true);
  // One character at a time: the corner robot steps aside for a hero or the mission stage.
  setInterval(() => {
    const other = hosts.some(h => h.view !== v && h.view.on), game = $('#game');
    box.classList.toggle('away', other || !!(game && !game.hidden));
  }, 300);
}

/* ---------- World behind the page ---------- */
function world() {
  const canvas = document.createElement('canvas');
  canvas.id = 'b3World'; canvas.setAttribute('aria-hidden', 'true');
  document.body.insertBefore(canvas, document.body.firstChild);
  const bits = [];
  let grid, dust, gate, paint;
  const v = makeView(canvas, 60, (t, dt) => {
    grid.position.z = (t * 1.2) % 2;
    bits.forEach(b => {
      b.position.z += dt * b.userData.v; if (b.position.z > 6) b.position.z = -44;
      b.rotation.x += dt * .3; b.rotation.y += dt * .4;
    });
    dust.rotation.y = t * .012;
    gate.rotation.z = t * .1;
    const k = Math.min(1, dt * 2.5);
    v.camera.position.x = lerp(v.camera.position.x, (pointer.x / innerWidth - .5) * 2.4, k);
    v.camera.position.y = lerp(v.camera.position.y, 1.6 - (pointer.y / innerHeight - .5) * 1.1 - Math.min(1.4, scrollY / 1600), k);
    v.camera.lookAt(0, 1.6, -20);
  }, 30);
  v.camera.position.set(0, 1.6, 6);
  function make() {
    free(v.scene); v.scene.clear(); bits.length = 0;
    const a = css('--a'), b = css('--b'), light = document.documentElement.dataset.theme === 'light', op = light ? .22 : .32;
    v.scene.fog = new T.Fog(css('--bg'), 8, 46);
    grid = new T.GridHelper(120, 60, a, a);
    grid.material.transparent = true; grid.material.opacity = light ? .22 : .32; grid.position.y = -2.4;
    v.scene.add(grid);
    gate = pivot(v.scene, 0, 3.4, -34);
    [[9, .12, a, 6], [10.6, .05, b, 64], [7.6, .04, b, 6]].forEach(r => add(gate, new T.TorusGeometry(r[0], r[1], 8, r[3]), new T.MeshBasicMaterial({ color: r[2], transparent: true, opacity: op, fog: false })));
    const shapes = [new T.BoxGeometry(1, 1, 1), new T.OctahedronGeometry(.8), new T.IcosahedronGeometry(.7), new T.TorusGeometry(.6, .16, 6, 6)].map(g => new T.EdgesGeometry(g));
    for (let i = 0; i < 26; i++) {
      const m = new T.LineSegments(shapes[i % 4], new T.LineBasicMaterial({ color: i % 2 ? a : b, transparent: true, opacity: op }));
      m.position.set((i % 2 ? 1 : -1) * (4.5 + Math.random() * 13), -1 + Math.random() * 9, -44 + Math.random() * 48);
      m.scale.setScalar(.5 + Math.random() * 1.1); m.userData.v = .5 + Math.random();
      bits.push(m); v.scene.add(m);
    }
    const p = new Float32Array(900);
    for (let i = 0; i < 900; i += 3) { p[i] = (Math.random() - .5) * 60; p[i + 1] = Math.random() * 26 - 3; p[i + 2] = (Math.random() - .5) * 70; }
    dust = new T.Points(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(p, 3)), new T.PointsMaterial({ color: light ? a : '#ffffff', size: .07, transparent: true, opacity: .6 }));
    v.scene.add(dust);
  }
  make();
  const remake = () => { clearTimeout(paint); paint = setTimeout(make, 80); };
  addEventListener('tlp-mood-change', remake);
  new MutationObserver(remake).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-mood'] });
}

/* ---------- Mission stage ---------- */
function label(text) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.font = '800 92px "Space Grotesk", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = '#fff'; c.fillText(text, 64, 68);
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function stage() {
  const card = $('.game-stage'), track = $('#track'), bot = $('#bot');
  if (!card || !track || !bot) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'b3-canvas b3-stage'; canvas.setAttribute('aria-hidden', 'true');
  card.insertBefore(canvas, card.firstChild);
  const GAP = 1.16, who = makeCharacter(), up = y => new T.Vector3(0, y, 0);
  let cells = [], pts = [], sig = '', cur = 0, hop = null, goal = -1, win = 0, seen = '', taken = 0, hurt = 0, dist = 9, shake = 0, due = 0;
  const mid = new T.Vector3(), look = new T.Vector3(), tmp = new T.Vector3();
  const pathGroup = new T.Group(), prize = new T.Group(), foe = new T.Group(), ghost = new T.Group();

  const v = makeView(canvas, 34, (t, dt, calm) => {
    if (calm) win = taken = hurt = shake = 0; // time is frozen, so these would never run out
    const walking = !!hop;
    if (hop) {
      hop.k = calm ? 1 : Math.min(1, hop.k + dt / .56);
      const n = hop.way.length - 1, f = hop.k * n, i = Math.min(n - 1, Math.floor(f)), u = f - i;
      const A = pts[hop.way[i]], B = pts[hop.way[i + 1]];
      who.root.position.lerpVectors(A, B, u); who.root.position.y += Math.sin(u * Math.PI) * .34;
      hop.yaw = Math.atan2(B.x - A.x, B.z - A.z);
      if (hop.k >= 1) { cur = hop.way[n]; hop = null; }
    } else if (pts[cur]) {
      const y = who.root.position.y;
      who.root.position.copy(pts[cur]);
      if (!calm) who.root.position.y = lerp(y, pts[cur].y, Math.min(1, dt * 9));
    }
    const turnBy = (hop ? hop.yaw : 0) - who.root.rotation.y;
    who.root.rotation.y += Math.atan2(Math.sin(turnBy), Math.cos(turnBy)) * (calm ? 1 : Math.min(1, dt * 14));
    who.update(t, dt, canvas, walking);
    cells.forEach((q, i) => {
      const on = i === (hop ? hop.way[hop.way.length - 1] : cur), m = q.edge.material;
      q.tile.position.y = calm ? 0 : lerp(q.tile.position.y, on ? -.07 : Math.sin(t * 1.4 + i * .8) * .025, Math.min(1, dt * 10));
      m.emissiveIntensity = lerp(m.emissiveIntensity, on ? 3.2 : q.lit, calm ? 1 : .15);
      m.color.lerp(q.col, calm ? 1 : .15); m.emissive.copy(m.color);
    });
    if (goal > 0 && pts[goal]) {
      prize.position.copy(pts[goal]);
      taken = Math.max(0, taken - dt);
      const gem = prize.userData.gem;
      gem.rotation.y = t * 1.8; gem.position.y = .72 + Math.sin(t * 2.6) * .08;
      // Collected: swell, then vanish while the robot stands on the cell.
      gem.scale.setScalar(taken ? 1 + Math.sin((1.1 - taken) / 1.1 * Math.PI) * 1.3 : cur === goal && !hop ? .001 : 1);
      foe.position.set(pts[goal].x, pts[goal].y + 1.15 + Math.sin(t * 1.7) * .1, pts[goal].z - .55);
      hurt = Math.max(0, hurt - dt);
      foe.rotation.set(0, Math.sin(t * .8) * .3 + (hurt ? Math.sin(t * 60) * .5 : 0), hurt ? Math.sin(t * 50) * .2 : 0);
    }
    const gh = ghost.visible && $('#ghost');
    if (gh) {
      const gp = Math.max(0, Math.min(8, +gh.style.getPropertyValue('--gp') || 0)), i = Math.floor(gp);
      ghost.position.lerpVectors(pts[i], pts[Math.min(8, i + 1)], gp - i); ghost.position.y += .5;
    }
    // The camera leans with the pointer, and glides to the robot after a win.
    win = Math.max(0, win - dt); shake = Math.max(0, shake - dt);
    const z = Math.min(1, Math.sin(win / 2.2 * Math.PI) * 1.4), d = lerp(dist, dist * .5, z);
    look.copy(mid).lerp(tmp.copy(who.root.position).add(up(.5)), z * .85);
    v.camera.position.set(look.x + (calm ? 0 : (pointer.x / innerWidth - .5) * .5) + Math.sin(t * 70) * shake * .25, look.y + d * .66, look.z + d * .75);
    v.camera.lookAt(look);
  });
  lights(v);
  v.scene.add(pathGroup, prize, foe, ghost, who.root);
  who.root.scale.setScalar(.42);

  // Goal crystal with a light beam.
  const fade = document.createElement('canvas'); fade.width = 1; fade.height = 64;
  const fc = fade.getContext('2d'), fg = fc.createLinearGradient(0, 0, 0, 64);
  fg.addColorStop(0, '#000'); fg.addColorStop(1, '#fff'); fc.fillStyle = fg; fc.fillRect(0, 0, 1, 64);
  const gold = toy('#ffb21f', { metalness: .5, roughness: .18, emissive: '#ff9d00', emissiveIntensity: .35, flatShading: true });
  prize.userData.gem = add(prize, new T.OctahedronGeometry(.27), gold, 0, .72, 0);
  const beam = add(prize, new T.CylinderGeometry(.36, .42, 2.2, 28, 1, true), new T.MeshBasicMaterial({ color: '#ffc93c', alphaMap: new T.CanvasTexture(fade), transparent: true, opacity: .4, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending }), 0, 1.1, 0);
  // Boss guardian: a floating one-eyed machine that hovers over the target cell.
  add(foe, pillow(.95, .85, .7, 5), toy('#1a0d1c', { metalness: .7 }));
  add(foe, new T.SphereGeometry(.24, 24, 18), lamp('#ff3355', 2.6), 0, .02, .32);
  add(foe, new T.TorusGeometry(.72, .03, 8, 6), lamp('#ff3355', 2), 0, 0, 0, Math.PI / 2.4);
  [-1, 1].forEach(s => add(foe, new T.ConeGeometry(.12, .5, 5), toy('#3a1330'), s * .4, .5, 0, 0, 0, -s * .5));
  add(ghost, new T.IcosahedronGeometry(.24), new T.MeshBasicMaterial({ color: '#9fe8ff', wireframe: true, transparent: true, opacity: .6 }));
  const dust = new Float32Array(360).map(() => (Math.random() - .5) * 16);
  v.scene.add(new T.Points(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(dust, 3)), new T.PointsMaterial({ color: '#9fc6ff', size: .035, transparent: true, opacity: .7 })));

  function build(w, h) {
    const maze = track.classList.contains('maze'), kids = $$(':scope > i', track), wide = w / h > 1.9, a = css('--a');
    free(pathGroup); pathGroup.clear(); cells = []; pts = [];
    kids.slice(0, 9).forEach((el, i) => {
      let x, z;
      if (maze) { x = +el.style.getPropertyValue('--x'); z = +el.style.getPropertyValue('--y'); }
      else if (wide) { x = i; z = Math.sin(i * .8) * .25; }
      else { const r = Math.floor(i / 3), k = i % 3; x = r % 2 ? 2 - k : k; z = 2 - r; }
      const y = maze ? 0 : i * (wide ? .03 : .09);
      const g = pivot(pathGroup, x * GAP, y, z * GAP), tile = pivot(g, 0, 0, 0);
      add(tile, pillow(1.02, .26, 1.02, 7), toy('#1b2440', { metalness: .45, roughness: .4 }), 0, -.15, 0);
      const edge = add(tile, new T.TorusGeometry(.64, .022, 6, 4), new T.MeshStandardMaterial({ color: a, emissive: a, emissiveIntensity: .8 }), 0, 0, 0, Math.PI / 2, 0, Math.PI / 4);
      add(tile, new T.PlaneGeometry(.36, .36), new T.MeshBasicMaterial({ map: label(String(i)), transparent: true, opacity: .9 }), .28, .012, .27, -Math.PI / 2);
      cells.push({ tile, edge, col: a.clone(), lit: .8, g });
      pts.push(new T.Vector3(x * GAP, y + .02, z * GAP));
      if (i) { const A = pts[i - 1], B = pts[i], l = add(g, new T.BoxGeometry(.07, .03, A.distanceTo(B) - .9), lamp(a, .7)); l.position.copy(A).lerp(B, .5).sub(g.position); l.position.y -= .16; l.rotation.y = Math.atan2(B.x - A.x, B.z - A.z); }
    });
    if (maze) $$('.wall', track).forEach(el => {
      const x = +el.style.getPropertyValue('--x') * GAP, z = +el.style.getPropertyValue('--y') * GAP;
      add(pathGroup, pillow(.8, .34, .8, 6), toy('#3a1626', { metalness: .4 }), x, -.2, z);
      add(pathGroup, new T.ConeGeometry(.2, .34, 4), lamp('#ff4d6d', .7), x, .1, z, 0, Math.PI / 4);
    });
    new T.Box3().setFromPoints(pts).getCenter(mid); mid.y += .25;
    // Step the camera back until every platform and the robot on it fit.
    const cam = v.camera, probe = [];
    pts.forEach(p => [-.6, .6].forEach(dx => probe.push(new T.Vector3(p.x + dx, p.y + 1.25, p.z), new T.Vector3(p.x + dx, p.y - .3, p.z + .6))));
    for (dist = 4; dist < 30; dist += .2) {
      cam.position.set(mid.x, mid.y + dist * .66, mid.z + dist * .75); cam.lookAt(mid); cam.updateMatrixWorld();
      if (probe.every(p => { tmp.copy(p).project(cam); return Math.abs(tmp.x) < .97 && tmp.y < .84 && tmp.y > -.95; })) break;
    }
    // Keep the invisible 2D cells over their platforms, because the engine
    // aims sparks, rings and speech at their positions.
    const cr = canvas.getBoundingClientRect(), tr = track.getBoundingClientRect(), ox = cr.left - tr.left - track.clientLeft, oy = cr.top - tr.top - track.clientTop;
    const at = p => { tmp.copy(p).project(cam); return [(tmp.x + 1) / 2 * w + ox, (1 - tmp.y) / 2 * h + oy]; };
    pts.forEach((p, i) => {
      const foot = at(p), crown = at(p.clone().add(up(1.2))), s = foot[1] - crown[1];
      cells[i].at = [foot[0] - s / 2, crown[1], s];
      put(kids[i], i);
    });
    who.root.position.copy(pts[cur]);
  }
  function put(el, i) { if (el && cells[i]) ['--sx', '--sy', '--ss'].forEach((k, j) => { const s = cells[i].at[j].toFixed(1) + 'px'; if (el.style.getPropertyValue(k) !== s) el.style.setProperty(k, s); }); }

  // Reads the engine's DOM state and turns differences into motion.
  function sync() {
    const kids = $$(':scope > i', track), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || kids.length < 9) return;
    const s = [w, h, track.classList.contains('maze'), kids.map(k => k.style.getPropertyValue('--x') + ':' + k.style.getPropertyValue('--y')).join('|')].join();
    if (s !== sig) { sig = s; hop = null; build(w, h); }
    const p = Math.max(0, Math.min(8, +track.style.getPropertyValue('--p') || 0)), g = +track.style.getPropertyValue('--g');
    const from = hop ? hop.way[hop.way.length - 1] : cur;
    if (p !== from) {
      if (bot.classList.contains('walk') && !still()) {
        const way = [from]; for (let i = from; i !== p;) way.push(i += Math.sign(p - i));
        hop = { way, k: 0, yaw: 0 };
      } else { hop = null; cur = p; who.root.position.copy(pts[p]); if (!still()) who.root.position.y += 1.6; }
    }
    goal = g;
    const boss = $('#boss'), fight = !!(boss && !boss.hidden), fog = track.classList.contains('fogmod');
    prize.visible = g > 0 && !fight; foe.visible = g > 0 && fight; ghost.visible = !!$('#ghost');
    beam.material.opacity = fog ? .08 : .4; gold.transparent = fog; gold.opacity = fog ? .25 : 1;
    const A = css('--a'), B = css('--b');
    cells.forEach((c, i) => {
      const k = kids[i].classList, stop = k.contains('stop'), vis = k.contains('vis');
      c.col.copy(stop ? new T.Color('#ff3b52') : i === g ? new T.Color('#ffc93c') : vis ? B : A);
      c.lit = stop ? 3 : i === g || vis ? 2 : .8;
    });
    put(bot, p); put($('.chip', track), g > 0 ? g : 0);
    const cls = bot.className;
    if (cls !== seen) {
      const got = k => cls.includes(k) && !seen.includes(k);
      if (got('win')) { who.act('cheer'); win = 2.2; }
      else if (got('oops')) { who.act('shake'); shake = .5; }
      else if (got('celebrate')) { taken = 1.1; who.act('spin'); }
      seen = cls;
    }
    const hit = fight && !!$('.hurt', boss);
    if (hit && !foe.userData.hit) hurt = 1;
    foe.userData.hit = hit;
  }
  const queue = () => { if (!due) due = requestAnimationFrame(() => { due = 0; sync(); }); };
  const mo = new MutationObserver(queue);
  mo.observe(track, { attributes: true, attributeFilter: ['class', 'style'], childList: true, subtree: true });
  if ($('#boss')) mo.observe($('#boss'), { attributes: true, attributeFilter: ['class', 'hidden'], childList: true, subtree: true });
  v.resized = () => { sig = ''; queue(); };
  addEventListener('tlp-mood-change', v.resized);
  hosts.push({ view: v, who, bubble: bubble(card), timer: 0 });
  card.classList.add('stage3d');
  sync();
}

/* ---------- What the character says ---------- */
// [selector, English, Arabic, reaction]. The first match wins.
const GUIDE = [
  ['.tc-go, .playcard', 'This takes you straight into the game. Ready?', 'ده بيدخّلك اللعبة على طول. جاهز؟', 'cheer'],
  ['#homeLife', 'Your lifeline. Repeated failed tries drain it, and it refills every day.', 'دي طاقتك. المحاولات الفاشلة المتكررة بتقللها، وبترجع تتملي كل يوم.', 'point'],
  ['#home-wotd', 'One coding word every day. Small steps add up!', 'كلمة برمجة جديدة كل يوم. الخطوات الصغيرة بتفرق!', 'think'],
  ['.gnode', 'A guardian! Each one blocks a section until you out-code it.', 'ده حارس! كل حارس قافل قسم لحد ما تغلبه بالكود.', 'shake'],
  ['.pvcard', 'Read, build, run. That is the whole game loop.', 'اقرأ، ابني، شغّل. هي دي اللعبة كلها.', 'nod'],
  ['#tabHome', 'Home base. Your next mission is always waiting here.', 'دي القاعدة. مهمتك الجاية دايماً مستنياك هنا.', 'nod'],
  ['#tabCampaign, #enterCampaign, #enterFacility, #hfContinue', 'The campaign: learn one idea, then use it to move me.', 'الحملة: اتعلم فكرة واحدة، وبعدين استخدمها عشان تحركني.', 'jump'],
  ['#tabArcade', 'The arcade! Quick coding challenges, no campaign pressure.', 'الأركيد! تحديات برمجة سريعة من غير ضغط الحملة.', 'dance'],
  ['#tabMulti', 'Bring a friend. Team up or duel on the same puzzle.', 'هات صاحبك. العبوا سوا أو اتحدوا بعض على نفس اللغز.', 'wave'],
  ['#tabProfile', 'Your rank, stars and skills live here.', 'هنا رتبتك ونجومك ومهاراتك.', 'nod'],
  ['#tabCollections', 'Everything you have unlocked so far.', 'كل اللي فتحته لحد دلوقتي.', 'think'],
  ['#tabRewards', 'Prizes! Spend your Sparks and spin the wheel.', 'جوايز! اصرف الـ Sparks ولف العجلة.', 'spin'],
  ['#quickPlay', 'One tap and we are playing.', 'دوسة واحدة ونبدأ نلعب.', 'jump'],
  ['#quickDaily', 'Today every player gets this same puzzle.', 'النهارده كل اللاعبين بيلعبوا نفس اللغز ده.', 'cheer'],
  ['#run', 'Run sends me through your blocks, top to bottom.', 'زرار Run بيخليني أنفذ الكتل بتاعتك من فوق لتحت.', 'jump'],
  ['#reset', 'Reset puts me back at the start.', 'زرار Reset بيرجعني للبداية.', 'spin'],
  ['#hint', 'Stuck? A hint gives you a small push, not the answer.', 'واقف؟ التلميح بيديك زقة صغيرة، مش الحل.', 'think'],
  ['#ttOpen', 'Rewind your last run and watch each step again.', 'رجّع آخر تشغيل واتفرج على كل خطوة تاني.', 'think'],
  ['#voiceBtn', 'Say a block out loud and I will add it.', 'قول اسم الكتلة بصوتك وأنا هضيفها.', 'nod'],
  ['#stepB, #stepF', 'Walk me by hand to count the cells.', 'حرّكني بإيدك عشان تعد الخانات.', 'nod']
];
const TIPS = [
  ['Click anything and I will react. Hover to hear what it does.', 'دوس على أي حاجة وهتفاعل معاك. وقّف الماوس وأنا أشرحلك.', 'wave'],
  ['Hey, that tickles!', 'إيه ده، بتزغزغ!', 'poke'],
  ['Computers do exactly what you say, in order. Order is everything.', 'الكمبيوتر بينفذ اللي بتقوله بالظبط وبالترتيب. الترتيب هو كل حاجة.', 'think'],
  ['Repeating yourself? That is a loop waiting to happen.', 'بتكرر نفس الحاجة؟ يبقى محتاج loop.', 'spin'],
  ['A bug is not a failure. It is a clue.', 'الـ bug مش فشل. ده دليل.', 'nod'],
  ['Dance break!', 'استراحة رقص!', 'dance']
];
let tip = 0;
function poke() { const x = TIPS[tip++ % TIPS.length]; sound(660); say(x[0], x[1], x[2], true); }
function explain(target, clicked) {
  const blk = target.closest('#pal .blk');
  // WHY is the engine's own one-line description of every block type.
  if (blk && typeof WHY !== 'undefined' && WHY[blk.dataset.new]) {
    const why = WHY[blk.dataset.new];
    say(why, null, clicked ? 'jump' : 'point');
    return true;
  }
  const g = GUIDE.find(x => target.closest(x[0]));
  if (g) say(g[1], g[2], g[3]);
  return !!g;
}

/* ---------- Click feedback ---------- */
let ac;
function sound(f) {
  try {
    if (localStorage.getItem('tlp-mute') === '1') return;
    const vol = window.TLP_VOL ? TLP_VOL.factor('fx') : 1; if (!(vol > 0)) return;
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'triangle'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.6, t + .07);
    g.gain.setValueAtTime(.05 * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .12);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + .13);
  } catch (e) {}
}
function sparks(x, y) {
  if (still()) return;
  for (let i = 0; i < 9; i++) {
    const s = document.createElement('i'), a = i / 9 * 6.283, d = 26 + Math.random() * 26;
    s.className = 'b3-bit'; s.style.cssText = 'left:' + x + 'px;top:' + y + 'px;background:' + ['#ffc93c', 'var(--a)', 'var(--b)'][i % 3];
    document.body.appendChild(s);
    s.animate([{ transform: 'translate(-50%,-50%) scale(1)' }, { transform: 'translate(calc(-50% + ' + Math.cos(a) * d + 'px),calc(-50% + ' + Math.sin(a) * d + 'px)) scale(0)' }], { duration: 420 + Math.random() * 160, easing: 'cubic-bezier(.1,.8,.3,1)' }).onfinish = () => s.remove();
  }
}
const REACT = ['jump', 'nod', 'spin', 'wave'], CARDS = '.mode-card, .mini-card, .pvcard, .playcard, .home-feat';
let turn = 0, hoverT = 0;
function wire() {
  const aim = e => { pointer.x = e.clientX; pointer.y = e.clientY; };
  addEventListener('pointermove', aim, { passive: true });
  addEventListener('pointerdown', aim, { passive: true });
  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest('button, a[href], [role="button"], summary');
    if (!el || el.closest('#b3') || el.disabled) return;
    clearTimeout(hoverT);
    if (e.clientX || e.clientY) sparks(e.clientX, e.clientY);
    sound(420 + (turn % 4) * 70);
    if (!explain(e.target, true)) { const h = activeHost(); if (h) h.who.act(REACT[turn % REACT.length]); }
    turn++;
  }, true);
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(hoverT);
    if (e.target.closest) hoverT = setTimeout(() => explain(e.target), 450);
  });
  // Cards lean towards the pointer.
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || still() || !e.target.closest) return;
    const c = e.target.closest(CARDS);
    if (!c) return;
    const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    c.classList.add('b3-tilt');
    c.style.setProperty('--rx', (.5 - y) * 9 + 'deg'); c.style.setProperty('--ry', (x - .5) * 11 + 'deg');
    c.style.setProperty('--gx', x * 100 + '%'); c.style.setProperty('--gy', y * 100 + '%');
  }, { passive: true });
  document.addEventListener('pointerout', e => {
    const c = e.target.closest && e.target.closest('.b3-tilt');
    if (c && !c.contains(e.relatedTarget)) c.classList.remove('b3-tilt');
  });
  // The mission engine announces its own lines through buddySay().
  document.addEventListener('tlp-buddy', e => { const h = activeHost(); if (h) { h.who.talk(1600); if (e.detail.mood) h.who.act({ happy: 'cheer', hype: 'jump', worried: 'sad', sad: 'sad' }[e.detail.mood] || 'nod'); } });
  document.addEventListener('tlp-avatar-change', () => hosts.forEach(h => { h.who.build(); h.who.act('spin'); }));
}

/* ---------- Start ---------- */
function start() {
  try { world(); } catch (e) { const c = $('#b3World'); if (c) c.remove(); return; }
  document.documentElement.classList.add('has-3d');
  try {
    const hero = $('#home .hero'), hub = $('.hero-stage');
    if (hero) { const d = document.createElement('div'); d.className = 'b3-holder b3-home'; hero.insertBefore(d, hero.firstChild); heroHost(d, 1.05); }
    if (hub) { hub.classList.add('b3-holder'); heroHost(hub, 1.1); }
    stage();
    companion();
  } catch (e) { console.warn('3D view skipped:', e); }
  wire();
  requestAnimationFrame(loop);
  setTimeout(() => say('Hi! I am your robot. Click me, or point at anything and I will explain it.', 'أهلاً! أنا الروبوت بتاعك. دوس عليّا، أو شاور على أي حاجة وأنا أشرحهالك.', 'wave'), 1500);
}
start();
