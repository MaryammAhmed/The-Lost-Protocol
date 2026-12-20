/*
 * TLP_SEEDED - deterministic challenge engine for The Lost Protocol.
 *
 * Every puzzle in this module is produced from a seed string with a small
 * mulberry32 PRNG, so the same seed always rebuilds the exact same room.
 * Templates construct a solution first, then derive the mission from it;
 * verify() replays a submitted block script through a pure simulator that
 * mirrors the browser engine's rules for the blocks used here. That makes
 * Daily Challenge fair for everyone and lets a server re-check a score by
 * regenerating the puzzle from the seed alone.
 */
(function (root) {
  'use strict';

  var ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  // FNV-1a 32-bit string hash, used as the PRNG seed.
  function hashStr(str) {
    var h = 2166136261 >>> 0;
    str = String(str == null ? '' : str);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  // mulberry32: tiny, fast and good enough for puzzle layouts.
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rngFor(text) {
    return mulberry32(hashStr(text));
  }

  function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  function randInt(rng, min, max) {
    if (max < min) return min;
    return min + Math.floor(rng() * (max - min + 1));
  }

  function normalizeSeed(value) {
    var s = String(value == null ? '' : value).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.slice(0, 12);
  }

  function randomSeed() {
    var s = '';
    for (var i = 0; i < 6; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    return s;
  }

  // Daily seeds are UTC calendar dates so every timezone gets the same room.
  function dailySeed(value) {
    if (value instanceof Date && !isNaN(value.getTime())) {
      return value.getUTCFullYear() + '-' + String(value.getUTCMonth() + 1).padStart(2, '0') + '-' + String(value.getUTCDate()).padStart(2, '0');
    }
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    if (typeof value === 'string' && /^\d{8}$/.test(value)) {
      return value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6, 8);
    }
    var d = new Date();
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  /* ===== Block spec helpers (serialisable, id-free until materialize) ===== */

  function B_set(v, val) { return { t: 'set', v: v, val: String(val) }; }
  function B_change(v, n) { return { t: 'change', v: v, n: n }; }
  function B_move(src, n) { return { t: 'move', src: src, n: n }; }
  function B_moveN(n) { return { t: 'move', src: '#', n: n }; }
  function B_say(src) { return { t: 'say', src: src }; }
  function B_rep(n, c) { return { t: 'rep', n: n, c: c || [] }; }

  function B_if(v, op, n, c, e) {
    return {
      t: 'if', v: v, op: op, rv: '#', n: n, j: 'none',
      v2: v, op2: '>', n2: 0, rv2: '#',
      c: c || [], e: e || []
    };
  }

  function countSpecs(list) {
    var total = 0;
    (list || []).forEach(function (b) {
      total += 1 + countSpecs(b.c || []) + countSpecs(b.e || []);
    });
    return total;
  }

  var BLOCK_DEFAULTS = {
    v: '', val: '0', n: 1, src: '#', src2: '', to: 'number', op: '>', idx: '#',
    j: 'none', v2: '', op2: '>', n2: 0, rv: '#', rv2: '#', c: [], e: []
  };

  // Converts compact specs into fresh editor blocks with unique ids.
  function materialize(specs, startId) {
    var id = Number(startId) || 0;
    function walk(spec) {
      var b = Object.assign({}, BLOCK_DEFAULTS, spec || {});
      b.id = ++id;
      b.c = ((spec && spec.c) || []).map(walk);
      b.e = ((spec && spec.e) || []).map(walk);
      return b;
    }
    var script = (specs || []).map(walk);
    return { script: script, maxId: id };
  }

  /* ===== Pure simulator (mirrors the browser engine for generated blocks) ===== */

  function casesOf(level) {
    if (Array.isArray(level.cases) && level.cases.length) return level.cases;
    return [{ vars: {}, goal: level.goal, say: level.say }];
  }

  function val(v) {
    var s = String(v == null ? '' : v).trim();
    return s === '' || isNaN(+s) ? s : +s;
  }

  function binaryCalc(op, x, y) {
    if (op === '+') return x + y;
    if (op === '<<') return x * Math.pow(2, y);
    if (op === '>>') return Math.floor(x / Math.pow(2, y));
    if (op === '&') return x & y;
    if (op === '|') return x | y;
    return x ^ y;
  }

  function binaryCalcError(op, x, y) {
    var whole = function (n) { return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255; };
    if (!whole(x) || !whole(y) || ((op === '<<' || op === '>>') && y > 7)) {
      return 'Use whole numbers from 0 to 255. A shift can move at most 7 places.';
    }
    if (op === '<<' && binaryCalc(op, x, y) > 255) {
      return 'That left shift would make ' + binaryCalc(op, x, y) + ', which is larger than one byte (255).';
    }
    return '';
  }

  function compare(env, v, op, n, rv) {
    var x = +env[v];
    var m = rv && rv !== '#' ? +env[rv] : +n;
    return op === '>' ? x > m : op === '<' ? x < m : x === m;
  }

  function condEval(env, b) {
    var a = compare(env, b.v, b.op, b.n, b.rv);
    if (!b.j || b.j === 'none') return a;
    var second = compare(env, b.v2, b.op2, b.n2, b.rv2);
    return b.j === 'and' ? a && second : a || second;
  }

  function simulateCase(script, level, caseIndex) {
    var cases = casesOf(level);
    var tc = cases[caseIndex] || cases[0] || { vars: {} };
    var env = Object.assign({}, level.vars || {}, tc.vars || {});
    var pos = 0;
    var said = null;
    var error = null;
    var steps = 0;
    var depth = 0;
    var onBits = new Set();
    var FN = {};

    function run(list) {
      if (!Array.isArray(list)) return;
      for (var i = 0; i < list.length; i++) {
        if (error) return;
        if (++steps > 4000) { error = 'Too many steps.'; return; }
        var b = list[i] || {};
        var t = b.t;
        if (t === 'set') {
          env[b.v] = val(b.val);
        } else if (t === 'change') {
          env[b.v] = (+env[b.v] || 0) + (+b.n || 0);
        } else if (t === 'move') {
          var n = b.src === '#' ? (+b.n || 0) : (+env[b.src] || 0);
          pos = Math.max(0, Math.min(8, pos + n));
        } else if (t === 'say') {
          said = String(env[b.src] == null ? '' : env[b.src]);
        } else if (t === 'rep') {
          var times = Math.min(Math.max(0, Math.floor(+b.n || 0)), 12);
          for (var r = 0; r < times && !error; r++) run(b.c || []);
        } else if (t === 'if') {
          run(condEval(env, b) ? (b.c || []) : (b.e || []));
        } else if (t === 'while') {
          var guard = 0;
          while (!error && condEval(env, b) && guard++ < 40) run(b.c || []);
        } else if (t === 'ask') {
          env[b.v] = val(tc.input == null ? '' : tc.input);
        } else if (t === 'calc') {
          var bitOp = ['&', '|', '^', '<<', '>>'].indexOf(b.op) >= 0;
          var raw = env[b.src];
          var calcN = +b.n || 0;
          if (bitOp) {
            var err = binaryCalcError(b.op, raw, calcN);
            if (err) { error = err; return; }
          }
          var x = +raw || 0;
          env[b.v] = bitOp ? binaryCalc(b.op, x, calcN)
            : b.op === '+' ? x + calcN
              : b.op === '-' ? x - calcN
                : b.op === '*' ? x * calcN
                  : b.op === '/' ? (calcN ? Math.floor(x / calcN) : 0)
                    : (calcN ? x % calcN : 0);
        } else if (t === 'join') {
          env[b.v] = String(env[b.src] == null ? '' : env[b.src]) + String(env[b.src2] == null ? '' : env[b.src2]);
        } else if (t === 'cast') {
          var cv = env[b.v];
          env[b.v] = b.to === 'number' ? (isNaN(+cv) ? 0 : +cv) : String(cv);
        } else if (t === 'pick') {
          var arr = env[b.src];
          var idx = (b.idx === '#' ? +b.n : +env[b.idx]) - 1;
          env[b.v] = Array.isArray(arr) ? (arr[idx] == null ? 0 : arr[idx]) : 0;
        } else if (t === 'bit') {
          onBits.add(+b.n);
          var total = Array.from(onBits).reduce(function (a, c) { return a + c; }, 0);
          env.total = total;
          env.bin = total.toString(2);
        } else if (t === 'base') {
          var bx = env[b.src];
          if (b.to === 'bin') {
            if (!Number.isInteger(+bx) || +bx < 0 || +bx > 255) { error = 'Convert to binary needs a whole number from 0 to 255.'; return; }
            env[b.v] = (+bx).toString(2);
          } else {
            var txt = String(bx == null ? '' : bx).trim();
            if (!/^[01]+$/.test(txt) || parseInt(txt, 2) > 255) { error = 'Convert from binary needs only 0 and 1, with a value no greater than 255.'; return; }
            env[b.v] = parseInt(txt, 2);
          }
        } else if (t === 'def') {
          FN[b.v] = b;
        } else if (t === 'call') {
          var fn = FN[b.v];
          if (!fn) { error = 'The function "' + b.v + '" is not defined yet.'; return; }
          if (++depth > 30) { error = 'Too many nested calls.'; return; }
          var keep = env;
          env = Object.assign({}, env);
          run(fn.c || []);
          env = keep;
          if (onBits.size) {
            var sum = Array.from(onBits).reduce(function (a, c) { return a + c; }, 0);
            env.total = sum;
            env.bin = sum.toString(2);
          }
          depth--;
        } else if (t === 'note') {
          // Notes do not change robot state.
        } else {
          error = 'Unknown block type: ' + t;
        }
      }
    }

    run(script);
    var goalOk = tc.goal == null || pos === tc.goal;
    var sayOk = tc.say == null || said === tc.say;
    return {
      ok: !error && goalOk && sayOk,
      pos: pos,
      said: said,
      env: env,
      error: error,
      goal: tc.goal,
      say: tc.say
    };
  }

  function verifyScript(script, level) {
    var cases = casesOf(level);
    var results = [];
    for (var i = 0; i < cases.length; i++) results.push(simulateCase(script, level, i));
    return { ok: results.every(function (r) { return r.ok; }), results: results };
  }

  /* ===== Puzzle templates ===== */

  function tmplVarsBasic(rng, tier) {
    var goal = randInt(rng, tier >= 3 ? 6 : 3, 8);
    var solution = [B_set('steps', goal), B_move('steps', 0)];
    return {
      family: 'vars-basic',
      t: 'Variable Vault',
      df: tier >= 3 ? 'Medium' : 'Easy',
      learn: 'A <b>variable</b> is a labelled box that remembers a value. <code>set steps to ' + goal + '</code> stores ' + goal + ' in the box, and <code>move steps</code> walks however many cells it holds.',
      mis: 'The chip is ' + goal + ' cells away. Put the distance in the steps box, then walk to it.',
      vars: { steps: 0 },
      allow: ['set', 'move'],
      goal: goal,
      par: countSpecs(solution),
      hints: [
        'The robot walks as far as the <b>steps</b> box holds.',
        'The steps box starts at 0. Store the distance before you move.',
        'Set steps to ' + goal + ', then add a move steps block.'
      ],
      solution: solution
    };
  }

  function tmplVarsChange(rng, tier) {
    var goal = randInt(rng, 5, 8);
    var start = randInt(rng, 1, Math.max(1, goal - 2));
    var delta = goal - start;
    var solution = [B_change('steps', delta), B_move('steps', 0)];
    return {
      family: 'vars-change',
      t: 'Turn the Dial',
      df: 'Medium',
      learn: '<code>change steps by ' + delta + '</code> adds ' + delta + ' to whatever the box already holds. Unlike set, it keeps the old value and builds on it.',
      mis: 'steps already holds ' + start + '. The chip is at cell ' + goal + '. Change the box by the right amount, then move by steps.',
      vars: { steps: start },
      allow: ['change', 'move'],
      goal: goal,
      par: countSpecs(solution),
      hints: [
        'steps starts at ' + start + ', not 0.',
        'You need ' + delta + ' more steps to reach cell ' + goal + '.',
        'Change steps by ' + delta + ', then move steps.'
      ],
      solution: solution
    };
  }

  function tmplLoopRepeat(rng, tier) {
    var k = randInt(rng, 2, 4);
    var maxM = Math.max(1, Math.floor(8 / k));
    var m = randInt(rng, 1, Math.min(maxM, tier >= 3 ? 3 : 2));
    var goal = k * m;
    var solution = [B_rep(k, [B_moveN(m)])];
    return {
      family: 'loop-repeat',
      t: 'Lap Machine',
      df: tier >= 3 ? 'Medium' : 'Easy',
      learn: 'A <b>loop</b> repeats its inner blocks. <code>repeat ' + k + '</code> with <code>move ' + m + '</code> inside makes ' + k + ' trips of ' + m + ' cells without writing the move ' + k + ' times.',
      mis: 'The chip is ' + goal + ' cells away. Walk there with a repeat block.',
      vars: {},
      allow: ['rep', 'move'],
      needs: 1,
      goal: goal,
      par: countSpecs(solution),
      hints: [
        'The chip is ' + goal + ' cells away. One trip only covers part of it.',
        k + ' trips of ' + m + ' cells make ' + goal + ' cells.',
        'Use a repeat ' + k + ' block with one move ' + m + ' block inside.'
      ],
      solution: solution
    };
  }

  function tmplLoopNested(rng, tier) {
    var shapes = [
      { a: 2, b: 2, m: 1 },
      { a: 2, b: 2, m: 2 },
      { a: 2, b: 3, m: 1 },
      { a: 3, b: 2, m: 1 }
    ];
    var shape = pick(rng, shapes);
    var goal = shape.a * shape.b * shape.m;
    var solution = [B_rep(shape.a, [B_rep(shape.b, [B_moveN(shape.m)])])];
    return {
      family: 'loop-nested',
      t: 'Double Loop',
      df: 'Hard',
      learn: 'A loop can live inside another loop. The inner loop runs completely every time the outer loop goes round, so the counts multiply: ' + shape.a + ' × ' + shape.b + ' × ' + shape.m + ' = ' + goal + '.',
      mis: 'The chip is ' + goal + ' cells away. Use a loop inside a loop, with only move blocks inside.',
      vars: {},
      allow: ['rep', 'move'],
      needs: 1,
      goal: goal,
      par: countSpecs(solution),
      hints: [
        'You need a loop inside another loop.',
        shape.a + ' outer laps × ' + shape.b + ' inner laps × ' + shape.m + ' cells = ' + goal + '.',
        'Outer repeat ' + shape.a + ', inner repeat ' + shape.b + ', with move ' + shape.m + ' at the centre.'
      ],
      solution: solution
    };
  }

  function tmplConditionals(rng, tier) {
    var threshold = randInt(rng, 3, 6);
    var low = randInt(rng, 1, 2);
    var high = randInt(rng, 3, 6);
    if (high === low) high = low + 2;
    var solution = [B_if('power', '>', threshold, [B_moveN(high)], [B_moveN(low)])];
    var cases = [
      { vars: { power: threshold - 1 }, goal: low },
      { vars: { power: threshold + 1 }, goal: high },
      { vars: { power: threshold }, goal: low }
    ];
    return {
      family: 'conditionals',
      t: 'Signal Fork',
      df: 'Hard',
      learn: 'An <b>if / else</b> block asks a yes or no question. When the condition is true, run the blocks inside <i>if</i>; otherwise run the blocks inside <i>else</i>. Your script is tested on several inputs.',
      mis: 'If power is more than ' + threshold + ', walk ' + high + ' cells. Otherwise walk ' + low + ' cells. One script must pass every test.',
      vars: { power: 0 },
      allow: ['if', 'move'],
      goal: low,
      cases: cases,
      par: countSpecs(solution),
      hints: [
        'The robot needs to react differently to power.',
        'Use an if block with power > ' + threshold + '. Put the ' + high + '-step move in the if, and the ' + low + '-step move in the else.',
        'If power is more than ' + threshold + ', move ' + high + '; else move ' + low + '.'
      ],
      solution: solution
    };
  }

  function tmplLoopVars(rng, tier) {
    var shapes = [
      { k: 2, m: 2 },
      { k: 3, m: 2 },
      { k: 4, m: 2 },
      { k: 2, m: 3 }
    ];
    var shape = pick(rng, shapes);
    var goal = shape.k * shape.m;
    var solution = [B_set('steps', shape.m), B_rep(shape.k, [B_move('steps', 0)])];
    return {
      family: 'loop-vars',
      t: 'Factory Line',
      df: 'Hard',
      learn: 'Loops and variables work well together: store the size of one trip in a box, then let a loop reuse it. Store once, move many times.',
      mis: 'The chip is ' + goal + ' cells away. Put the size of one trip in steps, then repeat a move steps block ' + shape.k + ' times.',
      vars: { steps: 0 },
      allow: ['set', 'rep', 'move'],
      needs: 1,
      goal: goal,
      par: countSpecs(solution),
      hints: [
        'Set the size of one trip first, then loop over it.',
        goal + ' is ' + shape.k + ' trips of ' + shape.m + ' cells.',
        'Set steps to ' + shape.m + ', then repeat ' + shape.k + ' with move steps inside.'
      ],
      solution: solution
    };
  }

  var TEMPLATES = {
    'vars-basic': tmplVarsBasic,
    'vars-change': tmplVarsChange,
    'loop-repeat': tmplLoopRepeat,
    'loop-nested': tmplLoopNested,
    'conditionals': tmplConditionals,
    'loop-vars': tmplLoopVars
  };

  var FAMILY_NAMES = {
    'vars-basic': 'Variables',
    'vars-change': 'Change',
    'loop-repeat': 'Loops',
    'loop-nested': 'Nested Loops',
    'conditionals': 'If / Else',
    'loop-vars': 'Loop + Variable'
  };

  var KIND_POOLS = {
    seed: [
      ['vars-basic', 'loop-repeat'],
      ['vars-change', 'loop-nested'],
      ['loop-vars', 'conditionals'],
      ['loop-nested', 'loop-vars', 'conditionals'],
      ['loop-vars', 'conditionals', 'vars-change']
    ],
    daily: [
      ['vars-basic', 'loop-repeat'],
      ['vars-change', 'loop-nested', 'conditionals'],
      ['loop-vars', 'conditionals']
    ],
    bug: [
      ['vars-basic', 'vars-change'],
      ['loop-repeat', 'conditionals'],
      ['loop-vars', 'conditionals', 'vars-change']
    ]
  };

  function chooseFamily(kind, index, rng, used) {
    var pools = KIND_POOLS[kind] || KIND_POOLS.seed;
    var pool = pools[Math.min(index, pools.length - 1)] || pools[pools.length - 1];
    var fresh = pool.filter(function (name) { return !used || !used.has(name); });
    return pick(rng, fresh.length ? fresh : pool);
  }

  /* ===== Bug Hunter: generate a broken script with exactly one planted bug ===== */

  function specAtRoot(specs, path) {
    // path is an array of numeric array indexes and 'c'/'e' keys.
    var cur = specs;
    for (var i = 0; i < path.length; i++) {
      if (typeof path[i] === 'number') cur = cur[path[i]];
      else cur = cur[path[i]];
    }
    return cur;
  }

  function collectBugOps(specs) {
    var ops = [];

    function addValueOp(path, field, oldVal, newVal, kind, block) {
      ops.push({
        kind: kind,
        path: path.slice(),
        field: field,
        oldVal: oldVal,
        newVal: newVal,
        blockType: block.t,
        note: function () { return valueNote(kind, oldVal, newVal, block); },
        apply: function (copy) {
          var b = specAtRoot(copy, path);
          b[field] = newVal;
        }
      });
    }

    function valueNote(kind, oldVal, newVal, b) {
      var opWords = { '>': 'is more than', '<': 'is less than', '=': 'is exactly' };
      if (kind === 'set') return 'The set block stored ' + newVal + ' in <b>' + b.v + '</b> instead of ' + oldVal + '.';
      if (kind === 'change') return 'The change block added ' + newVal + ' instead of ' + oldVal + '.';
      if (kind === 'move') return 'The move block used ' + newVal + ' steps instead of ' + oldVal + '.';
      if (kind === 'rep') return 'The repeat block looped ' + newVal + ' time' + (newVal === 1 ? '' : 's') + ' instead of ' + oldVal + '.';
      if (kind === 'if-threshold') return 'The if block compared <b>' + b.v + '</b> with ' + newVal + ' instead of ' + oldVal + '.';
      if (kind === 'if-op') return 'The if block used "' + (opWords[newVal] || newVal) + '" instead of "' + (opWords[oldVal] || oldVal) + '".';
      return 'A block had the wrong value.';
    }

    function walk(arr, path) {
      for (var i = 0; i < arr.length; i++) {
        var b = arr[i];
        var bpath = path.concat([i]);
        if (b.t === 'set' && /^-?\d+$/.test(String(b.val).trim())) {
          var oldSet = +b.val;
          addValueOp(bpath, 'val', String(oldSet), String(oldSet + 1), 'set', b);
          addValueOp(bpath, 'val', String(oldSet), String(oldSet - 1), 'set', b);
        }
        if (b.t === 'change') {
          addValueOp(bpath, 'n', b.n, (+b.n || 0) + 1, 'change', b);
          addValueOp(bpath, 'n', b.n, (+b.n || 0) - 1, 'change', b);
        }
        if (b.t === 'move' && b.src === '#') {
          addValueOp(bpath, 'n', b.n, (+b.n || 0) + 1, 'move', b);
          if ((+b.n || 0) > 1) addValueOp(bpath, 'n', b.n, (+b.n || 0) - 1, 'move', b);
        }
        if (b.t === 'rep') {
          addValueOp(bpath, 'n', b.n, (+b.n || 0) + 1, 'rep', b);
          if ((+b.n || 0) > 1) addValueOp(bpath, 'n', b.n, (+b.n || 0) - 1, 'rep', b);
        }
        if (b.t === 'if') {
          addValueOp(bpath, 'n', b.n, (+b.n || 0) + 1, 'if-threshold', b);
          addValueOp(bpath, 'n', b.n, (+b.n || 0) - 1, 'if-threshold', b);
          if (b.op === '>') addValueOp(bpath, 'op', '>', '<', 'if-op', b);
          if (b.op === '<') addValueOp(bpath, 'op', '<', '>', 'if-op', b);
        }

        var isContainer = b.t === 'rep' || b.t === 'if' || b.t === 'while' || b.t === 'def';
        if (!isContainer) {
          ops.push({
            kind: 'remove',
            path: bpath.slice(),
            blockType: b.t,
            note: function (bt) {
              return function () { return 'A <b>' + (FAMILY_NAMES[bt] || bt) + '</b> block was missing from the script.'; };
            }(b.t),
            apply: function (copy) {
              var parent = copy;
              for (var k = 0; k < bpath.length - 1; k++) parent = parent[bpath[k]];
              parent.splice(bpath[bpath.length - 1], 1);
            }
          });
        }
        if (Array.isArray(b.c) && b.c.length) walk(b.c, bpath.concat(['c']));
        if (Array.isArray(b.e) && b.e.length) walk(b.e, bpath.concat(['e']));
      }
    }

    walk(specs, []);

    // Swapping two top-level blocks breaks scripts where order matters.
    if (specs.length >= 2) {
      for (var i = 0; i < specs.length; i++) {
        for (var j = i + 1; j < specs.length; j++) {
          (function (a, c) {
            ops.push({
              kind: 'swap',
              a: a, c: c,
              blockType: 'order',
              note: function () { return 'Two blocks were in the wrong order. One was used before the other was ready.'; },
              apply: function (copy) {
                var tmp = copy[a]; copy[a] = copy[c]; copy[c] = tmp;
              }
            });
          })(i, j);
        }
      }
    }
    return ops;
  }

  function makeBroken(level, rng) {
    var solution = clone(level.solution || []);
    var ops = collectBugOps(solution);
    // Shuffle deterministically so different seeds plant different bugs.
    for (var i = ops.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = ops[i]; ops[i] = ops[j]; ops[j] = tmp;
    }
    for (var k = 0; k < ops.length; k++) {
      var op = ops[k];
      var broken = clone(solution);
      try { op.apply(broken); } catch (e) { continue; }
      if (JSON.stringify(broken) === JSON.stringify(solution)) continue;
      var check = verifyScript(broken, level);
      if (check.ok) continue;
      var note = typeof op.note === 'function' ? op.note() : String(op.note || '');
      return { script: broken, note: note, bugKind: op.kind };
    }
    // Safety net: removing the final leaf always changes the result for these templates.
    var fallback = clone(solution);
    var removed = false;
    (function stripLast(arr) {
      for (var x = arr.length - 1; x >= 0 && !removed; x--) {
        var b = arr[x];
        if (b.t === 'rep' || b.t === 'if' || b.t === 'while' || b.t === 'def') {
          stripLast(b.c || []);
          if (!removed) {
            arr.splice(x, 1);
            removed = true;
          }
        } else {
          arr.splice(x, 1);
          removed = true;
        }
      }
    })(fallback);
    if (!verifyScript(fallback, level).ok) {
      return { script: fallback, note: 'A block was missing from the script.', bugKind: 'remove' };
    }
    return { script: solution, note: '', bugKind: 'none' };
  }

  /* ===== Public run builder ===== */

  function makeStage(kind, seed, index, options) {
    var rng = rngFor(seed + '|' + kind + '|' + index);
    var used = options && options.used;
    var family = chooseFamily(kind, index, rng, used);
    var tier = index;
    var level = TEMPLATES[family](rng, tier);
    level.gen = true;
    level.family = family;
    level.stage = index;

    // Defensive guarantee: a template must always be solvable by construction.
    if (!verifyScript(level.solution, level).ok) {
      level = tmplVarsBasic(rngFor('fallback|' + seed + '|' + index), tier);
      level.gen = true;
      level.family = level.family || 'vars-basic';
      level.stage = index;
    }

    if (kind === 'bug') {
      var broken = makeBroken(level, rng);
      level.broken = broken.script;
      level.fixNote = broken.note;
      level.bugKind = broken.bugKind;
      level.t = 'Bug Hunt · ' + level.t;
      level.df = 'Bug';
      level.learn = '<b>Bug Hunter:</b> an AI rival wrote the script you see below, but it fails at least one test. Read it like code, spot the mistake, fix it, then press Run. ' + level.learn;
      level.hints = [
        'One block or number in this script is wrong. Run it and watch where the robot stops or what it says.',
        broken.bugKind === 'swap'
          ? 'Two blocks are in the wrong order. One of them uses a box before it has been filled.'
          : 'Compare each number and condition with the mission. One value was changed from the working script.',
        'Rival\'s bug: ' + broken.note + ' Fix it, then press Run.'
      ];
    }
    return level;
  }

  function createRun(kind, seed, options) {
    options = options || {};
    kind = kind === 'daily' ? 'daily' : kind === 'bug' ? 'bug' : 'seed';
    if (kind === 'daily') {
      seed = dailySeed(seed);
    } else {
      var norm = normalizeSeed(seed);
      seed = norm || randomSeed();
    }
    var count = options.count || (kind === 'seed' ? 5 : 3);
    var used = new Set();
    var stages = [];
    for (var i = 0; i < count; i++) {
      var level = makeStage(kind, seed, i, { used: used });
      used.add(level.family);
      stages.push({
        gen: level,
        timeLimitMs: kind === 'daily' ? 110000 : kind === 'bug' ? 90000 : 100000
      });
    }
    return {
      kind: kind,
      seed: seed,
      stages: stages,
      title: kind === 'daily' ? 'Daily Protocol' : kind === 'bug' ? 'Bug Hunter' : 'Seed Run'
    };
  }

  // Re-check a submitted script against the room regenerated from the seed.
  function verifyRunSeed(kind, seed, index, script) {
    // Reconstruct the family sequence deterministically.
    var runKind = kind === 'daily' ? 'daily' : kind === 'bug' ? 'bug' : 'seed';
    var runSeed = runKind === 'daily' ? dailySeed(seed) : (normalizeSeed(seed) || seed);
    var count = runKind === 'seed' ? 5 : 3;
    var used = new Set();
    for (var i = 0; i <= index && i < count; i++) {
      var rng = rngFor(runSeed + '|' + runKind + '|' + i);
      var family = chooseFamily(runKind, i, rng, used);
      used.add(family);
      if (i === index) {
        var level = TEMPLATES[family](rng, i);
        level.gen = true;
        level.family = family;
        level.stage = i;
        return verifyScript(script, level);
      }
    }
    return { ok: false, results: [] };
  }

  var api = {
    version: 1,
    hashStr: hashStr,
    mulberry32: mulberry32,
    rngFor: rngFor,
    normalizeSeed: normalizeSeed,
    randomSeed: randomSeed,
    dailySeed: dailySeed,
    materialize: materialize,
    simulateCase: simulateCase,
    verifyScript: verifyScript,
    verify: verifyScript,
    verifyRunSeed: verifyRunSeed,
    createRun: createRun,
    makeStage: makeStage,
    makeBroken: makeBroken,
    countSpecs: countSpecs,
    casesOf: casesOf,
    familyNames: FAMILY_NAMES,
    templateFamilies: Object.keys(TEMPLATES)
  };

  root.TLP_SEEDED = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
