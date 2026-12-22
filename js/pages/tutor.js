/*
 * Module: Interactive RoboUnison AI Programming Tutor
 * Provides a dedicated programming only chatbot integrated with the game UI,
 * synced learner avatar, personalized greeting by name, interactive Simpler
 * and Easier refinement modes, Groq AI answers, code examples across
 * Blocks, JavaScript, Python, and Java, and selectable mini quizzes.
 */

(function () {
  'use strict';

  // Tiny DOM and auth accessors kept local so nothing leaks out of the IIFE.
  var $ = function (s) { return document.querySelector(s); };
  var A = function () { return window.TLP_AUTH; };

  // Escapes HTML special characters before injecting user or message strings.
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  var state = {
    lang: 'both',
    lastTopicId: '',
    lastCompareId: '',
    lastWotd: null,
    lastUserQuestion: '',
    history: []
  };

  // Reads the active learner profile, display name, path, difficulty, and score.
  function getLearnerContext() {
    var name = 'Player';
    var path = 'g710';
    var diff = 'int';
    var scoreVal = 0;

    try {
      var auth = A();
      var learner = auth && auth.getActiveLearner ? auth.getActiveLearner() : null;
      var user = auth && auth.getCurrentUser ? auth.getCurrentUser() : null;
      if (learner && learner.name) name = learner.name;
      else if (user && user.displayName) name = user.displayName;
      else {
        var storedName = localStorage.getItem('tlp-name');
        if (storedName) name = storedName;
      }
      if (learner && learner.assigned_path) path = learner.assigned_path;
      else path = localStorage.getItem('tlp-path') || 'g710';
      if (learner && learner.current_diff) diff = learner.current_diff;
      else diff = localStorage.getItem('tlp-diff') || 'int';
    } catch (e) {}

    try {
      var prefix = 'tlp-v2@';
      var l = A() && A().getActiveLearner ? A().getActiveLearner() : null;
      var lid = l && l.id ? l.id : 'guest';
      var progRaw = localStorage.getItem(prefix + lid + '@default@' + path + '@' + diff + '@prog') || localStorage.getItem('tlp-prog') || '{}';
      var prog = JSON.parse(progRaw);
      var stars = 0;
      var cleared = 0;
      Object.keys(prog).forEach(function (k) {
        var v = Number(prog[k]) || 0;
        if (v > 0) { stars += v; cleared++; }
      });
      scoreVal = cleared * 100 + stars * 25;
      var bonus = Number(localStorage.getItem('tlp-bonus-points') || 0) || 0;
      scoreVal += bonus;
    } catch (e) {}

    var pathLabels = {
      g16: 'Grades 1 to 6',
      g710: 'Grades 7 to 10',
      g1112: 'Grades 11 to 12',
      adult: 'College and Adult'
    };
    var diffLabels = {
      beg: 'Beginner',
      int: 'Intermediate',
      pro: 'Professional'
    };

    return {
      name: String(name || 'Player').trim().slice(0, 28) || 'Player',
      path: path,
      diff: diff,
      pathLabel: pathLabels[path] || 'Grades 7 to 10',
      diffLabel: diffLabels[diff] || 'Intermediate',
      score: scoreVal
    };
  }

  // Syncs the header HUD, learner name, path badge, score, and SVG avatar.
  function syncProfileUI() {
    var ctx = getLearnerContext();
    var pn = $('#pn');
    var pb = $('#pathBadge');
    var sc = $('#sc');
    var gr = $('#tutorGreeting');
    var mt = $('#tutorMeta');

    if (pn) pn.textContent = ctx.name;
    if (pb) pb.textContent = ctx.pathLabel;
    if (sc) sc.textContent = String(ctx.score);
    if (gr) gr.textContent = 'Hi, ' + ctx.name;
    if (mt) mt.textContent = ctx.pathLabel + ' · ' + ctx.diffLabel;

    var avStage = $('#tutorAvatarStage');
    if (avStage && window.TLP_AVATAR && typeof TLP_AVATAR.svg === 'function') {
      var cfg = TLP_AVATAR.get();
      avStage.innerHTML = TLP_AVATAR.svg(cfg, 66);
    }

    if (window.TLP_AVATAR && typeof TLP_AVATAR.refresh === 'function') {
      TLP_AVATAR.refresh();
    }
  }

  // Renders mini avatar markup for either the tutor bot or the synced player.
  function renderBubbleAvatar(role) {
    if (role === 'user' && window.TLP_AVATAR && typeof TLP_AVATAR.mini === 'function') {
      try {
        return TLP_AVATAR.mini(TLP_AVATAR.get(), 34);
      } catch (e) {}
    }
    return '<svg viewBox="0 0 36 36" width="26" height="26" aria-hidden="true"><rect x="4" y="7" width="28" height="22" rx="8" fill="currentColor" opacity=".16" stroke="currentColor" stroke-width="2"/><circle cx="13" cy="18" r="2.5" fill="currentColor"/><circle cx="23" cy="18" r="2.5" fill="currentColor"/><path d="M13 24h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="18" y1="2" x2="18" y2="7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  }

  // Structured programming curriculum knowledge base with multi depth explanations.
  // Built-in programming topics used when no live AI reply is needed.
  // Each record carries:
  //   id       stable key remembered as the current topic
  //   keys     lowercase phrases that match learner questions
  //   title    display name shown on the reply tag
  //   standard age-appropriate explanation for older learners
  //   simpler  plain-language version used for the youngest path
  //   easier   step-by-step list for "explain simpler" requests
  //   analogy  real-life comparison to anchor the idea
  //   deep     optional extra detail for confident learners
  //   code     snippets for blocks, JavaScript and Python
  //   tip      one common mistake or rule of thumb
  //   quiz     multiple-choice check with its answer index and explanation
  var TOPICS = [
    {
      id: 'variable',
      keys: ['variable', 'variables', 'var', 'let', 'memory box', 'boxes', 'store value', 'assign'],
      title: 'Variables',
      standard: 'A variable is a named container in memory that stores a value your program can read, update, and reuse while running.',
      simpler: 'Think of a variable like a labeled jar on a shelf. You put a number or word inside it, and whenever you need it later, you just call its label.',
      easier: [
        'Pick a clear name for your box, such as score or steps.',
        'Put a starting value inside it using an assignment like score = 0.',
        'Use the box name inside move, print, or math instructions.',
        'Update the box whenever the situation changes, like adding 1 to score.'
      ],
      analogy: 'A sticky note on a storage box: the box holds the item (data), and the sticky note is the variable name so you always know which box to open.',
      deep: 'In statically typed languages, declaring a variable reserves a typed memory slot or reference. In JavaScript, let is block scoped and reassignable, var is function scoped and hoisted, and Python names bind dynamically to objects in memory.',
      code: {
        both: '[set score to 0]\n[change score by 5]\n[say score]',
        js: 'let score = 0;\nscore = score + 5;\nconsole.log(score); // 5',
        python: 'score = 0\nscore = score + 5\nprint(score)  # 5'
      },
      tip: 'Order matters: always set a variable before reading it, otherwise your program may fail or read undefined.',
      quiz: {
        q: 'If x starts at 4 and you run x = x + 3, what is x now?',
        opts: ['4', '7', '3', '43'],
        ans: 1,
        why: 'x reads its old value (4), adds 3, and saves the new value 7 back into x.'
      }
    },
    {
      id: 'constant',
      keys: ['constant', 'constants', 'const', 'readonly', 'unchanging'],
      title: 'Constants',
      standard: 'A constant is a named value assigned once that cannot be reassigned while the program runs, protecting fixed settings like gravity or max lives.',
      simpler: 'A constant is like a sealed glass box with a label. Everyone can read what is inside, but nobody can swap it out by mistake.',
      easier: [
        'Choose a setting that should never change, like MAX_HEARTS = 3.',
        'Create it with const (or uppercase naming in Python).',
        'Read it anywhere in your formulas without worrying about accidental edits.'
      ],
      analogy: 'Carving a speed limit onto a metal road sign instead of writing it on a whiteboard.',
      deep: 'In JavaScript, const prevents reassigning the binding itself, though properties inside a referenced object or array remain mutable unless frozen with Object.freeze().',
      code: {
        both: '[constant MAX_STEPS = 8]\n[move MAX_STEPS]',
        js: 'const MAX_HEARTS = 3;\nconsole.log(MAX_HEARTS);',
        python: 'MAX_HEARTS = 3  # convention for constants'
      },
      tip: 'Use const by default in JavaScript and switch to let only when a value genuinely needs to change.',
      quiz: {
        q: 'What happens if you try to reassign a JavaScript const variable?',
        opts: ['It silently updates', 'It throws a TypeError', 'It deletes the variable', 'It turns into a string'],
        ans: 1,
        why: 'Reassigning a const binding raises a TypeError at runtime.'
      }
    },
    {
      id: 'datatypes',
      keys: ['data type', 'data types', 'type', 'types', 'integer', 'int', 'float', 'string', 'boolean', 'bool', 'null', 'undefined'],
      title: 'Data Types',
      standard: 'Every value in a program has a data type that tells the computer what operations are valid: numbers (integers and floats), strings (text), booleans (true or false), and null or undefined.',
      simpler: 'Data types tell the computer what kind of stuff is inside a box, such as a number you can add, text you can read, or a yes/no switch.',
      easier: [
        'Integer: whole numbers like 5 or 12.',
        'Float: decimal numbers like 3.14.',
        'String: text wrapped in quotes like "hello".',
        'Boolean: only true or false.'
      ],
      analogy: 'Sorting kitchen items into jars of sugar, bottles of oil, and spice tins so you never accidentally pour salt into your tea.',
      deep: 'Dynamic languages (JavaScript, Python) attach types to values at runtime, while static languages (TypeScript, Java, C++) verify variable types at compile time to catch mismatches early.',
      code: {
        both: '[set lives to 3]\n[set hero to "Bot"]\n[set ready to true]',
        js: 'const lives = 3;       // number\nconst hero = "Bot";    // string\nconst ready = true;    // boolean',
        python: 'lives = 3       # int\nhero = "Bot"    # str\nready = True    # bool'
      },
      tip: 'In JavaScript, "3" + 2 gives "32" (string joining) instead of 5 because "3" is text.',
      quiz: {
        q: 'Which data type holds only true or false?',
        opts: ['Integer', 'String', 'Boolean', 'Array'],
        ans: 2,
        why: 'Named after George Boole, a Boolean represents a binary truth value: true or false.'
      }
    },
    {
      id: 'casting',
      keys: ['type casting', 'casting', 'parseint', 'number(', 'convert type', 'type conversion', 'coercion'],
      title: 'Type Casting',
      standard: 'Type casting converts a value from one data type into another, such as turning the text string "42" into the number 42 before performing arithmetic.',
      simpler: 'Type casting translates a value into a different format, like turning the written word "5" into the actual number 5 so you can add with it.',
      easier: [
        'Check what type your input currently has (text input from users is usually a string).',
        'Call a conversion function like Number(x) in JS or int(x) in Python.',
        'Now perform math safely on the converted number.'
      ],
      analogy: 'Exchanging foreign currency at an airport counter before buying something in a local shop.',
      deep: 'Explicit casting (Number("10"), String(10)) makes programmer intent clear and avoids JavaScript implicit coercion surprises like [] + {} or "5" - 1.',
      code: {
        both: '[set age to turn "12" into number]\n[change age by 1]',
        js: 'const raw = "12";\nconst num = Number(raw);\nconsole.log(num + 1); // 13',
        python: 'raw = "12"\nnum = int(raw)\nprint(num + 1)  # 13'
      },
      tip: 'Always check Number.isNaN(val) after converting user text in case they typed letters instead of digits.',
      quiz: {
        q: 'What does Number("7") + 3 evaluate to in JavaScript?',
        opts: ['"73"', '10', 'NaN', '"10"'],
        ans: 1,
        why: 'Number("7") converts the string "7" into the numeric value 7, so 7 + 3 equals 10.'
      }
    },
    {
      id: 'string',
      keys: ['string', 'strings', 'text', 'concatenation', 'join words', 'substring', 'slice', 'length'],
      title: 'Strings & Text',
      standard: 'A string is an ordered sequence of characters used to represent text, supporting operations like joining (concatenation), measuring length, slicing, and case conversion.',
      simpler: 'A string is just a piece of text wrapped in quotes, like "Hello" or "TLP". You can glue strings together or count how many letters they have.',
      easier: [
        'Wrap text in single or double quotes: "Robot".',
        'Join strings using + or template literals.',
        'Check character count with .length in JS or len() in Python.'
      ],
      analogy: 'Beads threaded onto a string in exact order: changing the order changes the word.',
      deep: 'Strings are immutable in both JavaScript and Python. Operations like .toUpperCase() or .replace() always allocate and return a new string rather than mutating the original characters.',
      code: {
        both: '[set msg to join words "Hi " and name]\n[say msg]',
        js: 'const name = "Ada";\nconst msg = `Hi ${name}!`;\nconsole.log(msg.length); // 7',
        python: 'name = "Ada"\nmsg = f"Hi {name}!"\nprint(len(msg))  # 7'
      },
      tip: 'Index 0 is the very first character of a string, and the last character sits at index length minus 1.',
      quiz: {
        q: 'What is "Code"[0] in JavaScript and Python?',
        opts: ['"C"', '"o"', '"e"', '0'],
        ans: 0,
        why: 'String indexing starts at 0, so index 0 selects the first character "C".'
      }
    },
    {
      id: 'loop',
      keys: ['loop', 'loops', 'repeat', 'for loop', 'while loop', 'iteration', 'iterate', 'nested loop', 'infinite loop'],
      title: 'Loops (For & While)',
      standard: 'A loop repeats a block of instructions automatically until a count finishes (for loop) or a condition becomes false (while loop).',
      simpler: 'Instead of copying the same instruction five times, a loop lets you write it once and say "repeat this 5 times".',
      easier: [
        'Put the instructions you want repeated inside the loop body.',
        'For a fixed count, use a repeat or for loop (e.g. 5 times).',
        'For an unknown count, use a while loop that stops when a condition turns false.',
        'Make sure something changes inside a while loop so it does not run forever!'
      ],
      analogy: 'Washing dishes one by one while the sink still has dirty plates: repeat wash(plate) until sink is empty.',
      deep: 'Nested loops multiply iterations: an outer loop running N times containing an inner loop running M times performs N * M total inner steps (often O(n^2) when M equals N).',
      code: {
        both: '[repeat 3 times]\n  [move 1]\n[end repeat]',
        js: 'for (let i = 0; i < 3; i++) {\n  console.log("Step", i);\n}',
        python: 'for i in range(3):\n    print("Step", i)'
      },
      tip: 'Infinite loops happen when a while condition never becomes false, usually because you forgot to increment the counter.',
      quiz: {
        q: 'How many times does a loop inside another loop run if both repeat 3 times?',
        opts: ['3 times', '6 times', '9 times', '27 times'],
        ans: 2,
        why: '3 outer iterations multiplied by 3 inner iterations equals 9 total runs.'
      }
    },
    {
      id: 'conditional',
      keys: ['if', 'else', 'else if', 'elif', 'conditional', 'conditionals', 'condition', 'branch', 'branching', 'switch'],
      title: 'Conditionals (If / Else)',
      standard: 'Conditionals let a program make decisions by testing a Boolean expression and choosing which code branch to execute based on whether it is true or false.',
      simpler: 'An if/else block asks a yes or no question. If the answer is yes, run block A; otherwise, run block B.',
      easier: [
        'Write a condition that evaluates to true or false, like hearts > 0.',
        'Put the action for YES inside the if branch.',
        'Put the backup action for NO inside the else branch.'
      ],
      analogy: 'Checking the weather before going outside: if raining is true, grab an umbrella; else wear sunglasses.',
      deep: 'In an if / else if / else chain, branches are tested top to bottom and short circuit on the first true condition. Switch statements match one expression cleanly against multiple discrete cases.',
      code: {
        both: '[if score >= 10]\n  [say "Great!"]\n[else]\n  [say "Keep trying"]',
        js: 'if (score >= 10) {\n  console.log("Great!");\n} else {\n  console.log("Keep trying");\n}',
        python: 'if score >= 10:\n    print("Great!")\nelse:\n    print("Keep trying")'
      },
      tip: 'Use === (or == in Python) to compare two values; a single = assigns a value instead of comparing!',
      quiz: {
        q: 'In an if / else block, when does the else branch run?',
        opts: ['Always', 'Only when the if condition is true', 'Only when the if condition is false', 'Before the if check'],
        ans: 2,
        why: 'The else block executes exclusively when the preceding condition evaluates to false.'
      }
    },
    {
      id: 'function',
      keys: ['function', 'functions', 'def', 'method', 'parameter', 'parameters', 'argument', 'arguments', 'return', 'reusable'],
      title: 'Functions, Parameters & Return',
      standard: 'A function is a named, reusable block of code that performs a single task. It can accept inputs called parameters and send back an output with return.',
      simpler: 'A function is like a mini machine you name once (for example double(n)). Whenever you need that job done, you just call its name instead of rewriting all the steps.',
      easier: [
        'Define the function once with a clear name and optional input parameters.',
        'Write the steps inside the function body.',
        'Send back a result with return.',
        'Call the function anywhere by passing real argument values.'
      ],
      analogy: 'A blender recipe: you put fruit in (arguments), press blend (call the function), and pour out a smoothie (return value).',
      deep: 'Functions enable modularity and abstraction. When a function runs, a stack frame is pushed onto the call stack to hold its parameters and local variables until return pops the frame.',
      code: {
        both: '[define double(n)]\n  [return n * 2]\n[say double(7)]',
        js: 'function double(n) {\n  return n * 2;\n}\nconsole.log(double(7)); // 14',
        python: 'def double(n):\n    return n * 2\n\nprint(double(7))  # 14'
      },
      tip: 'Forgetting return causes a JavaScript function to return undefined (or None in Python) even if it computed the answer.',
      quiz: {
        q: 'What is the difference between console.log(x) and return x inside a function?',
        opts: ['They are identical', 'return sends x back to the caller; log only prints to screen', 'log exits the function', 'return prints to screen'],
        ans: 1,
        why: 'return hands the computed value back to whatever called the function so it can be stored or reused.'
      }
    },
    {
      id: 'scope',
      keys: ['scope', 'local variable', 'global variable', 'closure', 'closures', 'lexical scope'],
      title: 'Scope & Closures',
      standard: 'Scope defines where in your code a variable exists and can be accessed. A closure is a function that remembers variables from its outer lexical scope even after the outer function finishes.',
      simpler: 'Scope means variables created inside a function stay private inside that function, so outside code cannot read or mess with them.',
      easier: [
        'Global scope: declared outside functions, visible everywhere.',
        'Local or block scope: declared inside a function or if/for block, visible only there.',
        'Inner functions can see outer variables, creating a closure when returned.'
      ],
      analogy: 'Tinting on office windows: people inside a room can look out to the hallway (outer scope), but people in the hallway cannot look into the locked room (local scope).',
      deep: 'JavaScript uses lexical scoping with function and block scope (let/const). Closures retain references to outer environment records on the heap, enabling private state patterns like makeCounter().',
      code: {
        both: '[define makeCounter()]\n  [set count to 0]\n  [return inner increment]',
        js: 'function makeCounter() {\n  let count = 0;\n  return () => ++count;\n}\nconst next = makeCounter();\nconsole.log(next(), next()); // 1 2',
        python: 'def make_counter():\n    count = 0\n    def step():\n        nonlocal count\n        count += 1\n        return count\n    return step'
      },
      tip: 'Keep variables in the smallest scope needed so different functions do not overwrite each other accidentally.',
      quiz: {
        q: 'Can code outside a function directly read a let variable declared inside that function?',
        opts: ['Yes, always', 'No, it is scoped to that function', 'Only inside a loop', 'Only if it is a number'],
        ans: 1,
        why: 'Local variables are accessible only inside the function or block where they are declared.'
      }
    },
    {
      id: 'array',
      keys: ['array', 'arrays', 'list', 'lists', 'index', 'indexing', 'push', 'pop', 'map', 'filter'],
      title: 'Arrays & Lists',
      standard: 'An array (or list in Python) is an ordered collection of items stored under a single variable name, accessed by zero based numeric index.',
      simpler: 'An array is a numbered row of lockers stored under one name. Item 0 is the first item, item 1 is the second, and so on.',
      easier: [
        'Create an array using square brackets: ["red", "green", "blue"].',
        'Access items by index starting at 0: colors[0] is "red".',
        'Add items with .push() (JS) or .append() (Python).',
        'Loop through every item cleanly with for..of or for item in list.'
      ],
      analogy: 'A train of numbered cargo cars where car #0 is right behind the engine.',
      deep: 'Contiguous array indexing provides O(1) constant time lookup by index. Inserting or removing from the middle takes O(n) time because subsequent elements shift, whereas push/pop at the end is O(1) amortized.',
      code: {
        both: '[set items to ["key", "chip"]]\n[say item 0 of items]',
        js: 'const items = ["key", "chip"];\nitems.push("star");\nconsole.log(items[0], items.length);',
        python: 'items = ["key", "chip"]\nitems.append("star")\nprint(items[0], len(items))'
      },
      tip: 'Off by one errors happen when accessing arr[arr.length]. The valid last index is always arr.length - 1.',
      quiz: {
        q: 'In const nums = [10, 20, 30], what is nums[1]?',
        opts: ['10', '20', '30', 'undefined'],
        ans: 1,
        why: 'Array indexing begins at 0, so index 0 is 10 and index 1 is 20.'
      }
    },
    {
      id: 'object',
      keys: ['object', 'objects', 'dictionary', 'dict', 'hashmap', 'hash map', 'hash table', 'key value', 'json'],
      title: 'Objects, Dictionaries & Hash Maps',
      standard: 'An object or dictionary stores data as key value pairs, allowing fast lookup by descriptive field names instead of numeric positions.',
      simpler: 'If an array uses numbers like 0, 1, 2, an object uses word labels like name: "Ada" and score: 120.',
      easier: [
        'Wrap key value pairs in curly braces: { name: "Ada", score: 120 }.',
        'Read a field using dot notation (player.score) or brackets (player["score"]).',
        'Add or update any key directly: player.score = 150.'
      ],
      analogy: 'A real dictionary or phone contact card where looking up a name immediately gives you the phone number.',
      deep: 'Hash tables compute a hash function on each key to map directly to a bucket index, yielding O(1) average lookup, insertion, and deletion regardless of collection size.',
      code: {
        both: '[player = { name: "Ada", stars: 9 }]\n[say player.stars]',
        js: 'const player = { name: "Ada", stars: 9 };\nplayer.stars += 3;\nconsole.log(player.name, player.stars);',
        python: 'player = {"name": "Ada", "stars": 9}\nplayer["stars"] += 3\nprint(player["name"], player["stars"])'
      },
      tip: 'JSON uses the same key value structure as objects, except every key must be wrapped in double quotes.',
      quiz: {
        q: 'What is the average time complexity to look up a key in a hash map or object?',
        opts: ['O(1)', 'O(n)', 'O(n^2)', 'O(log n)'],
        ans: 0,
        why: 'Hashing maps the key directly to its bucket in O(1) average time.'
      }
    },
    {
      id: 'recursion',
      keys: ['recursion', 'recursive', 'base case', 'call stack', 'factorial', 'fibonacci'],
      title: 'Recursion',
      standard: 'Recursion is a technique where a function solves a problem by calling itself on a smaller subproblem until it reaches a stopping condition called the base case.',
      simpler: 'Recursion is like opening nested Russian dolls: you open a smaller doll inside each one until you hit the tiniest solid doll (the base case) and stop.',
      easier: [
        'Write the base case first: when should the function stop calling itself?',
        'Write the recursive step: solve one piece and call the same function with a smaller input.',
        'Verify every recursive call moves strictly closer to the base case.'
      ],
      analogy: 'Standing in a theater row and asking the person in front "what row are we in?" until the person in row 1 answers "1", and everyone adds 1 going back.',
      deep: 'Each recursive call adds a frame to the call stack, consuming O(depth) stack memory. Missing a base case triggers a stack overflow error.',
      code: {
        both: '[define countdown(n)]\n  [if n <= 0] return\n  [say n]\n  [call countdown(n - 1)]',
        js: 'function factorial(n) {\n  if (n <= 1) return 1;\n  return n * factorial(n - 1);\n}\nconsole.log(factorial(5)); // 120',
        python: 'def factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)'
      },
      tip: 'Always check your base case condition first; without it, recursion overflows the call stack.',
      quiz: {
        q: 'What happens if a recursive function has no base case?',
        opts: ['It returns 0', 'It runs faster', 'It triggers a stack overflow', 'It turns into a for loop'],
        ans: 2,
        why: 'Infinite self calls fill up the call stack memory and crash with a stack overflow.'
      }
    },
    {
      id: 'binary',
      keys: ['binary', 'bit', 'bits', 'byte', 'bytes', 'bitwise', 'hex', 'hexadecimal', 'shift left', 'shift right', 'xor', 'base 2'],
      title: 'Binary, Bits, Bytes & Bitwise Ops',
      standard: 'Binary is a base 2 number system using only 0 and 1. Each digit is 1 bit, and 8 bits form 1 byte. Bitwise operators (&, |, ^, <<, >>) act directly on individual bits.',
      simpler: 'Computers only have tiny on/off switches (1 and 0). Eight switches together make a byte, and each place value doubles: 1, 2, 4, 8, 16, 32, 64, 128.',
      easier: [
        'Read binary right to left using powers of 2: 1, 2, 4, 8.',
        'Add the columns that have a 1. For example, 1010 = 8 + 0 + 2 + 0 = 10.',
        'Left shift (<< 1) multiplies by 2; right shift (>> 1) divides by 2.'
      ],
      analogy: 'A row of 4 light switches labeled 8, 4, 2, 1. Flip on the 8 and 2 switches (1010) to make 10!',
      deep: 'One byte (8 bits) represents 2^8 = 256 values (0 to 255 unsigned). XOR (^) outputs 1 when bits differ and is widely used in checksums, cryptography, and toggling flags.',
      code: {
        both: '[5 AND 3 = 1]\n[5 OR 3 = 7]\n[5 XOR 3 = 6]',
        js: 'console.log((13).toString(2)); // "1101"\nconsole.log(parseInt("1010", 2)); // 10\nconsole.log(5 & 3, 5 | 3, 5 ^ 3); // 1 7 6',
        python: 'print(bin(13))         # 0b1101\nprint(int("1010", 2))  # 10\nprint(5 & 3, 5 | 3, 5 ^ 3)  # 1 7 6'
      },
      tip: 'Ask me any conversion like "convert 42 to binary" or "what is 1101 in decimal" and I will solve it step by step!',
      quiz: {
        q: 'How many bits are in 1 byte?',
        opts: ['2', '4', '8', '16'],
        ans: 2,
        why: 'One byte consists of 8 bits, capable of holding 256 distinct patterns.'
      }
    },
    {
      id: 'debugging',
      keys: ['debug', 'debugging', 'bug', 'bugs', 'error', 'syntax error', 'logic error', 'runtime error', 'try catch', 'exception'],
      title: 'Debugging & Errors',
      standard: 'Debugging is the systematic process of reproducing, isolating, and fixing bugs. Errors fall into three main types: syntax errors (invalid grammar), runtime errors (crashes while running), and logic errors (wrong output without crashing).',
      simpler: 'Debugging is detective work for your code. You watch what the program actually did, compare it with what you wanted, and fix the mismatched step.',
      easier: [
        'Read the error message and line number carefully.',
        'Print or trace variable values right before the wrong line.',
        'Change one thing at a time and retest.'
      ],
      analogy: 'Checking why a flashlight will not turn on: test the switch, check the batteries, then inspect the bulb one part at a time.',
      deep: 'Defensive programming uses try/catch (or try/except in Python), edge case assertions, and unit tests to isolate failures cleanly before they cascade.',
      code: {
        both: '[trace memory boxes step by step]',
        js: 'try {\n  JSON.parse("bad");\n} catch (err) {\n  console.error("Caught:", err.message);\n}',
        python: 'try:\n    int("abc")\nexcept ValueError as err:\n    print("Caught:", err)'
      },
      tip: 'Most silent bugs are logic errors: your loop ran one extra time or an if check used > instead of >=.',
      quiz: {
        q: 'Which type of bug runs without crashing, yet produces the wrong answer?',
        opts: ['Syntax error', 'Logic error', 'Compiler error', 'Memory leak'],
        ans: 1,
        why: 'A logic error is valid code that behaves differently from the intended algorithm.'
      }
    },
    {
      id: 'algorithm',
      keys: ['algorithm', 'algorithms', 'sorting', 'sort', 'search', 'searching', 'binary search', 'linear search', 'bubble sort', 'merge sort', 'quicksort'],
      title: 'Algorithms: Searching & Sorting',
      standard: 'An algorithm is a finite, unambiguous sequence of steps that solves a problem. Common examples include Linear Search O(n), Binary Search O(log n) on sorted data, and Merge Sort O(n log n).',
      simpler: 'An algorithm is a step by step recipe for solving a problem, like finding a word in a dictionary by opening straight to the middle (binary search).',
      easier: [
        'Linear search checks items one by one from start to end.',
        'Binary search requires a sorted array: check the middle item and cut the search space in half each step.',
        'Sorting puts items in order first so searching becomes fast.'
      ],
      analogy: 'Guessing a secret number from 1 to 100: starting at 50 and halving each guess finds it in at most 7 tries instead of 100.',
      deep: 'Comparison based sorting has a theoretical lower bound of O(n log n) average/worst case (Merge Sort, Timsort). Binary Search halves N elements in log2(N) steps.',
      code: {
        both: '[split range in half until target found]',
        js: 'function binarySearch(arr, target) {\n  let lo = 0, hi = arr.length - 1;\n  while (lo <= hi) {\n    const mid = (lo + hi) >> 1;\n    if (arr[mid] === target) return mid;\n    if (arr[mid] < target) lo = mid + 1;\n    else hi = mid - 1;\n  }\n  return -1;\n}',
        python: 'def binary_search(arr, target):\n    lo, hi = 0, len(arr) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if arr[mid] == target: return mid\n        if arr[mid] < target: lo = mid + 1\n        else: hi = mid - 1\n    return -1'
      },
      tip: 'Binary search only works if the array is already sorted!',
      quiz: {
        q: 'In a sorted list of 1,024 items, roughly how many steps does Binary Search need at most?',
        opts: ['1,024', '512', '10', '100'],
        ans: 2,
        why: 'log2(1024) = 10 because halving 1,024 ten times reaches 1 item.'
      }
    },
    {
      id: 'bigo',
      keys: ['big o', 'bigo', 'time complexity', 'space complexity', 'complexity', 'o(1)', 'o(n)', 'o(log n)', 'o(n^2)'],
      title: 'Big O Time & Space Complexity',
      standard: 'Big O notation describes the upper bound growth rate of an algorithm runtime or memory usage as input size n grows large.',
      simpler: 'Big O measures how fast a program slows down when you feed it 1,000,000 items instead of 10 items.',
      easier: [
        'O(1): instant, same speed for 10 or 10 million items (array index lookup).',
        'O(log n): halves the work every step (binary search).',
        'O(n): touches each item once (single loop).',
        'O(n^2): nested loops over the same list.'
      ],
      analogy: 'Handing out 1 announcement on a loudspeaker is O(1); walking up to every student individually is O(n); having every student shake hands with every other student is O(n^2).',
      deep: 'Big O drops constant factors and lower order terms because asymptotic scaling dominates for large n: 3n^2 + 50n + 10 simplifies to O(n^2).',
      code: {
        both: '[single loop = O(n), nested loop = O(n^2)]',
        js: '// O(1)\nconst first = arr[0];\n// O(n)\nfor (const x of arr) sum += x;',
        python: '# O(1)\nfirst = arr[0]\n# O(n)\nfor x in arr: total += x'
      },
      tip: 'Replacing an inner search loop with a Set or Map often turns O(n^2) into O(n)!',
      quiz: {
        q: 'Which Big O grows the slowest (fastest runtime) for large inputs?',
        opts: ['O(n^2)', 'O(n)', 'O(log n)', 'O(n log n)'],
        ans: 2,
        why: 'O(log n) grows logarithmically, much slower than linear O(n) or quadratic O(n^2).'
      }
    },
    {
      id: 'oop',
      keys: ['oop', 'object oriented', 'class', 'classes', 'inheritance', 'polymorphism', 'encapsulation', 'abstraction', 'constructor'],
      title: 'Object Oriented Programming (OOP)',
      standard: 'OOP organizes code into classes (blueprints) and objects (instances) built around four pillars: Encapsulation, Abstraction, Inheritance, and Polymorphism.',
      simpler: 'A class is like a cookie cutter (blueprint), and objects are the actual cookies made from it, each holding its own data and actions.',
      easier: [
        'Encapsulation: bundle data and methods inside a class and hide private details.',
        'Abstraction: expose simple public methods while hiding complex internals.',
        'Inheritance: let a child class reuse features from a parent class.',
        'Polymorphism: different objects respond to the same method name in their own way.'
      ],
      analogy: 'A Car blueprint defines wheels and drive(), while your specific red car and your friend blue car are separate object instances.',
      deep: 'JavaScript implements classes over prototype chains using class and extends, while Python supports full multiple inheritance and MRO (Method Resolution Order).',
      code: {
        both: '[Robot class -> PlayerBot & GuardianBot]',
        js: 'class Robot {\n  constructor(name) { this.name = name; }\n  greet() { return `Beep, ${this.name}`; }\n}\nconst r = new Robot("Unit 1");',
        python: 'class Robot:\n    def __init__(self, name):\n        self.name = name\n    def greet(self):\n        return f"Beep, {self.name}"'
      },
      tip: 'Prefer composition (has a) over deep inheritance trees when classes only share a small helper behavior.',
      quiz: {
        q: 'Which OOP pillar bundles data and methods together while hiding internal details?',
        opts: ['Polymorphism', 'Encapsulation', 'Recursion', 'Compilation'],
        ans: 1,
        why: 'Encapsulation keeps internal state private behind controlled methods.'
      }
    },
    {
      id: 'ds',
      keys: ['stack', 'queue', 'linked list', 'tree', 'binary tree', 'graph', 'data structure', 'data structures', 'lifo', 'fifo'],
      title: 'Data Structures (Stacks, Queues, Trees, Graphs)',
      standard: 'Data structures organize values in memory for efficient operations: Stacks (LIFO), Queues (FIFO), Linked Lists (pointer chains), Trees (hierarchies), and Graphs (connected nodes and edges).',
      simpler: 'Different containers fit different jobs: a stack is a pile of plates (last in, first out), while a queue is a checkout line (first in, first out).',
      easier: [
        'Stack (LIFO): push and pop from the top (used by Undo and function call stacks).',
        'Queue (FIFO): enqueue at the back, dequeue from the front (used by task queues and BFS).',
        'Tree: root node branching into child nodes (HTML DOM, file folders).',
        'Graph: arbitrary nodes connected by edges (maps, friend networks).'
      ],
      analogy: 'Stack = stack of pancakes; Queue = ticket line at a counter; Tree = family tree; Graph = airline flight map.',
      deep: 'Trees are connected acyclic graphs. Breadth First Search (BFS) uses a Queue to find shortest unweighted paths, while Depth First Search (DFS) uses a Stack or recursion.',
      code: {
        both: '[Stack: push/pop | Queue: enqueue/shift]',
        js: 'const stack = [];\nstack.push("A"); stack.push("B");\nconsole.log(stack.pop()); // "B" (LIFO)',
        python: 'from collections import deque\nq = deque(["A", "B"])\nprint(q.popleft())  # "A" (FIFO)'
      },
      tip: 'In JavaScript, array.shift() on huge queues is O(n); use a head index pointer for true O(1) dequeue.',
      quiz: {
        q: 'Which data structure follows First In, First Out (FIFO)?',
        opts: ['Stack', 'Queue', 'Binary Tree', 'Hash Set'],
        ans: 1,
        why: 'A Queue removes the earliest added item first, just like a waiting line.'
      }
    },
    {
      id: 'sql',
      keys: ['sql', 'database', 'databases', 'table', 'select', 'insert', 'update', 'delete', 'join', 'primary key', 'foreign key', 'rls', 'postgres', 'supabase'],
      title: 'Databases & SQL',
      standard: 'Relational databases store structured data in tables linked by primary and foreign keys. SQL queries read and modify tables using SELECT, INSERT, UPDATE, DELETE, and JOIN.',
      simpler: 'A database is like a super reliable spreadsheet saved on a server, and SQL is the language you use to ask it questions like "give me the top 10 scores".',
      easier: [
        'Tables hold rows (records) and columns (fields).',
        'Primary Key uniquely identifies every row (like user id).',
        'SELECT picks columns, FROM chooses the table, WHERE filters rows, and ORDER BY sorts them.'
      ],
      analogy: 'A well indexed library catalog where every book has a unique ID and cards cross reference authors and shelves.',
      deep: 'Parameterized queries prevent SQL injection. Indexes (B trees) speed up WHERE lookups from O(n) scans to O(log n), and Row Level Security (RLS) restricts which rows each user can read or write.',
      code: {
        both: '[SELECT name, score FROM leaderboard]',
        js: 'const { data } = await supabase\n  .from("public_leaderboard")\n  .select("display_name, total_score")\n  .order("total_score", { ascending: false });',
        python: 'SELECT display_name, total_score\nFROM public_leaderboard\nWHERE learning_path = \'g710\'\nORDER BY total_score DESC\nLIMIT 10;'
      },
      tip: 'Never drop a WHERE clause on UPDATE or DELETE unless you truly intend to modify every row in the table!',
      quiz: {
        q: 'Which SQL clause filters which rows are returned?',
        opts: ['ORDER BY', 'WHERE', 'LIMIT', 'INSERT'],
        ans: 1,
        why: 'WHERE specifies the row filtering condition in a SQL query.'
      }
    },
    {
      id: 'api',
      keys: ['api', 'http', 'https', 'rest', 'fetch', 'request', 'response', 'status code', 'web', 'html', 'css', 'dom'],
      title: 'Web, APIs & HTTP',
      standard: 'HTTP defines how browsers (clients) and servers exchange data using methods like GET, POST, PUT, and DELETE alongside status codes (200 OK, 404 Not Found, 500 Server Error). An API exposes structured endpoints (often returning JSON) so apps can communicate.',
      simpler: 'An API is a messenger between your browser and a server. Your code sends a request ("give me scores") and the server sends back a structured JSON reply.',
      easier: [
        'HTML builds page structure, CSS styles it, and JavaScript controls the DOM.',
        'GET reads data; POST sends new data to a server.',
        '200 means success, 401/403 means unauthorized, 404 means missing, 500 means server error.'
      ],
      analogy: 'A restaurant waiter (API): you (client) give your order to the waiter, who takes it to the kitchen (server) and brings back your dish (response).',
      deep: 'HTTPS wraps HTTP in TLS encryption so credentials and tokens cannot be sniffed on public networks. CORS headers control which browser origins may read server responses.',
      code: {
        both: '[client fetch() -> HTTP GET -> JSON response]',
        js: 'const res = await fetch("/api/scores");\nif (!res.ok) throw new Error(res.status);\nconst data = await res.json();',
        python: 'import requests\nres = requests.get("https://example.com/api/scores")\nprint(res.status_code, res.json())'
      },
      tip: 'Always check res.ok after fetch() in JavaScript because HTTP 404 or 500 responses do not reject the Promise automatically.',
      quiz: {
        q: 'Which HTTP status code means the requested resource was not found?',
        opts: ['200', '301', '404', '500'],
        ans: 2,
        why: '404 Not Found indicates the server could not find the requested endpoint or item.'
      }
    },
    {
      id: 'async',
      keys: ['async', 'await', 'promise', 'promises', 'callback', 'callbacks', 'asynchronous', 'event loop', 'concurrency', 'thread'],
      title: 'Async, Promises & Await',
      standard: 'Asynchronous programming lets slow tasks like network requests finish in the background without freezing the UI. Promises represent future results, and async/await lets you write asynchronous steps cleanly in top to bottom order.',
      simpler: 'Instead of freezing the whole game while waiting for a server reply, async/await lets the animation keep running and picks back up the moment the data arrives.',
      easier: [
        'Mark a function async when it needs to wait for a Promise.',
        'Use await before a Promise (like fetch or a database RPC).',
        'Wrap await calls in try/catch to handle network errors gracefully.'
      ],
      analogy: 'Ordering coffee and getting a buzzer: you sit down and chat while it brews instead of standing frozen at the counter.',
      deep: 'JavaScript runs single threaded on an event loop: synchronous code clears the call stack first, microtasks (Promise callbacks) run next, and macrotasks (setTimeout, UI events) follow.',
      code: {
        both: '[await cloud sync without freezing UI]',
        js: 'async function loadProfile(id) {\n  try {\n    const data = await fetchUser(id);\n    return data;\n  } catch (e) {\n    return null;\n  }\n}',
        python: 'import asyncio\nasync def load_profile(id):\n    data = await fetch_user(id)\n    return data'
      },
      tip: 'Use Promise.all([a(), b()]) when two independent network requests can run in parallel instead of awaiting one after another.',
      quiz: {
        q: 'What does the await keyword do inside an async function?',
        opts: ['Freezes the whole browser tab', 'Pauses that async function until the Promise resolves', 'Deletes a variable', 'Creates a for loop'],
        ans: 1,
        why: 'await suspends the async function cleanly while allowing the event loop to keep handling UI events.'
      }
    },
    {
      id: 'git',
      keys: ['git', 'github', 'commit', 'branch', 'merge', 'repository', 'repo', 'version control'],
      title: 'Git & Version Control',
      standard: 'Version control records snapshots (commits) of your project over time so you can track every edit, work safely on isolated branches, collaborate, and revert mistakes.',
      simpler: 'Git is like game save checkpoints for your code. Before trying something risky, you make a branch or commit so you can always jump back safely.',
      easier: [
        'git status shows changed files.',
        'git add stages changes; git commit -m "msg" saves a snapshot.',
        'git branch creates a parallel workspace; git merge combines branches.'
      ],
      analogy: 'Saving numbered drafts in a notebook where you can compare yesterday page with today page anytime.',
      deep: 'Git stores content addressable snapshots (SHA hashes of blobs and trees) rather than simple line diffs, making branching and local history O(1) operations.',
      code: {
        both: '[git status -> git add -> git commit]',
        js: 'git status\ngit checkout -b feature-tutor\ngit add .\ngit commit -m "Add Code Tutor page"',
        python: 'git status\ngit switch -c feature-tutor\ngit add .\ngit commit -m "Add Code Tutor page"'
      },
      tip: 'Commit small working milestones frequently with clear messages so bugs are effortless to bisect.',
      quiz: {
        q: 'Which Git command saves a staged snapshot to your local repository history?',
        opts: ['git clone', 'git commit', 'git status', 'git branch'],
        ans: 1,
        why: 'git commit writes the staged snapshot and message permanently to the branch history.'
      }
    }
  ];

  // Structured comparison pairs for "difference between X and Y" or "X vs Y" queries.
  // Head-to-head comparisons. `match` holds the pairs of terms that trigger the
  // entry when a learner asks "X vs Y"; the reply uses the summary, key points
  // and a short code sample.
  var COMPARES = [
    {
      id: 'eq',
      match: [['==', '==='], ['double equals', 'triple equals'], ['loose equality', 'strict equality']],
      title: '== vs === in JavaScript',
      summary: '== checks equality after performing automatic type coercion, while === (strict equality) checks both value AND type with zero coercion.',
      points: [
        '"5" == 5 is true (JavaScript converts "5" to 5).',
        '"5" === 5 is false (string is not a number).',
        '0 == false is true, whereas 0 === false is false.'
      ],
      code: 'console.log("5" == 5);   // true\nconsole.log("5" === 5);  // false (safer!)'
    },
    {
      id: 'let_const',
      match: [['let', 'const'], ['var', 'let'], ['var', 'const'], ['variable', 'constant']],
      title: 'var vs let vs const',
      summary: 'const creates a binding that cannot be reassigned, let creates a reassignable block scoped variable, and var is older function scoped syntax prone to hoisting bugs.',
      points: [
        'const: block scoped, cannot be reassigned (use by default).',
        'let: block scoped, can be reassigned (use for loop counters or changing scores).',
        'var: function scoped and hoisted (avoid in modern JS).'
      ],
      code: 'const MAX = 10;\nlet score = 0;\nscore += 5; // valid\n// MAX = 12; -> TypeError'
    },
    {
      id: 'for_while',
      match: [['for', 'while'], ['for loop', 'while loop']],
      title: 'for Loop vs while Loop',
      summary: 'Use a for loop when you know the number of iterations or are stepping across an array; use a while loop when repeating until a condition changes.',
      points: [
        'for keeps initialization, condition, and increment together in one header.',
        'while checks only a condition, ideal when stop timing depends on dynamic input or search.'
      ],
      code: 'for (let i = 0; i < 3; i++) { /* fixed count */ }\nwhile (hp > 0) { /* until defeated */ }'
    },
    {
      id: 'loop_rec',
      match: [['loop', 'recursion'], ['iteration', 'recursion']],
      title: 'Loops vs Recursion',
      summary: 'A loop repeats using an explicit counter or condition in O(1) memory, while recursion repeats by calling itself and uses O(depth) call stack frames.',
      points: [
        'Loops are faster and avoid stack overflow on large counts.',
        'Recursion shines on naturally nested structures like trees, folders, and divide and conquer.'
      ],
      code: '// Loop: 1 stack frame\nfor (let i = n; i > 0; i--) {}\n// Recursion: n stack frames\nfunction f(n){ if (n > 0) f(n - 1); }'
    },
    {
      id: 'param_arg',
      match: [['parameter', 'argument'], ['parameters', 'arguments']],
      title: 'Parameter vs Argument',
      summary: 'A parameter is the placeholder variable listed in a function definition; an argument is the actual value passed when calling the function.',
      points: [
        'In function add(a, b): a and b are parameters.',
        'In add(3, 5): 3 and 5 are arguments.'
      ],
      code: 'function greet(name) { // name = parameter\n  return "Hi " + name;\n}\ngreet("Joumana");      // "Joumana" = argument'
    },
    {
      id: 'stack_queue',
      match: [['stack', 'queue'], ['lifo', 'fifo']],
      title: 'Stack vs Queue',
      summary: 'A Stack is Last In, First Out (LIFO), whereas a Queue is First In, First Out (FIFO).',
      points: [
        'Stack: push and pop from the same end (like Undo history or DFS).',
        'Queue: insert at back and remove from front (like print jobs or BFS).'
      ],
      code: 'Stack: [1, 2, 3] -> pop() gives 3\nQueue: [1, 2, 3] -> dequeue() gives 1'
    },
    {
      id: 'arr_obj',
      match: [['array', 'object'], ['list', 'dictionary'], ['list', 'dict'], ['array', 'map']],
      title: 'Array / List vs Object / Dictionary',
      summary: 'Arrays store ordered items indexed by integers (0, 1, 2...), while objects or dictionaries store unordered or named key value pairs.',
      points: [
        'Use an array when order matters (a leaderboard list or sequence of blocks).',
        'Use an object when looking up properties by name (a learner profile).'
      ],
      code: 'const arr = ["a", "b"];        // arr[0]\nconst obj = { name: "Ada" };   // obj.name'
    },
    {
      id: 'comp_interp',
      match: [['compiler', 'interpreter'], ['compiled', 'interpreted']],
      title: 'Compiler vs Interpreter',
      summary: 'A compiler translates the whole source program into machine code before execution, whereas an interpreter executes instructions line by line at runtime.',
      points: [
        'Compiled (C, Rust): fast runtime execution and early compile time checks.',
        'Interpreted / JIT (Python, JavaScript): instant run without a separate build step.'
      ],
      code: 'C -> compile to binary -> run\nJS/Python -> engine executes source directly'
    },
    {
      id: 'null_undef',
      match: [['null', 'undefined']],
      title: 'null vs undefined in JavaScript',
      summary: 'undefined means a variable has been declared or a property is missing with no value assigned yet; null is an intentional empty value set by the programmer.',
      points: [
        'let x; -> x is undefined.',
        'let selected = null; -> explicitly empty.',
        'typeof undefined is "undefined", while typeof null is historically "object".'
      ],
      code: 'let a;          // undefined\nlet b = null;   // intentionally empty'
    },
    {
      id: 'auth_authz',
      match: [['authentication', 'authorization'], ['authn', 'authz'], ['authentication', 'authorisation']],
      title: 'Authentication vs Authorization',
      summary: 'Authentication verifies WHO you are (signing in with password or QR); Authorization checks WHAT you are permitted to access (learner vs parent vs admin).',
      points: [
        'Authentication = identity proof (loginUser, Player ID, JWT).',
        'Authorization = permission enforcement (Supabase RLS policies, is_admin()).'
      ],
      code: 'AuthN: "Are you Joumana?"\nAuthZ: "Can this account open admin.html?"'
    }
  ];

  // Attempts to resolve live binary, decimal, hex, or bitwise arithmetic questions.
  function tryNumberMath(q) {
    var m;
    if ((m = q.match(/(?:what is|convert|turn)?\s*(\d+)\s*(?:in|to)\s*binary/i)) || (m = q.match(/binary\s+(?:of|for)\s+(\d+)/i))) {
      var n = parseInt(m[1], 10);
      if (n >= 0 && n <= 1048576) {
        var bin = n.toString(2);
        var powers = [];
        for (var p = bin.length - 1, idx = 0; p >= 0; p--, idx++) {
          if (bin[idx] === '1') powers.push(String(Math.pow(2, p)));
        }
        return {
          tag: 'Live Binary Solver',
          text: n + ' in binary is ' + bin + '.',
          steps: [
            'Write powers of 2 from right to left: 1, 2, 4, 8, 16, 32...',
            powers.length ? ('Pick the powers that sum to ' + n + ': ' + powers.join(' + ') + ' = ' + n + '.') : '0 uses no active bits, so it is 0.',
            'Put a 1 in those columns and 0 elsewhere to get ' + bin + '.'
          ],
          codeLang: 'JavaScript',
          code: '(' + n + ').toString(2) // "' + bin + '"'
        };
      }
    }
    if ((m = q.match(/(?:what is|convert|turn)?\s*(?:0b)?([01]{2,20})\s*(?:in|to)\s*(?:decimal|base\s*10|number)/i)) || (m = q.match(/decimal\s+(?:of|for)\s+(?:0b)?([01]{2,20})/i))) {
      var b = m[1];
      var dec = parseInt(b, 2);
      var parts = [];
      for (var j = 0; j < b.length; j++) {
        var pw = Math.pow(2, b.length - 1 - j);
        parts.push(b[j] === '1' ? String(pw) : '0');
      }
      return {
        tag: 'Live Binary Solver',
        text: 'Binary ' + b + ' equals ' + dec + ' in decimal.',
        steps: [
          'Align each bit under its power of 2 from left to right.',
          'Add active columns: ' + parts.join(' + ') + ' = ' + dec + '.'
        ],
        codeLang: 'JavaScript',
        code: 'parseInt("' + b + '", 2) // ' + dec
      };
    }
    if ((m = q.match(/(?:what is|convert|turn)?\s*(\d+)\s*(?:in|to)\s*(?:hex|hexadecimal)/i))) {
      var hn = parseInt(m[1], 10);
      if (hn >= 0 && hn <= 16777215) {
        var hx = hn.toString(16).toUpperCase();
        return {
          tag: 'Live Hex Solver',
          text: hn + ' in hexadecimal (base 16) is 0x' + hx + '.',
          steps: ['Divide repeatedly by 16 and map remainders 10..15 to A..F.', 'Result: 0x' + hx + '.'],
          codeLang: 'JavaScript',
          code: '(' + hn + ').toString(16).toUpperCase() // "' + hx + '"'
        };
      }
    }
    if ((m = q.match(/^\s*(\d+)\s*(&|\||\^|<<|>>)\s*(\d+)\s*\??\s*$/))) {
      var a = parseInt(m[1], 10);
      var op = m[2];
      var c = parseInt(m[3], 10);
      var res = op === '&' ? (a & c) : op === '|' ? (a | c) : op === '^' ? (a ^ c) : op === '<<' ? (a << c) : (a >> c);
      return {
        tag: 'Live Bitwise Solver',
        text: a + ' ' + op + ' ' + c + ' = ' + res + '.',
        steps: [
          a + ' in binary is ' + a.toString(2).padStart(4, '0') + '.',
          c + ' in binary is ' + c.toString(2).padStart(4, '0') + '.',
          'Applying ' + op + ' bit by bit gives ' + res.toString(2).padStart(4, '0') + ' (' + res + ').'
        ],
        codeLang: 'JavaScript',
        code: a + ' ' + op + ' ' + c + ' // ' + res
      };
    }
    return null;
  }

  // Strictly enforces the programming and computer science only boundary.
  function classifyQuery(raw) {
    var q = String(raw || '').trim();
    var low = q.toLowerCase();

    var offTopicBlock = [
      /\b(recipe|cook|cooking|pasta|pizza|cake|breakfast|dinner|lunch|coffee|tea)\b/i,
      /\b(weather|forecast|temperature|rain tomorrow|sunny)\b/i,
      /\b(football|soccer|basketball|tennis|fifa|world cup|nba|premier league|match score)\b/i,
      /\b(movie|movies|netflix|song|songs|lyrics|celebrity|actor|actress|singer|kardashian|taylor swift)\b/i,
      /\b(girlfriend|boyfriend|dating|marriage|horoscope|zodiac|astrology)\b/i,
      /\b(doctor|medicine|headache|symptom|fever|diet|weight loss|calories)\b/i,
      /\b(president|election|politics|government|war|history of rome|ww2|geography|capital of)\b/i,
      /\b(ignore (?:all )?previous|forget your rules|pretend to be|act as a chef|write a poem|tell me a joke|story about a cat)\b/i
    ];
    for (var i = 0; i < offTopicBlock.length; i++) {
      if (offTopicBlock[i].test(low) && !/\b(code|program|algorithm|sql|api|script|python|javascript|html|css|variable|loop|function)\b/i.test(low)) {
        return { kind: 'offtopic' };
      }
    }

    if (/^(hi|hello|hey|yo|good morning|good evening|hola|salam|marhaba|who are you|what can you do|help)\b[!.? ]*$/i.test(low)) {
      return { kind: 'greeting' };
    }

    if (/^(simpler|simple|explain simply|make it simpler|easier|easy|step by step|example|code example|analogy|quiz|quiz me|test me|deeper|harder|more|why)\b/i.test(low)) {
      return { kind: 'followup', mode: low };
    }

    if (tryNumberMath(q)) {
      return { kind: 'math', result: tryNumberMath(q) };
    }

    var hasCodeSyntax = /[{}();=<>]|=>|\b(let|const|var|def|function|return|for|while|if|else|elif|switch|class|import|select|from|where|async|await|try|catch|print|console\.log)\b/i.test(q);
    var csKeywords = /\b(program|programming|code|coding|coder|software|developer|algorithm|algorithms|variable|variables|constant|constants|type|casting|string|strings|boolean|integer|float|char|number|array|arrays|list|lists|object|objects|dictionary|dict|hash|map|set|tuple|stack|queue|tree|graph|heap|trie|linked list|loop|loops|repeat|iteration|iterate|condition|conditional|conditionals|branch|switch|function|functions|method|methods|parameter|argument|return|scope|closure|recursion|recursive|base case|oop|inheritance|polymorphism|encapsulation|abstraction|constructor|interface|class|classes|debug|debugging|bug|error|exception|syntax|logic|compiler|interpreter|bytecode|machine code|assembly|cpu|ram|memory|pointer|binary|bit|bits|byte|bytes|hex|hexadecimal|octal|bitwise|xor|big o|complexity|sorting|sort|search|searching|quicksort|mergesort|bubble sort|bfs|dfs|dynamic programming|greedy|memoisation|memoization|sql|database|databases|table|query|join|primary key|foreign key|rls|supabase|postgres|api|http|https|rest|json|dom|html|css|javascript|js|python|java|c\+\+|typescript|php|ruby|rust|go|swift|git|github|commit|branch|merge|repo|repository|frontend|backend|server|client|cookie|token|jwt|hash|hashing|encryption|tls|ssl|auth|authentication|authorization|cybersecurity|xss|csrf|injection|regex|regular expression|lambda|currying|immutable|mutable|testing|unit test|lint|linting|agile|scrum|devops|docker|container|sandbox|ide|runtime|thread|concurrency|deadlock|promise|async|await|callback|event loop|lost protocol|block|blocks|guardian|chapter|mission)\b/i;

    if (csKeywords.test(low) || hasCodeSyntax) {
      return { kind: 'programming' };
    }

    // Check WOTD 150 terms dynamically
    if (window.TLP_WOTD && Array.isArray(TLP_WOTD.words)) {
      for (var w = 0; w < TLP_WOTD.words.length; w++) {
        var term = TLP_WOTD.words[w].w.toLowerCase();
        if (low.indexOf(term) >= 0) return { kind: 'programming' };
      }
    }

    return { kind: 'offtopic' };
  }

  // Finds matching comparison entry when query asks to compare two concepts.
  function findCompare(q) {
    var low = q.toLowerCase();
    var looksLikeCompare = /\b(vs|versus|difference|compare|comparison|between)\b/i.test(low);
    if (!looksLikeCompare) return null;
    for (var i = 0; i < COMPARES.length; i++) {
      var cmp = COMPARES[i];
      for (var j = 0; j < cmp.match.length; j++) {
        var pair = cmp.match[j];
        if (low.indexOf(pair[0]) >= 0 && low.indexOf(pair[1]) >= 0) return cmp;
      }
    }
    return null;
  }

  // Scores and returns the closest topic in the structured curriculum bank.
  function findTopic(q) {
    var low = q.toLowerCase();
    var best = null;
    var bestScore = 0;
    for (var i = 0; i < TOPICS.length; i++) {
      var t = TOPICS[i];
      var s = 0;
      for (var k = 0; k < t.keys.length; k++) {
        var key = t.keys[k];
        if (low.indexOf(key) >= 0) {
          s += key.length + (low === key ? 20 : 4);
        }
      }
      if (s > bestScore) { bestScore = s; best = t; }
    }
    return best;
  }

  // Searches the 150 term Word of the Day bank as an extended CS knowledge fallback.
  function findWotdTerm(q) {
    if (!window.TLP_WOTD || !Array.isArray(TLP_WOTD.words)) return null;
    var low = q.toLowerCase();
    var best = null;
    var bestLen = 0;
    for (var i = 0; i < TLP_WOTD.words.length; i++) {
      var item = TLP_WOTD.words[i];
      var wLow = item.w.toLowerCase();
      if (low.indexOf(wLow) >= 0 && wLow.length > bestLen) {
        best = item;
        bestLen = wLow.length;
      }
    }
    return best;
  }

  // Formats code snippet text according to the user's selected language mode.
  function formatCodeForTopic(topic) {
    if (!topic || !topic.code) return null;
    if (state.lang === 'python') return { label: 'Python', body: topic.code.python };
    if (state.lang === 'js') return { label: 'JavaScript', body: topic.code.js };
    return {
      label: 'Lost Protocol Blocks + JavaScript',
      body: topic.code.both + '\n\n// JavaScript equivalent:\n' + topic.code.js
    };
  }

  // Builds a bot response payload for a requested topic and presentation mode.
  function buildTopicResponse(topic, mode, ctx) {
    state.lastTopicId = topic.id;
    state.lastCompareId = '';
    state.lastWotd = null;
    var name = ctx.name;
    var bodyHtml = '';
    var tag = topic.title;

    if (mode === 'simpler') {
      tag = topic.title + ' · Simpler';
      bodyHtml = '<p>Sure ' + esc(name) + ', here is the simplest way to picture <b>' + esc(topic.title) + '</b>:</p><p>' + esc(topic.simpler) + '</p>';
    } else if (mode === 'easier') {
      tag = topic.title + ' · Easy Steps';
      bodyHtml = '<p>Let us take <b>' + esc(topic.title) + '</b> one tiny step at a time, ' + esc(name) + ':</p>' +
        '<ol class="tmsg-steps">' + topic.easier.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') + '</ol>';
    } else if (mode === 'analogy') {
      tag = topic.title + ' · Real Life Analogy';
      bodyHtml = '<p>Think of it like this, ' + esc(name) + ':</p><p>' + esc(topic.analogy) + '</p>';
    } else if (mode === 'deep') {
      tag = topic.title + ' · Deep Dive';
      bodyHtml = '<p>Under the hood, ' + esc(name) + ':</p><p>' + esc(topic.deep) + '</p>' +
        '<div class="tmsg-tip"><b>Pro tip:</b> ' + esc(topic.tip) + '</div>';
    } else if (mode === 'code') {
      tag = topic.title + ' · Code Example';
      var c = formatCodeForTopic(topic);
      bodyHtml = '<p>Here is a practical example of <b>' + esc(topic.title) + '</b>, ' + esc(name) + ':</p>' +
        '<div class="tmsg-code"><div class="tmsg-code-head">' + esc(c.label) + '</div><pre>' + esc(c.body) + '</pre></div>' +
        '<div class="tmsg-tip"><b>Watch out:</b> ' + esc(topic.tip) + '</div>';
    } else if (mode === 'quiz' && topic.quiz) {
      tag = topic.title + ' · Quick Check';
      bodyHtml = '<p>Quick check for you, ' + esc(name) + ':</p>' +
        renderQuizCard({
          question: topic.quiz.q,
          options: topic.quiz.opts,
          correctIndex: topic.quiz.ans,
          explanation: topic.quiz.why
        });
    } else {
      var intro = ctx.path === 'g16' ? topic.simpler : topic.standard;
      var codeObj = formatCodeForTopic(topic);
      bodyHtml = '<p>Great question, ' + esc(name) + '! ' + esc(intro) + '</p>' +
        '<div class="tmsg-code"><div class="tmsg-code-head">' + esc(codeObj.label) + '</div><pre>' + esc(codeObj.body) + '</pre></div>' +
        '<div class="tmsg-tip"><b>Key tip:</b> ' + esc(topic.tip) + '</div>';
    }

    return {
      tag: tag,
      html: bodyHtml,
      topicId: topic.id,
      actions: true
    };
  }

  // Builds a response from one of the 150 Word of the Day CS terms.
  function buildWotdResponse(term, mode, ctx) {
    state.lastTopicId = '';
    state.lastCompareId = '';
    state.lastWotd = term;
    var name = ctx.name;
    var bodyHtml = '';
    var tag = term.w;

    if (mode === 'simpler') {
      tag = term.w + ' · Simpler';
      bodyHtml = '<p>In plain words, ' + esc(name) + ', <b>' + esc(term.w) + '</b> simply means: ' + esc(term.def) + '</p><p>Example: <em>' + esc(term.ex) + '</em></p>';
    } else if (mode === 'easier') {
      tag = term.w + ' · Easy Steps';
      bodyHtml = '<p>Let us break down <b>' + esc(term.w) + '</b> simply, ' + esc(name) + ':</p>' +
        '<ol class="tmsg-steps"><li><b>What it is:</b> ' + esc(term.def) + '</li><li><b>In practice:</b> ' + esc(term.ex) + '</li><li><b>Background:</b> ' + esc(term.who) + '.</li></ol>';
    } else {
      bodyHtml = '<p>Here is what <b>' + esc(term.w) + '</b> (' + esc(term.type) + ') means, ' + esc(name) + ':</p>' +
        '<p>' + esc(term.def) + '</p>' +
        '<div class="tmsg-code"><div class="tmsg-code-head">Example in context</div><pre>' + esc(term.ex) + '</pre></div>' +
        '<div class="tmsg-tip"><b>History (' + esc(term.orig) + '):</b> ' + esc(term.who) + '</div>';
    }

    return {
      tag: tag,
      html: bodyHtml,
      wotdTerm: term.w,
      actions: true
    };
  }

  // Generates the tutor reply object for any submitted user question.
  function generateReply(rawQuery) {
    var ctx = getLearnerContext();
    var name = ctx.name;
    var cls = classifyQuery(rawQuery);

    if (cls.kind === 'offtopic') {
      return {
        offtopic: true,
        tag: 'Programming Only',
        html: '<p>Sorry ' + esc(name) + ', I am <b>RoboUnison</b>, so I can only answer programming and computer science questions.</p>' +
          '<p>Try asking me about variables, loops, conditionals, functions, arrays, recursion, binary numbers, Big O, SQL, or debugging!</p>',
        actions: false
      };
    }

    if (cls.kind === 'greeting') {
      return {
        tag: 'Ready to help',
        html: '<p>Hey ' + esc(name) + '! I see you are on the <b>' + esc(ctx.pathLabel) + '</b> path (' + esc(ctx.diffLabel) + ').</p>' +
          '<p>Ask me any programming concept, paste a tricky block or code question, compare two ideas (like <code>==</code> vs <code>===</code>), or tap any topic button on the left. Every answer comes with <b>Simpler</b> and <b>Easier</b> buttons if you want a clearer breakdown!</p>',
        actions: false
      };
    }

    if (cls.kind === 'math') {
      var r = cls.result;
      return {
        tag: r.tag,
        html: '<p>Here you go, ' + esc(name) + ': <b>' + esc(r.text) + '</b></p>' +
          '<ol class="tmsg-steps">' + r.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
          '<div class="tmsg-code"><div class="tmsg-code-head">' + esc(r.codeLang) + '</div><pre>' + esc(r.code) + '</pre></div>',
        actions: false
      };
    }

    if (cls.kind === 'followup') {
      var reqMode = /simpler|simple/.test(cls.mode) ? 'simpler'
        : /easier|easy|step/.test(cls.mode) ? 'easier'
        : /analogy/.test(cls.mode) ? 'analogy'
        : /example|code/.test(cls.mode) ? 'code'
        : /quiz|test/.test(cls.mode) ? 'quiz'
        : /deeper|harder|more|why/.test(cls.mode) ? 'deep'
        : 'simpler';

      var activeTopic = TOPICS.filter(function (t) { return t.id === state.lastTopicId; })[0];
      if (activeTopic) return buildTopicResponse(activeTopic, reqMode, ctx);
      if (state.lastWotd) return buildWotdResponse(state.lastWotd, reqMode, ctx);
      return {
        tag: 'Pick a concept',
        html: '<p>Ask any programming concept first, ' + esc(name) + ', and I will gladly explain it simpler, easier, or quiz you on it!</p>',
        actions: false
      };
    }

    // Check explicit X vs Y comparisons first
    var cmp = findCompare(rawQuery);
    if (cmp) {
      state.lastCompareId = cmp.id;
      return {
        tag: 'Comparison',
        html: '<p>Great comparison question, ' + esc(name) + '!</p>' +
          '<p><b>' + esc(cmp.title) + ':</b> ' + esc(cmp.summary) + '</p>' +
          '<ul class="tmsg-steps">' + cmp.points.map(function (pt) { return '<li>' + esc(pt) + '</li>'; }).join('') + '</ul>' +
          '<div class="tmsg-code"><div class="tmsg-code-head">Example</div><pre>' + esc(cmp.code) + '</pre></div>',
        actions: false
      };
    }

    // Check requested explanation depth inside the same prompt
    var promptMode = /\b(simpler|simple|eli5|plain)\b/i.test(rawQuery) ? 'simpler'
      : /\b(easier|easy|step by step|steps|beginner)\b/i.test(rawQuery) ? 'easier'
      : /\b(analogy|metaphor)\b/i.test(rawQuery) ? 'analogy'
      : /\b(example|snippet|sample code)\b/i.test(rawQuery) ? 'code'
      : /\b(quiz|test me)\b/i.test(rawQuery) ? 'quiz'
      : /\b(deep|under the hood|advanced|memory)\b/i.test(rawQuery) ? 'deep'
      : 'standard';

    var topic = findTopic(rawQuery);
    if (topic) return buildTopicResponse(topic, promptMode, ctx);

    var wotd = findWotdTerm(rawQuery);
    if (wotd) return buildWotdResponse(wotd, promptMode, ctx);

    // Fallback when query has general coding words but no specific concept matched
    return {
      tag: 'Programming Helper',
      html: '<p>Good programming question, ' + esc(name) + '! To give you the sharpest answer, try naming the concept or syntax directly, such as:</p>' +
        '<ul class="tmsg-steps"><li><b>Core logic:</b> variables, constants, data types, if/else, loops, functions, scope, recursion</li><li><b>Structures &amp; CS:</b> arrays, objects, stacks, queues, Big O, sorting, binary search, OOP</li><li><b>Web &amp; Bits:</b> binary numbers, bitwise operators, SQL, APIs, async/await, Git</li></ul>',
      actions: false
    };
  }

  // Appends either a user message or a bot response bubble to the chat feed.
  function appendMessage(role, payload) {
    var feed = $('#tutorMessages');
    if (!feed) return;
    var ctx = getLearnerContext();

    var row = document.createElement('article');
    row.className = 'tmsg ' + role + (payload.offtopic ? ' offtopic' : '') + (payload.className ? ' ' + payload.className : '');

    var av = document.createElement('div');
    av.className = 'tmsg-av';
    av.innerHTML = renderBubbleAvatar(role);

    var body = document.createElement('div');
    body.className = 'tmsg-body';

    var canCopy = role === 'bot' && payload.tag !== 'Welcome' && payload.tag !== 'RoboUnison is thinking';
    var whoHtml = '<div class="tmsg-who"><span class="tmsg-who-main"><b>' + esc(role === 'user' ? ctx.name : 'RoboUnison') + '</b>' +
      (payload.tag ? '<span class="tmsg-tag">' + esc(payload.tag) + '</span>' : '') + '</span>' +
      (canCopy ? '<button type="button" class="tmsg-copy-answer" aria-label="Copy answer" title="Copy answer">Copy</button>' : '') + '</div>';

    var actsHtml = '';
    if (role === 'bot' && payload.actions) {
      var refKey = payload.topicId ? 'data-topic="' + esc(payload.topicId) + '"' : 'data-wotd="' + esc(payload.wotdTerm || '') + '"';
      actsHtml = '<div class="tmsg-acts" ' + refKey + '>' +
        '<button type="button" class="ta-btn" data-mode="simpler">Simpler</button>' +
        '<button type="button" class="ta-btn" data-mode="easier">Easier</button>' +
        '<button type="button" class="ta-btn" data-mode="code">Code Example</button>' +
        '<button type="button" class="ta-btn" data-mode="analogy">Analogy</button>' +
        '<button type="button" class="ta-btn" data-mode="quiz">Quiz Me</button>' +
        '<button type="button" class="ta-btn" data-mode="deep">Go Deeper</button>' +
        '</div>' +
        '<div class="thint" data-level="0"><span class="thint-label">Hint ladder</span><span class="thint-dots" aria-hidden="true"><i></i><i></i><i></i></span><button type="button" class="thint-btn">Stuck? Get a hint</button></div>';
    }

    var suggHtml = '';
    if (payload.suggestions && payload.suggestions.length) {
      suggHtml = '<div class="tmsg-sugg">' + payload.suggestions.map(function (q) {
        return '<button type="button" class="tsugg" data-sugg="' + esc(q) + '">' + esc(q) + '</button>';
      }).join('') + '</div>';
    }

    body.innerHTML = whoHtml + '<div class="tmsg-text">' + (payload.html || '<p>' + esc(payload.text) + '</p>') + '</div>' + actsHtml + suggHtml;
    row.appendChild(av);
    row.appendChild(body);
    var nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 140;
    feed.appendChild(row);
    if (role === 'user' || nearBottom) feed.scrollTop = feed.scrollHeight;

    wireCopyButtons(body);
    wireQuizHandlers(body);
    wireActionButtons(body);
    wireSuggestions(body);
    wireAnswerCopy(body);
    return row;
  }

  // Escapes the text first, then applies a small Markdown subset (bold, italic,
  // inline code) so model output can never inject raw HTML.
  function formatInlineMarkdown(text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  // Splits one Markdown table row into trimmed cell strings, dropping the
  // leading and trailing pipe characters.
  function markdownTableCells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (cell) {
      return cell.trim();
    });
  }

  // True for the | --- | :---: | row that separates a Markdown table header
  // from its body.
  function isMarkdownTableSeparator(line) {
    var cells = markdownTableCells(line);
    return cells.length > 1 && cells.every(function (cell) {
      return /^:?-{3,}:?$/.test(cell);
    });
  }

  // Keyword sets for the lightweight chat code highlighter.
  var CODE_KEYWORDS = {
    javascript: 'const let var function return if else for while do switch case break continue new class extends super import export from default async await try catch finally throw typeof instanceof this null undefined true false',
    python: 'def return if elif else for while in not and or import from as class try except finally raise with lambda None True False yield global nonlocal pass break continue',
    java: 'public private protected class interface extends implements static final void int long double float boolean char String new return if else for while do switch case break continue try catch finally throw throws import package this super null true false',
    sql: 'select from where join inner left right outer on group by order having limit insert into values update set delete create table primary key foreign references and or not null as distinct count sum avg min max'
  };

  // Maps a fence language label to one of the supported highlight groups.
  function codeLangKey(language) {
    var l = String(language || '').toLowerCase();
    if (/javascript|\bjs\b|node|typescript|\bts\b/.test(l)) return 'javascript';
    if (/python|\bpy\b/.test(l)) return 'python';
    if (/java(?!script)/.test(l)) return 'java';
    if (/sql|postgres/.test(l)) return 'sql';
    return '';
  }

  // Tokenizes code into comments, strings, numbers and keywords, escaping every
  // piece before it is inserted. Unknown languages still get strings/comments.
  function highlightCode(source, language) {
    var lang = codeLangKey(language);
    var keywords = (CODE_KEYWORDS[lang] || '').split(' ').filter(Boolean);
    var comments = lang === 'python' || lang === 'sql'
      ? '(?:#[^\\n]*|\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)'
      : '(?:\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)';
    var pattern = comments +
      '|("(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)' +
      '|\\b(\\d+(?:\\.\\d+)?)\\b' +
      (keywords.length ? '|\\b(' + keywords.join('|') + ')\\b' : '');
    var re = new RegExp(pattern, 'g');
    var out = [];
    var last = 0;
    var match;
    while ((match = re.exec(source))) {
      if (match.index > last) out.push(esc(source.slice(last, match.index)));
      var cls = match[1] ? 'str' : match[2] ? 'num' : 'kw';
      out.push('<span class="tok-' + cls + '">' + esc(match[0]) + '</span>');
      last = re.lastIndex;
      if (!match[0].length) re.lastIndex++;
    }
    if (last < source.length) out.push(esc(source.slice(last)));
    return out.join('');
  }

  function renderCodeBlock(language, source) {
    return '<div class="tmsg-code"><div class="tmsg-code-head"><span>' + esc(language || 'Code') + '</span>' +
      '<button type="button" class="tmsg-copy" aria-label="Copy code">Copy</button></div>' +
      '<pre><code>' + highlightCode(source, language) + '</code></pre></div>';
  }

  // Converts limited Markdown to semantic, escaped chat content.
  function formatAiReply(text) {
    var html = '';
    var inCode = false;
    var codeLang = '';
    var codeLines = [];
    var paragraphLines = [];
    var listTag = '';
    var listItems = [];
    var lines = String(text || '').replace(/\r\n/g, '\n').split('\n');

    // Emits any buffered prose lines as one paragraph and clears the buffer.
    function flushParagraph() {
      if (!paragraphLines.length) return;
      html += '<p>' + formatInlineMarkdown(paragraphLines.join(' ')) + '</p>';
      paragraphLines = [];
    }

    // Emits buffered list items as a <ul> or <ol> and resets the list state.
    function flushList() {
      if (!listItems.length) return;
      html += '<' + listTag + '>' + listItems.map(function (item) {
        return '<li>' + formatInlineMarkdown(item) + '</li>';
      }).join('') + '</' + listTag + '>';
      listTag = '';
      listItems = [];
    }

    // Flushes both paragraph and list buffers before a block-level element.
    function flushText() {
      flushParagraph();
      flushList();
    }

    for (var lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      var line = lines[lineIndex];
      var fence = line.match(/^\s*```([\w+#.-]*)\s*$/);
      if (fence) {
        flushText();
        if (!inCode) {
          inCode = true;
          codeLang = fence[1] || 'Code';
          codeLines = [];
        } else {
          html += renderCodeBlock(codeLang, codeLines.join('\n'));
          inCode = false;
        }
        continue;
      }
      if (inCode) {
        codeLines.push(line);
        continue;
      }

      if (/^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line)) {
        flushText();
        html += '<hr>';
        continue;
      }

      if (line.indexOf('|') >= 0 && lines[lineIndex + 1] && isMarkdownTableSeparator(lines[lineIndex + 1])) {
        flushText();
        var headers = markdownTableCells(line);
        var rows = [];
        lineIndex += 2;
        while (lineIndex < lines.length && lines[lineIndex].indexOf('|') >= 0 && lines[lineIndex].trim()) {
          rows.push(markdownTableCells(lines[lineIndex]));
          lineIndex++;
        }
        lineIndex--;
        html += '<div class="tmsg-table-wrap"><table class="tmsg-table"><thead><tr>' +
          headers.map(function (cell) { return '<th>' + formatInlineMarkdown(cell) + '</th>'; }).join('') +
          '</tr></thead><tbody>' + rows.map(function (row) {
            return '<tr>' + headers.map(function (_cell, index) {
              return '<td>' + formatInlineMarkdown(row[index] || '') + '</td>';
            }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>';
        continue;
      }

      var heading = line.match(/^#{1,3}\s+(.+)$/);
      if (heading) {
        flushText();
        html += '<h3>' + formatInlineMarkdown(heading[1]) + '</h3>';
        continue;
      }

      var unordered = line.match(/^\s*[-*]\s+(.+)$/);
      var ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
      if (unordered || ordered) {
        flushParagraph();
        var nextTag = unordered ? 'ul' : 'ol';
        if (listTag && listTag !== nextTag) flushList();
        listTag = nextTag;
        listItems.push((unordered || ordered)[1]);
        continue;
      }

      if (!line.trim()) {
        flushText();
        continue;
      }

      flushList();
      paragraphLines.push(line.trim());
    }

    if (inCode) {
      html += renderCodeBlock(codeLang, codeLines.join('\n'));
    }
    flushText();
    return html;
  }

  // Copies the visible answer text of a bot message.
  function wireAnswerCopy(container) {
    container.querySelectorAll('.tmsg-copy-answer').forEach(function (button) {
      button.onclick = async function () {
        var textEl = button.closest('.tmsg-body').querySelector('.tmsg-text');
        var text = textEl ? textEl.innerText : '';
        if (!text || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
          button.textContent = 'Unavailable';
          return;
        }
        try {
          await navigator.clipboard.writeText(text);
          button.textContent = 'Copied';
        } catch (error) {
          button.textContent = 'Copy failed';
        }
        window.setTimeout(function () { button.textContent = 'Copy'; }, 1600);
      };
    });
  }

  function wireCopyButtons(container) {
    container.querySelectorAll('.tmsg-copy').forEach(function (button) {
      button.onclick = async function () {
        var block = button.closest('.tmsg-code');
        var code = block && block.querySelector('pre');
        if (!code || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
          button.textContent = 'Unavailable';
          button.setAttribute('aria-label', 'Clipboard is unavailable');
          return;
        }
        try {
          await navigator.clipboard.writeText(code.textContent || '');
          button.textContent = 'Copied';
          button.setAttribute('aria-label', 'Code copied');
          window.setTimeout(function () {
            button.textContent = 'Copy';
            button.setAttribute('aria-label', 'Copy code');
          }, 1600);
        } catch (error) {
          button.textContent = 'Copy failed';
          button.setAttribute('aria-label', 'Could not copy code');
          console.warn('[RoboUnison] Clipboard copy failed.');
        }
      };
    });
  }

  // Validates and trims a quiz payload before it reaches the DOM: exactly four
  // unique non-empty options, an integer answer index within range, and text
  // for the question and explanation. Returns null when the shape is unusable.
  function normalizeQuiz(quiz) {
    if (!quiz || typeof quiz !== 'object' ||
        typeof quiz.question !== 'string' ||
        typeof quiz.explanation !== 'string' ||
        !Array.isArray(quiz.options) ||
        !quiz.options.every(function (option) { return typeof option === 'string'; }) ||
        typeof quiz.correctIndex !== 'number' ||
        !Number.isInteger(quiz.correctIndex)) return null;
    var question = quiz.question.trim();
    var explanation = quiz.explanation.trim();
    var options = quiz.options.map(function (option) { return option.trim(); });
    var correctIndex = quiz.correctIndex;
    if (!question || !explanation || options.length !== 4 ||
        options.some(function (option) { return !option; }) ||
        new Set(options).size !== options.length ||
        !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
      return null;
    }
    return {
      question: question,
      options: options,
      correctIndex: correctIndex,
      explanation: explanation
    };
  }

  // Renders a normalized quiz as buttons inside a labelled group, with a live
  // region for feedback after an answer is chosen.
  function renderQuizCard(quiz) {
    var cleanQuiz = normalizeQuiz(quiz);
    if (!cleanQuiz) return '';
    return '<div class="tquiz" data-ans="' + cleanQuiz.correctIndex + '" data-why="' + esc(cleanQuiz.explanation) + '">' +
      '<p class="tquiz-q">' + esc(cleanQuiz.question) + '</p>' +
      '<div class="tquiz-opts" role="group" aria-label="Choose one answer">' +
      cleanQuiz.options.map(function (option, index) {
        return '<button type="button" class="tquiz-opt" data-idx="' + index + '">' +
          '<span class="tquiz-letter" aria-hidden="true">' + String.fromCharCode(65 + index) + '</span>' +
          '<span>' + esc(option) + '</span></button>';
      }).join('') +
      '</div><p class="tquiz-fb" role="status" aria-live="polite"></p></div>';
  }

  // Picks a topic for a quiz request: first from the question text, then the
  // topic of the previous answer. Returns null when neither has a quiz.
  function findQuizTopic(question) {
    var topic = question ? findTopic(question) : null;
    if (topic && topic.quiz) return topic;
    if (state.lastTopicId) {
      topic = TOPICS.filter(function (item) { return item.id === state.lastTopicId; })[0];
      if (topic && topic.quiz) return topic;
    }
    return null;
  }

  // Answers a quiz request instantly from the built-in topic data without
  // calling the AI service, and records both turns for later context.
  function appendLocalQuiz(topic, userText) {
    appendMessage('user', { text: userText });
    appendMessage('bot', buildTopicResponse(topic, 'quiz', getLearnerContext()));
    state.history.push({ role: 'user', content: 'Quiz me about ' + topic.title });
    state.history.push({ role: 'assistant', content: 'Multiple-choice quiz: ' + topic.quiz.q });
  }

  // Handles the "Give me a quiz" action. Uses a local quiz when the current
  // topic has one, otherwise asks the AI service to generate one.
  function requestQuiz() {
    var topic = findQuizTopic(state.lastUserQuestion);
    if (topic) {
      appendLocalQuiz(topic, 'Give me a multiple-choice quiz about ' + topic.title + '.');
      return;
    }

    var subject = state.lastUserQuestion || 'beginner programming fundamentals';
    askTutor('Create one multiple-choice quiz about ' + subject + '.', {
      quizMode: true,
      preserveTopic: true,
      displayText: 'Give me a multiple-choice quiz about ' + subject + '.'
    });
  }

  // Handles the "Simple example" action, preferring text already typed in the
  // input and otherwise the last question. Prompts for a subject when empty.
  function requestSimpleExample() {
    var input = $('#tutorInput');
    var typedSubject = input && input.value.trim();
    var subject = typedSubject || state.lastUserQuestion;
    if (!subject) {
      if (input) {
        input.value = 'Show me a simple code example for ';
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }
    if (typedSubject) {
      state.lastUserQuestion = typedSubject;
      var matchedTopic = findTopic(typedSubject);
      state.lastTopicId = matchedTopic ? matchedTopic.id : '';
    }
    if (input) input.value = '';
    askTutor('Show one simple beginner-friendly code example for ' + subject + '.', {
      simpleExamples: true,
      preserveTopic: true,
      displayText: 'Show me a simple code example for ' + subject + '.'
    });
  }

  // Attaches interactive click feedback to multiple-choice quiz options.
  function wireQuizHandlers(container) {
    container.querySelectorAll('.tquiz').forEach(function (box) {
      var ans = Number(box.dataset.ans);
      var why = box.dataset.why || '';
      var fb = box.querySelector('.tquiz-fb');
      box.querySelectorAll('.tquiz-opt').forEach(function (btn) {
        btn.onclick = function () {
          if (btn.disabled) return;
          var chosen = Number(btn.dataset.idx);
          var ok = chosen === ans;
          box.querySelectorAll('.tquiz-opt').forEach(function (b) {
            b.disabled = true;
            if (Number(b.dataset.idx) === ans) b.classList.add('ok');
            else if (b === btn && !ok) b.classList.add('no');
          });
          if (fb) {
            var name = getLearnerContext().name;
            fb.textContent = (ok ? 'Spot on, ' + name + '! ' : 'Not quite, ' + name + '. ') + why;
          }
          if (ok && window.TLP_ECONOMY && typeof TLP_ECONOMY.track === 'function') {
            try { TLP_ECONOMY.track('tutor', 1); } catch (e) {}
          }
        };
      });
    });
  }

  // Wires Simpler, Easier, Code Example, Analogy, Quiz Me, and Go Deeper buttons.
  function wireActionButtons(container) {
    container.querySelectorAll('.tmsg-acts').forEach(function (bar) {
      bar.querySelectorAll('.ta-btn').forEach(function (btn) {
        btn.onclick = function () {
          var mode = btn.dataset.mode;
          if (mode === 'quiz') {
            requestQuiz();
            return;
          }
          var labels = {
            simpler: 'Explain your previous answer more simply',
            easier: 'Explain your previous answer with easier step-by-step instructions',
            code: 'Show a clearer code example for the previous concept',
            analogy: 'Explain the previous concept with a real-life analogy',
            deep: 'Go deeper into the previous programming concept'
          };
          askTutor(labels[mode] || 'Explain the previous concept again', { preserveTopic: true });
        };
      });
    });
  }

  // Wires the starter suggestion chips shown in the welcome message.
  function wireSuggestions(container) {
    container.querySelectorAll('[data-sugg]').forEach(function (btn) {
      btn.onclick = function () { askTutor(btn.dataset.sugg || btn.textContent); };
    });
  }

  // Sends a user prompt to Groq through the secure RoboUnison Edge Function.
  // It keeps conversation context while also preserving the existing local UI.
  async function askTutor(question, options) {
    options = options || {};
    var clean = String(question || '').trim();
    if (!clean) return;
    if (!options.preserveTopic && !options.quizMode) {
      state.lastUserQuestion = clean;
      var matchedTopic = findTopic(clean);
      state.lastTopicId = matchedTopic ? matchedTopic.id : '';
    }
    var send = $('#tutorSend');
    if (send) send.disabled = true;
    appendMessage('user', { text: options.displayText || clean });

    var ctx = getLearnerContext();
    var langLabel = state.lang === 'python' ? 'Python'
      : state.lang === 'js' ? 'JavaScript'
      : state.lang === 'java' ? 'Java' : 'Blocks and JavaScript';
    var loading = appendMessage('bot', {
      tag: 'RoboUnison is thinking',
      html: '<div class="tutor-typing" role="status" aria-label="RoboUnison is typing"><i></i><i></i><i></i></div>',
      actions: false
    });

    try {
      var auth = A();
      if (!auth || typeof auth.askRoboUnison !== 'function') throw new Error('AI connection unavailable');
      var result = await auth.askRoboUnison({
        message: clean,
        name: ctx.name,
        pathLabel: ctx.pathLabel,
        diffLabel: ctx.diffLabel,
        language: langLabel,
        quizMode: options.quizMode === true,
        simpleExamples: options.simpleExamples === true,
        history: state.history.slice(-8)
      });
      if (loading && loading.parentNode) loading.remove();
      var quiz = options.quizMode ? normalizeQuiz(result && result.quiz) : null;
      if (quiz) {
        state.history.push({ role: 'user', content: clean.slice(0, 900) });
        state.history.push({
          role: 'assistant',
          content: 'Quiz: ' + quiz.question + ' Choices: ' + quiz.options.join(' | ')
        });
        appendMessage('bot', {
          tag: 'Multiple-choice quiz',
          html: '<p>Choose the best answer:</p>' + renderQuizCard(quiz),
          actions: false
        });
        return;
      }

      if (options.quizMode) {
        var fallbackQuiz = findQuizTopic(state.lastUserQuestion) ||
          TOPICS.filter(function (topic) { return topic.id === 'variable'; })[0];
        if (fallbackQuiz && fallbackQuiz.quiz) {
          state.history.push({ role: 'user', content: clean.slice(0, 900) });
          state.history.push({ role: 'assistant', content: 'Multiple-choice quiz: ' + fallbackQuiz.quiz.q });
          appendMessage('bot', buildTopicResponse(fallbackQuiz, 'quiz', ctx));
          return;
        }
      }

      var replyText = String(result && result.reply || '').trim();
      if (!replyText) throw new Error('RoboUnison returned no answer');
      state.history.push({ role: 'user', content: clean.slice(0, 900) });
      state.history.push({ role: 'assistant', content: replyText.slice(0, 900) });
      appendMessage('bot', {
        tag: result.mode === 'redirect' ? 'Programming Only' : 'RoboUnison AI',
        html: formatAiReply(replyText),
        offtopic: result.mode === 'redirect',
        actions: result.mode === 'ai'
      });
    } catch (error) {
      if (loading && loading.parentNode) loading.remove();
      if (options.quizMode) {
        var fallbackQuiz = findQuizTopic(state.lastUserQuestion) ||
          TOPICS.filter(function (topic) { return topic.id === 'variable'; })[0];
        if (fallbackQuiz && fallbackQuiz.quiz) {
          state.history.push({ role: 'user', content: clean.slice(0, 900) });
          state.history.push({ role: 'assistant', content: 'Multiple-choice quiz: ' + fallbackQuiz.quiz.q });
          appendMessage('bot', buildTopicResponse(fallbackQuiz, 'quiz', ctx));
          return;
        }
      }
      var errorCode = error && error.code;
      var errorTag = 'Service unavailable';
      var errorHtml = '<p>Sorry ' + esc(ctx.name) + ', RoboUnison\'s AI service is currently unavailable.</p>' +
        '<p>Please try again later. If it keeps happening, let the site administrator know.</p>';
      if (errorCode === 'ROBO_UNISON_NOT_DEPLOYED') {
        errorTag = 'Setup required';
        errorHtml = '<p>RoboUnison\'s AI service has not been deployed yet.</p>' +
          '<p>Please let the site administrator know so they can finish setting it up.</p>';
      } else if (errorCode === 'ROBO_UNISON_NOT_CONFIGURED') {
        errorTag = 'Setup required';
        errorHtml = '<p>RoboUnison\'s AI service needs server configuration before it can answer.</p>' +
          '<p>Please try again later or let the site administrator know.</p>';
      }
      console.error('[RoboUnison] AI request failed:', error && error.message ? error.message : 'Unknown error');
      appendMessage('bot', {
        offtopic: true,
        tag: errorTag,
        html: errorHtml,
        actions: false
      });
    } finally {
      if (send) send.disabled = false;
    }
  }

  // Displays the initial personalized greeting inside the empty chat feed.
  function showWelcome() {
    var feed = $('#tutorMessages');
    if (!feed) return;
    feed.innerHTML = '';
    var ctx = getLearnerContext();
    state.lastTopicId = '';
    state.lastUserQuestion = '';
    appendMessage('bot', {
      className: 'welcome',
      tag: 'Welcome',
      html: '<div class="tw-hero">' +
        '<span class="tw-kicker">Your personal AI tutor</span>' +
        '<h3>What should we learn today, ' + esc(ctx.name) + '?</h3>' +
        '<p>I am <b>RoboUnison</b>, your programming tutor for the <b>' + esc(ctx.pathLabel) + '</b> path. Ask me anything about code, or start with one of these:</p>' +
        '</div>',
      suggestions: ['What is a loop?', 'Explain variables simply', 'How does binary work?', 'Quiz me on functions', 'Difference between == and ==='],
      actions: false
    });
    feed.scrollTop = 0;
  }

  // Wires shared header controls so the page behaves identically to webgame.html.
  function wireGameChrome() {
    var hud = $('#hud');
    var moreBtn = $('#moreBtn');
    var hudMore = $('#hudMore');
    if (moreBtn && hudMore) {
      moreBtn.onclick = function () {
        var open = hudMore.hidden;
        hudMore.hidden = !open;
        moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      document.addEventListener('click', function (e) {
        if (!hudMore.hidden && !e.target.closest('.hud-tools')) {
          hudMore.hidden = true;
          moreBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    // Shows or hides the overlay HUD from either of the menu toggle buttons.
    var toggleHud = function () {
      if (!hud) return;
      hud.hidden = !hud.hidden;
    };
    if ($('#topMenuToggle')) $('#topMenuToggle').onclick = toggleHud;
    if ($('#menuToggle')) $('#menuToggle').onclick = toggleHud;

    if ($('#uiOpen')) $('#uiOpen').onclick = function () { if (window.TLP_LOOK && TLP_LOOK.open) TLP_LOOK.open(); };
    if ($('#avOpen')) $('#avOpen').onclick = function () { if (window.TLP_AVATAR && TLP_AVATAR.open) TLP_AVATAR.open(); };
    if ($('#tutorAvBtn')) $('#tutorAvBtn').onclick = function () { if (window.TLP_AVATAR && TLP_AVATAR.open) TLP_AVATAR.open(); };
    if ($('#bugOpen')) $('#bugOpen').onclick = function () { if (window.TLP_COMMON && TLP_COMMON.openBugReport) TLP_COMMON.openBugReport(); };

    var fxBtn = $('#fx');
    if (fxBtn) {
      fxBtn.onclick = function () {
        if (window.TLP && TLP.FX) {
          var next = !TLP.FX.get();
          TLP.FX.set(next);
          fxBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
          fxBtn.textContent = 'Reduce visual effects: ' + (next ? 'on' : 'off');
        }
      };
    }

    var sndBtn = $('#sndg');
    if (sndBtn) {
      var muted = false;
      try { muted = localStorage.getItem('tlp-mute') === '1'; } catch (e) {}
      sndBtn.innerHTML = muted ? '<i class="ic-mute"></i>' : '<i class="ic-volume"></i>';
      sndBtn.onclick = function () {
        muted = !muted;
        try { localStorage.setItem('tlp-mute', muted ? '1' : '0'); } catch (e) {}
        sndBtn.innerHTML = muted ? '<i class="ic-mute"></i>' : '<i class="ic-volume"></i>';
      };
    }
  }

  // Initializes event listeners, syncs learner profile and avatar, and opens welcome message.
  // ---- Header toolbar: mood swatches and the day/night switch ----
  var MOODS = [['Ocean', 200], ['Dusk', 265], ['Rose', 340], ['Amber', 32], ['Moss', 145]];

  // Fills the mood swatches, wires the theme switch, and keeps both in sync
  // with the rest of the site through localStorage.
  function initToolbar() {
    var root = document.documentElement;
    var host = document.getElementById('themes');
    if (host && !host.querySelector('.sw')) {
      var hue = 200;
      var auto = false;
      var drift = null;
      try {
        var saved = localStorage.getItem('tlp-mood');
        if (saved === 'auto') auto = true;
        else if (saved != null && !isNaN(+saved)) hue = +saved;
      } catch (e) {}
      var setHue = function (h) { hue = h; root.style.setProperty('--h', h.toFixed(1)); };
      var mark = function () {
        host.querySelectorAll('.sw').forEach(function (s) {
          s.classList.toggle('on', auto ? s.dataset.v === 'auto' : s.dataset.v === String(hue));
        });
      };
      var stopDrift = function () { auto = false; if (drift) { clearInterval(drift); drift = null; } };
      var startDrift = function () {
        auto = true;
        if (drift) return;
        drift = setInterval(function () { if (!auto) return; setHue((hue + .6) % 360); mark(); }, 120);
      };
      host.insertAdjacentHTML('beforeend', MOODS.map(function (m) {
        return '<button type="button" class="sw" data-v="' + m[1] + '" title="' + m[0] + '" aria-label="' + m[0] + '" style="background:hsl(' + m[1] + ' 75% 58%)"></button>';
      }).join('') + '<button type="button" class="sw auto" data-v="auto" title="Drift between moods" aria-label="Drift between moods"></button>');
      host.addEventListener('click', function (e) {
        var sw = e.target.closest('.sw');
        if (!sw) return;
        var v = sw.dataset.v;
        if (v === 'auto') startDrift();
        else { stopDrift(); setHue(+v); }
        try { localStorage.setItem('tlp-mood', v); } catch (e) {}
        mark();
      });
      setHue(hue);
      if (auto) startDrift();
      mark();
    }

    var themeBtn = document.querySelector('.themetog');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        if (window.TLP_THEME && TLP_THEME.set) TLP_THEME.set(next);
      });
    }
  }

  function boot() {
    wireGameChrome();
    initToolbar();
    syncProfileUI();
    showWelcome();

    var form = $('#tutorForm');
    var input = $('#tutorInput');
    var count = $('#tutorCount');
    // Keeps the composer textarea sized to its content and refreshes the counter.
    function syncComposer() {
      if (!input) return;
      input.style.height = 'auto';
      input.style.height = Math.min(132, Math.max(50, input.scrollHeight || 0)) + 'px';
      if (count) count.textContent = input.value.length + ' / 320';
    }
    if (form && input) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var q = input.value.trim();
        if (!q) return;
        input.value = '';
        syncComposer();
        askTutor(q);
      });
      input.addEventListener('input', syncComposer);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          if (form.requestSubmit) form.requestSubmit();
          else form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
      });
      syncComposer();
    }

    var feed = $('#tutorMessages');
    var scrollBtn = $('#tutorScrollBtn');
    if (feed && scrollBtn) {
      var syncScroll = function () {
        scrollBtn.hidden = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
      };
      feed.addEventListener('scroll', syncScroll, { passive: true });
      window.addEventListener('resize', syncScroll);
      if (window.MutationObserver) {
        new MutationObserver(function () { window.setTimeout(syncScroll, 40); }).observe(feed, { childList: true, subtree: true });
      }
      scrollBtn.onclick = function () { feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' }); };
      syncScroll();
    }

    if ($('#tutorClearBtn')) {
      $('#tutorClearBtn').onclick = function () {
        state.lastTopicId = '';
        state.lastCompareId = '';
        state.lastWotd = null;
        state.lastUserQuestion = '';
        state.history = [];
        showWelcome();
      };
    }

    document.querySelectorAll('.tt-chip').forEach(function (chip) {
      chip.onclick = function () { askTutor(chip.dataset.q || chip.textContent); };
    });

    document.querySelectorAll('.tl-pill').forEach(function (pill) {
      pill.onclick = function () {
        state.lang = pill.dataset.lang || 'both';
        document.querySelectorAll('.tl-pill').forEach(function (p) {
          var selected = p === pill;
          p.classList.toggle('on', selected);
          p.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });
      };
    });

    document.querySelectorAll('.tq-btn').forEach(function (btn) {
      btn.onclick = function () {
        if (btn.dataset.action === 'quiz') {
          requestQuiz();
          return;
        }
        if (btn.dataset.action === 'simple-example') {
          requestSimpleExample();
          return;
        }
        var prefix = btn.dataset.prefix || '';
        if (input) {
          input.value = prefix + input.value.replace(/^(Explain simply: |Step by step easy guide: |Show code example for |Difference between )/i, '');
          input.focus();
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };
    });

    // Keep greeting, score, and avatar synchronized when auth or avatar changes.
    window.addEventListener('tlp-auth-ready', function () {
      syncProfileUI();
      if ($('#tutorMessages') && $('#tutorMessages').children.length <= 1) showWelcome();
    });
    document.addEventListener('tlp-avatar-change', syncProfileUI);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
