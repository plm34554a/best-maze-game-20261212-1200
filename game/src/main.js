// Emberwick — The Lantern Maze.
// You are the last lantern-bearer of Emberwick. Eight procedurally generated stone
// depths lie between you and dawn: find each depth's Sun Key, gather ember shards,
// keep ahead of the Shade, and step through the exit gate. Every run is timed and
// counted (seconds, moves, explored %), and the map at the right fills in cell by
// cell as your lantern reveals the maze.
//
// Controls: arrow keys / WASD to walk, click a corridor to pathfind there, swipe or
// use the on-screen pad on touch screens. Space flares the lantern (stuns the Shade),
// H asks for a hint path (+5s), P pauses, R restarts the depth, M mutes.
//
// The game is one canvas, no libraries, no network. Maze generation rotates through
// four classic algorithms (recursive backtracker, Prim's, Kruskal's, Wilson's
// loop-erased random walk) with braiding on the deeper levels, all driven by a
// seeded RNG so ?seed=N always rebuilds the same depths — which is also how the
// ?shot=start|play|deep|end screenshot scenes stage themselves deterministically.

const W = 1280, H = 720;
const PLAY = { x: 28, y: 92, w: 864, h: 600 };
const SIDE = { x: 916, y: 92, w: 336, h: 600 };
const FONT = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const LEVELS = [
  { name: 'Mossgate',            cols: 15, rows: 11, algo: 'backtracker', braid: 0.04, shards: 5,  shade: 0 },
  { name: 'Primrose Hollow',     cols: 17, rows: 11, algo: 'prim',        braid: 0.06, shards: 6,  shade: 0.62 },
  { name: 'The Braided Deep',    cols: 19, rows: 13, algo: 'kruskal',     braid: 0.18, shards: 6,  shade: 0.56 },
  { name: "Wilson's Warren",     cols: 21, rows: 13, algo: 'wilson',      braid: 0.08, shards: 7,  shade: 0.52 },
  { name: 'The Ember Vaults',    cols: 23, rows: 15, algo: 'backtracker', braid: 0.12, shards: 8,  shade: 0.48 },
  { name: 'The Sunken Stair',    cols: 25, rows: 15, algo: 'prim',        braid: 0.15, shards: 8,  shade: 0.44 },
  { name: 'Gloamspire',          cols: 27, rows: 17, algo: 'kruskal',     braid: 0.20, shards: 9,  shade: 0.40 },
  { name: 'The Last Lantern',    cols: 31, rows: 19, algo: 'wilson',      braid: 0.15, shards: 10, shade: 0.36 },
];
const ALGO_LABEL = {
  backtracker: 'recursive backtracker', prim: "Prim's algorithm",
  kruskal: "Kruskal's algorithm", wilson: "Wilson's loop-erased walk",
};
const DIFFS = [
  { id: 'cozy',     label: 'Cozy',     light: 3.4, shadeScale: 1.45, scoreScale: 0.8, catchPenalty: 4 },
  { id: 'wanderer', label: 'Wanderer', light: 2.7, shadeScale: 1.0,  scoreScale: 1.0, catchPenalty: 8 },
  { id: 'dire',     label: 'Dire',     light: 2.1, shadeScale: 0.78, scoreScale: 1.5, catchPenalty: 12 },
];
const DIRS = [
  { dx: 0, dy: -1, bit: 1, opp: 4, name: 'north' },
  { dx: 1, dy: 0,  bit: 2, opp: 8, name: 'east' },
  { dx: 0, dy: 1,  bit: 4, opp: 1, name: 'south' },
  { dx: -1, dy: 0, bit: 8, opp: 2, name: 'west' },
];

// ---------- seeded RNG (mulberry32) ----------
function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (x, y, s) => {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(s + 1, 974634211);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ---------- maze generation ----------
// Walls are a bitmask per cell (1=N, 2=E, 4=S, 8=W); carving clears both sides.
function carve(walls, cols, x, y, dir) {
  walls[y * cols + x] &= ~dir.bit;
  walls[(y + dir.dy) * cols + (x + dir.dx)] &= ~dir.opp;
}
function neighbours(cols, rows, x, y) {
  const out = [];
  for (const d of DIRS) {
    const nx = x + d.dx, ny = y + d.dy;
    if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out.push({ x: nx, y: ny, dir: d });
  }
  return out;
}
function genBacktracker(cols, rows, rnd) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const seen = new Uint8Array(cols * rows);
  const stack = [{ x: 0, y: rows - 1 }];
  seen[(rows - 1) * cols] = 1;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const opts = neighbours(cols, rows, cur.x, cur.y).filter(n => !seen[n.y * cols + n.x]);
    if (!opts.length) { stack.pop(); continue; }
    const n = opts[(rnd() * opts.length) | 0];
    carve(walls, cols, cur.x, cur.y, n.dir);
    seen[n.y * cols + n.x] = 1;
    stack.push({ x: n.x, y: n.y });
  }
  return walls;
}
function genPrim(cols, rows, rnd) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const inMaze = new Uint8Array(cols * rows);
  const frontier = [];
  const start = { x: (cols / 2) | 0, y: (rows / 2) | 0 };
  inMaze[start.y * cols + start.x] = 1;
  const addFrontier = (x, y) => {
    for (const n of neighbours(cols, rows, x, y))
      if (!inMaze[n.y * cols + n.x]) frontier.push({ fromX: x, fromY: y, ...n });
  };
  addFrontier(start.x, start.y);
  while (frontier.length) {
    const i = (rnd() * frontier.length) | 0;
    const f = frontier.splice(i, 1)[0];
    if (inMaze[f.y * cols + f.x]) continue;
    carve(walls, cols, f.fromX, f.fromY, f.dir);
    inMaze[f.y * cols + f.x] = 1;
    addFrontier(f.x, f.y);
  }
  return walls;
}
function genKruskal(cols, rows, rnd) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const parent = Array.from({ length: cols * rows }, (_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const edges = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (x + 1 < cols) edges.push({ x, y, dir: DIRS[1] });
    if (y + 1 < rows) edges.push({ x, y, dir: DIRS[2] });
  }
  for (let i = edges.length - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    [edges[i], edges[j]] = [edges[j], edges[i]];
  }
  for (const e of edges) {
    const a = e.y * cols + e.x, b = (e.y + e.dir.dy) * cols + (e.x + e.dir.dx);
    if (find(a) !== find(b)) { parent[find(a)] = find(b); carve(walls, cols, e.x, e.y, e.dir); }
  }
  return walls;
}
function genWilson(cols, rows, rnd) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const inMaze = new Uint8Array(cols * rows);
  inMaze[(rows - 1) * cols + (cols - 1)] = 1;
  let remaining = cols * rows - 1;
  while (remaining > 0) {
    // pick a random cell not yet in the maze, then loop-erased random walk to it
    let sx = 0, sy = 0, guard = 0;
    do { sx = (rnd() * cols) | 0; sy = (rnd() * rows) | 0; } while (inMaze[sy * cols + sx] && ++guard < 10000);
    if (inMaze[sy * cols + sx]) break;
    const path = [{ x: sx, y: sy }];
    const posInPath = new Map([[sy * cols + sx, 0]]);
    let cx = sx, cy = sy;
    while (!inMaze[cy * cols + cx]) {
      const opts = neighbours(cols, rows, cx, cy);
      const n = opts[(rnd() * opts.length) | 0];
      const key = n.y * cols + n.x;
      if (posInPath.has(key)) {
        const cut = posInPath.get(key);
        for (let i = cut + 1; i < path.length; i++) posInPath.delete(path[i].y * cols + path[i].x);
        path.length = cut + 1;
      } else {
        posInPath.set(key, path.length);
        path.push({ x: n.x, y: n.y });
      }
      cx = n.x; cy = n.y;
    }
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i], b = path[i + 1];
      const dir = DIRS.find(d => a.x + d.dx === b.x && a.y + d.dy === b.y);
      if (dir) carve(walls, cols, a.x, a.y, dir);
      if (!inMaze[a.y * cols + a.x]) { inMaze[a.y * cols + a.x] = 1; remaining--; }
    }
  }
  return walls;
}
const GENERATORS = { backtracker: genBacktracker, prim: genPrim, kruskal: genKruskal, wilson: genWilson };

// Braiding removes a fraction of dead-end walls, adding loops to escape through.
function braid(walls, cols, rows, amount, rnd) {
  if (!amount) return;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const w = walls[y * cols + x];
    const open = 4 - [1, 2, 4, 8].filter(b => w & b).length;
    if (open !== 1 || rnd() > amount) continue;
    const closed = neighbours(cols, rows, x, y).filter(n => walls[y * cols + x] & n.dir.bit);
    if (closed.length) carve(walls, cols, x, y, closed[(rnd() * closed.length) | 0].dir);
  }
}

// ---------- pathfinding ----------
function bfs(walls, cols, rows, sx, sy) {
  const dist = new Int32Array(cols * rows).fill(-1);
  const prev = new Int32Array(cols * rows).fill(-1);
  const queue = [sy * cols + sx];
  dist[sy * cols + sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head], cx = cur % cols, cy = (cur / cols) | 0;
    for (const d of DIRS) {
      if (walls[cur] & d.bit) continue;
      const nx = cx + d.dx, ny = cy + d.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = ny * cols + nx;
      if (dist[ni] !== -1) continue;
      dist[ni] = dist[cur] + 1; prev[ni] = cur; queue.push(ni);
    }
  }
  return { dist, prev };
}
function pathTo(prev, cols, tx, ty) {
  const cells = [];
  let cur = ty * cols + tx;
  while (cur !== -1) { cells.push({ x: cur % cols, y: (cur / cols) | 0 }); cur = prev[cur]; }
  return cells.reverse();
}

// ---------- game state ----------
const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed'));
const G = {
  screen: 'title',           // title | play | paused | clear | win
  level: 0, diff: 1,
  seed: Number.isFinite(seedParam) && seedParam ? seedParam : (Math.random() * 1e9) | 0,
  cols: 0, rows: 0, walls: null, cell: 32, ox: 0, oy: 0,
  player: { x: 0, y: 0, px: 0, py: 0, fx: 0, fy: 0, tx: 0, ty: 0, t: 1, face: 1 },
  exit: { x: 0, y: 0 }, keyCell: { x: 0, y: 0 }, hasKey: false,
  shards: [], shardsGot: 0,
  shade: null, shadeTimer: 0, shadeStun: 0,
  explored: new Set(), trail: [],
  time: 0, moves: 0, score: 0, totalScore: 0, totalTime: 0, totalMoves: 0,
  hints: 0, hintPath: null, hintUntil: 0,
  flareCd: 0, flareT: 0, invuln: 0, wideLight: false,
  message: '', messageUntil: 0, flash: 0,
  autoPath: [], particles: [], buttons: [],
  par: 0, clearStats: null, muted: false, now: 0,
  unlocked: Math.min(LEVELS.length, Math.max(1, Number(localStorage.getItem('emberwick.unlocked')) || 1)),
  best: Number(localStorage.getItem('emberwick.best')) || 0,
};
const held = new Set();
let audioCtx = null;

function say(text) {
  const el = document.getElementById('status');
  if (el) el.textContent = text;
}
function message(text, seconds = 2.6) {
  G.message = text;
  G.messageUntil = G.now + seconds;
  say(text);
}
function beep(freq, dur = 0.09, type = 'sine', gain = 0.05, when = 0) {
  if (G.muted) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime + when;
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  } catch { /* sound is decoration; never break the game for it */ }
}
const sfx = {
  step: () => beep(180 + Math.random() * 40, 0.03, 'triangle', 0.012),
  bump: () => beep(90, 0.06, 'square', 0.02),
  shard: () => { beep(880, 0.1, 'sine', 0.05); beep(1318, 0.14, 'sine', 0.04, 0.06); },
  key: () => [659, 880, 1174].forEach((f, i) => beep(f, 0.16, 'triangle', 0.05, i * 0.09)),
  flare: () => beep(523, 0.25, 'sawtooth', 0.025),
  caught: () => { beep(196, 0.3, 'sawtooth', 0.06); beep(147, 0.4, 'sawtooth', 0.05, 0.12); },
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => beep(f, 0.28, 'triangle', 0.055, i * 0.13)),
};

function layout() {
  G.cell = Math.floor(Math.min((PLAY.w - 28) / G.cols, (PLAY.h - 28) / G.rows));
  G.ox = PLAY.x + (PLAY.w - G.cell * G.cols) / 2;
  G.oy = PLAY.y + (PLAY.h - G.cell * G.rows) / 2;
}
const cellCenter = (x, y) => ({ x: G.ox + (x + 0.5) * G.cell, y: G.oy + (y + 0.5) * G.cell });

function startLevel(level, keepTotals = true) {
  const spec = LEVELS[level];
  G.level = level;
  G.cols = spec.cols; G.rows = spec.rows;
  const rnd = createRandom(G.seed * 7919 + level * 104729 + 13);
  G.walls = GENERATORS[spec.algo](spec.cols, spec.rows, rnd);
  braid(G.walls, spec.cols, spec.rows, spec.braid, rnd);
  layout();

  const start = { x: 0, y: spec.rows - 1 };
  const fromStart = bfs(G.walls, spec.cols, spec.rows, start.x, start.y);
  // Exit: the farthest reachable cell from the start. Key: a far dead end that is
  // not the exit, so the route bends back through the maze. Shards: other dead ends
  // and far corners, spread out.
  let exit = start, bestD = -1;
  for (let i = 0; i < spec.cols * spec.rows; i++)
    if (fromStart.dist[i] > bestD) { bestD = fromStart.dist[i]; exit = { x: i % spec.cols, y: (i / spec.cols) | 0 }; }
  const deadEnds = [];
  for (let y = 0; y < spec.rows; y++) for (let x = 0; x < spec.cols; x++) {
    const open = 4 - [1, 2, 4, 8].filter(b => G.walls[y * spec.cols + x] & b).length;
    if (open === 1 && !(x === start.x && y === start.y) && !(x === exit.x && y === exit.y))
      deadEnds.push({ x, y, d: fromStart.dist[y * spec.cols + x] });
  }
  deadEnds.sort((a, b) => b.d - a.d);
  const keyCell = deadEnds.length ? deadEnds[Math.min(1, deadEnds.length - 1)] : { x: spec.cols - 1, y: 0 };
  const fromKey = bfs(G.walls, spec.cols, spec.rows, keyCell.x, keyCell.y);
  G.par = fromStart.dist[keyCell.y * spec.cols + keyCell.x] + fromKey.dist[exit.y * spec.cols + exit.x];

  const shardPool = deadEnds.filter(c => !(c.x === keyCell.x && c.y === keyCell.y));
  for (let i = shardPool.length - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    [shardPool[i], shardPool[j]] = [shardPool[j], shardPool[i]];
  }
  G.shards = shardPool.slice(0, spec.shards).map(c => ({ x: c.x, y: c.y, got: false }));
  while (G.shards.length < spec.shards) {
    const x = (rnd() * spec.cols) | 0, y = (rnd() * spec.rows) | 0;
    if (!G.shards.some(s => s.x === x && s.y === y) && !(x === start.x && y === start.y))
      G.shards.push({ x, y, got: false });
  }

  G.exit = exit; G.keyCell = { x: keyCell.x, y: keyCell.y }; G.hasKey = false;
  G.player = { x: start.x, y: start.y, px: start.x, py: start.y, fx: start.x, fy: start.y, tx: start.x, ty: start.y, t: 1, face: 1 };
  G.shade = spec.shade
    ? { x: exit.x, y: exit.y, px: exit.x, py: exit.y, fx: exit.x, fy: exit.y, tx: exit.x, ty: exit.y, t: 1 }
    : null;
  G.shadeTimer = 1.2; G.shadeStun = 0;
  G.explored = new Set(); G.trail = [{ x: start.x, y: start.y }];
  G.time = 0; G.moves = 0; G.shardsGot = 0; G.hints = 0;
  G.hintPath = null; G.flareCd = 0; G.flareT = 0; G.invuln = 0; G.autoPath = [];
  if (!keepTotals) { G.totalScore = 0; G.totalTime = 0; G.totalMoves = 0; }
  reveal(start.x, start.y);
  say(`Depth ${level + 1}: ${spec.name}. Find the Sun Key, then reach the exit gate.`);
}

function reveal(cx, cy, radius) {
  const r = radius ?? (G.wideLight ? 99 : DIFFS[G.diff].light);
  const ri = Math.ceil(r);
  for (let y = Math.max(0, cy - ri); y <= Math.min(G.rows - 1, cy + ri); y++)
    for (let x = Math.max(0, cx - ri); x <= Math.min(G.cols - 1, cx + ri); x++)
      if (Math.hypot(x - cx, y - cy) <= r) G.explored.add(y * G.cols + x);
}
const exploredPct = () => Math.round(100 * G.explored.size / (G.cols * G.rows));

// ---------- movement & rules ----------
function canGo(x, y, dir) { return !(G.walls[y * G.cols + x] & dir.bit); }

function burst(cx, cy, colour, n = 14, speed = 90) {
  const c = cellCenter(cx, cy);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.85);
    G.particles.push({ x: c.x, y: c.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 26, life: 0.55 + Math.random() * 0.5, t: 0, colour, r: 1.6 + Math.random() * 2.4 });
  }
}

function onEnterCell(x, y) {
  reveal(x, y);
  G.trail.push({ x, y });
  if (G.trail.length > 400) G.trail.shift();
  for (const s of G.shards) {
    if (!s.got && s.x === x && s.y === y) {
      s.got = true; G.shardsGot++;
      G.score += Math.round(100 * DIFFS[G.diff].scoreScale);
      burst(x, y, '#ffb454', 16);
      sfx.shard();
      message(`Ember shard gathered — ${G.shardsGot} of ${G.shards.length}.`);
    }
  }
  if (!G.hasKey && x === G.keyCell.x && y === G.keyCell.y) {
    G.hasKey = true;
    G.score += Math.round(250 * DIFFS[G.diff].scoreScale);
    burst(x, y, '#ffd76a', 26, 120);
    sfx.key();
    message('The Sun Key is yours. The exit gate will open now — follow the compass.');
  }
  if (x === G.exit.x && y === G.exit.y) {
    if (G.hasKey) clearLevel();
    else message('The gate is sealed. It wants the Sun Key first.');
  }
}

function tryStep(dir) {
  const p = G.player;
  if (p.t < 1) return false;
  if (!canGo(p.x, p.y, dir)) { sfx.bump(); return false; }
  p.fx = p.x; p.fy = p.y;
  p.tx = p.x + dir.dx; p.ty = p.y + dir.dy;
  p.x = p.tx; p.y = p.ty; p.t = 0;
  if (dir.dx) p.face = dir.dx;
  G.moves++;
  sfx.step();
  onEnterCell(p.x, p.y);
  return true;
}

function clearLevel() {
  const spec = LEVELS[G.level];
  const parTime = G.par * 0.55;
  const timeBonus = Math.max(0, Math.round((parTime - G.time) * 6));
  const exploreBonus = exploredPct() * 2;
  const levelScore = Math.round((500 + timeBonus + exploreBonus) * DIFFS[G.diff].scoreScale);
  G.score += levelScore;
  const ratio = G.par ? G.moves / G.par : 1;
  const stars = ratio <= 1.35 && G.hints === 0 ? 3 : ratio <= 2.1 ? 2 : 1;
  G.clearStats = {
    name: spec.name, time: G.time, moves: G.moves, par: G.par,
    shards: G.shardsGot, shardTotal: G.shards.length, explored: exploredPct(),
    hints: G.hints, levelScore, stars, last: G.level === LEVELS.length - 1,
  };
  G.totalScore += G.score; G.totalTime += G.time; G.totalMoves += G.moves;
  G.unlocked = Math.max(G.unlocked, Math.min(LEVELS.length, G.level + 2));
  localStorage.setItem('emberwick.unlocked', String(G.unlocked));
  if (G.clearStats.last) {
    if (G.totalScore > G.best) { G.best = G.totalScore; localStorage.setItem('emberwick.best', String(G.best)); }
    G.screen = 'win';
  } else G.screen = 'clear';
  burst(G.exit.x, G.exit.y, '#7ef0c9', 42, 150);
  sfx.win();
  say(`${spec.name} escaped in ${fmtTime(G.time)}, ${G.moves} moves.`);
}

function flare() {
  if (G.screen !== 'play' || G.flareCd > 0) return;
  G.flareCd = 6; G.flareT = 0.9;
  reveal(G.player.x, G.player.y, DIFFS[G.diff].light + 2.6);
  burst(G.player.x, G.player.y, '#ffe9a8', 30, 170);
  sfx.flare();
  if (G.shade && Math.hypot(G.shade.x - G.player.x, G.shade.y - G.player.y) <= 4.5) {
    G.shadeStun = 3.2;
    message('Lantern flare! The Shade recoils, stunned.');
  } else message('Lantern flare — the dark falls back for a moment.');
}

function hint() {
  if (G.screen !== 'play') return;
  const target = G.hasKey ? G.exit : G.keyCell;
  const { prev } = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y);
  G.hintPath = pathTo(prev, G.cols, target.x, target.y);
  G.hintUntil = G.now + 2.8;
  G.hints++; G.time += 5;
  message(`A thread of light shows the way (+5s). ${G.hintPath.length - 1} steps to the ${G.hasKey ? 'gate' : 'Sun Key'}.`);
  beep(1046, 0.18, 'sine', 0.04);
}

function shadeStep() {
  const s = G.shade;
  if (!s || s.t < 1) return;
  const { dist, prev } = bfs(G.walls, G.cols, G.rows, s.x, s.y);
  const dToPlayer = dist[G.player.y * G.cols + G.player.x];
  let next = null;
  if (G.shadeStun > 0) {
    // flee: neighbour that maximises distance from the player
    const fromPlayer = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y).dist;
    let best = -1;
    for (const d of DIRS) if (canGo(s.x, s.y, d)) {
      const nx = s.x + d.dx, ny = s.y + d.dy, v = fromPlayer[ny * G.cols + nx];
      if (v > best) { best = v; next = { x: nx, y: ny }; }
    }
  } else if (dToPlayer >= 0 && dToPlayer <= 11) {
    const path = pathTo(prev, G.cols, G.player.x, G.player.y);
    if (path.length > 1) next = path[1];
  } else {
    const opts = DIRS.filter(d => canGo(s.x, s.y, d));
    if (opts.length) { const d = opts[(Math.random() * opts.length) | 0]; next = { x: s.x + d.dx, y: s.y + d.dy }; }
  }
  if (next) {
    s.fx = s.x; s.fy = s.y; s.tx = next.x; s.ty = next.y;
    s.x = next.x; s.y = next.y; s.t = 0;
  }
}

function checkCatch() {
  const s = G.shade;
  if (!s || G.invuln > 0 || G.shadeStun > 0 || G.screen !== 'play') return;
  if (s.x === G.player.x && s.y === G.player.y) {
    const penalty = DIFFS[G.diff].catchPenalty;
    G.time += penalty;
    G.flash = 0.5; G.invuln = 2.5;
    if (G.shardsGot > 0) { G.shardsGot--; const got = G.shards.filter(sh => sh.got); got[got.length - 1].got = false; }
    // banish the Shade to the far corner
    const far = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y);
    let bi = 0, bd = -1;
    for (let i = 0; i < far.dist.length; i++) if (far.dist[i] > bd) { bd = far.dist[i]; bi = i; }
    s.x = s.fx = s.tx = s.px = bi % G.cols;
    s.y = s.fy = s.ty = s.py = (bi / G.cols) | 0;
    s.t = 1;
    burst(G.player.x, G.player.y, '#9a7bff', 22, 130);
    sfx.caught();
    message(`The Shade catches you! +${penalty}s${G.shardsGot >= 0 ? ' and an ember is lost' : ''}. It is banished — for now.`);
  }
}

function update(dt) {
  G.now += dt;
  for (const pt of G.particles) {
    pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    pt.vy += 130 * dt; pt.vx *= (1 - 1.6 * dt);
  }
  G.particles = G.particles.filter(pt => pt.t < pt.life);
  if (G.flash > 0) G.flash -= dt;
  if (G.screen !== 'play') return;

  G.time += dt;
  G.flareCd = Math.max(0, G.flareCd - dt);
  G.flareT = Math.max(0, G.flareT - dt);
  G.invuln = Math.max(0, G.invuln - dt);
  G.shadeStun = Math.max(0, G.shadeStun - dt);

  const p = G.player;
  if (p.t < 1) {
    p.t = Math.min(1, p.t + dt / 0.115);
    const e = p.t * p.t * (3 - 2 * p.t);
    p.px = p.fx + (p.tx - p.fx) * e;
    p.py = p.fy + (p.ty - p.fy) * e;
  } else {
    p.px = p.x; p.py = p.y;
    let dir = null;
    for (const code of held) {
      dir = { ArrowUp: DIRS[0], KeyW: DIRS[0], ArrowRight: DIRS[1], KeyD: DIRS[1], ArrowDown: DIRS[2], KeyS: DIRS[2], ArrowLeft: DIRS[3], KeyA: DIRS[3] }[code] || dir;
    }
    if (dir) { G.autoPath = []; tryStep(dir); }
    else if (G.autoPath.length) {
      const next = G.autoPath[0];
      const d = DIRS.find(dd => p.x + dd.dx === next.x && p.y + dd.dy === next.y);
      if (d && canGo(p.x, p.y, d)) { G.autoPath.shift(); tryStep(d); }
      else G.autoPath = [];
    }
  }

  const s = G.shade;
  if (s) {
    if (s.t < 1) {
      s.t = Math.min(1, s.t + dt / 0.3);
      const e = s.t * s.t * (3 - 2 * s.t);
      s.px = s.fx + (s.tx - s.fx) * e;
      s.py = s.fy + (s.ty - s.fy) * e;
    } else { s.px = s.x; s.py = s.y; }
    G.shadeTimer -= dt;
    if (G.shadeTimer <= 0) {
      shadeStep();
      const base = LEVELS[G.level].shade || 0.5;
      G.shadeTimer = base * DIFFS[G.diff].shadeScale * (G.shadeStun > 0 ? 0.7 : 1);
    }
    checkCatch();
  }
}

// ---------- rendering ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let viewScale = 1, viewOX = 0, viewOY = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  viewScale = Math.min(canvas.width / W, canvas.height / H);
  viewOX = (canvas.width - W * viewScale) / 2;
  viewOY = (canvas.height - H * viewScale) / 2;
}
addEventListener('resize', resize);
resize();

const fmtTime = (t) => {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, colour, align = 'left', font = SANS, weight = 600) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function button(id, x, y, w, h, label, opts = {}) {
  const hover = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  ctx.fillStyle = opts.primary ? (hover ? '#e8a33d' : '#c9822a') : (hover ? '#2c3548' : '#1d2434');
  rr(x, y, w, h, 9); ctx.fill();
  ctx.strokeStyle = opts.primary ? '#ffd76a' : '#3d4a63';
  ctx.lineWidth = 1.2; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, opts.size || 15, opts.primary ? '#231604' : '#e8e2d4', 'center', SANS, 700);
  G.buttons.push({ id, x, y, w, h });
}
const mouse = { x: -99, y: -99 };

function drawBackdrop() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#101623'); g.addColorStop(0.55, '#0b0e14'); g.addColorStop(1, '#07090e');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // faint stars / dust motes in the gloom
  for (let i = 0; i < 90; i++) {
    const x = hash2(i, 7, 3) * W, y = hash2(i, 11, 5) * H;
    ctx.fillStyle = `rgba(255,233,184,${0.05 + 0.1 * hash2(i, 3, 9)})`;
    ctx.beginPath(); ctx.arc(x, y, 1 + hash2(i, 5, 1) * 1.4, 0, 7); ctx.fill();
  }
}

function drawHeader() {
  const spec = LEVELS[G.level];
  text('EMBERWICK', 30, 34, 27, '#ffd76a', 'left', FONT, 700);
  text('the lantern maze', 232, 37, 15, '#9aa5b8', 'left', FONT, 400);
  text(`Depth ${G.level + 1} of ${LEVELS.length} — ${spec.name}`, 30, 64, 15, '#cfd6e4');
  text(`${spec.cols}×${spec.rows} · ${ALGO_LABEL[spec.algo]} · seed ${G.seed}`, 330, 64, 13, '#77839a');

  const stats = [
    ['TIME', fmtTime(G.time), '#ffe9a8'],
    ['MOVES', String(G.moves), '#e8e2d4'],
    ['SHARDS', `${G.shardsGot}/${G.shards.length}`, '#ffb454'],
    ['EXPLORED', `${exploredPct()}%`, '#7ef0c9'],
    ['SCORE', String(G.screen === 'clear' || G.screen === 'win' ? G.totalScore : G.totalScore + G.score), '#ffd76a'],
  ];
  let x = 700;
  for (const [label, value, colour] of stats) {
    text(label, x, 24, 11, '#77839a', 'center', SANS, 700);
    text(value, x, 50, 25, colour, 'center', SANS, 800);
    x += 104;
  }
  // Sun Key pill
  const kx = 1170;
  ctx.fillStyle = G.hasKey ? '#3a2c10' : '#1a1f2b';
  rr(kx - 62, 58, 124, 24, 12); ctx.fill();
  ctx.strokeStyle = G.hasKey ? '#ffd76a' : '#39445c'; ctx.stroke();
  drawKeyIcon(kx - 42, 70, 0.62, G.hasKey ? '#ffd76a' : '#5b6a84');
  text(G.hasKey ? 'SUN KEY' : 'NO KEY YET', kx + 8, 71, 12, G.hasKey ? '#ffd76a' : '#77839a', 'center', SANS, 800);
}

function drawKeyIcon(x, y, scale, colour) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(-6, 0, 6, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(16, 0); ctx.stroke();
  ctx.fillRect(11, 0, 3, 7); ctx.fillRect(16, 0, 3, 5);
  ctx.restore();
}

function drawMaze() {
  ctx.fillStyle = '#0d1119';
  rr(PLAY.x, PLAY.y, PLAY.w, PLAY.h, 14); ctx.fill();
  ctx.strokeStyle = '#2a3448'; ctx.lineWidth = 1.5; ctx.stroke();
  const { cols, rows, cell } = G;
  const pulse = 0.5 + 0.5 * Math.sin(G.now * 3.2);

  // floor tiles: explored stone is warm and detailed, unexplored is a faint silhouette
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const px = G.ox + x * cell, py = G.oy + y * cell;
    const seen = G.explored.has(y * cols + x);
    const v = hash2(x, y, G.level * 31 + G.seed % 97);
    if (seen) {
      const base = (x + y) % 2 ? 46 : 40;
      ctx.fillStyle = `rgb(${base + v * 12},${base + 8 + v * 10},${base + 20 + v * 12})`;
    } else {
      ctx.fillStyle = `rgba(30,38,55,${0.62 + v * 0.22})`;
    }
    ctx.fillRect(px, py, cell, cell);
    if (seen && v > 0.72) { // moss flecks
      ctx.fillStyle = 'rgba(94,160,102,0.5)';
      ctx.beginPath();
      ctx.arc(px + cell * (0.25 + v * 0.5), py + cell * (0.3 + hash2(y, x, 4) * 0.45), cell * 0.07, 0, 7);
      ctx.fill();
    }
  }
  // trail of where you have walked
  ctx.strokeStyle = 'rgba(255,214,120,0.20)';
  ctx.lineWidth = Math.max(2, cell * 0.12);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  G.trail.forEach((c, i) => {
    const p = cellCenter(c.x, c.y);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  });
  ctx.stroke();

  // walls, drawn as mossy stone blocks with a lit top edge where explored
  const thick = Math.max(3, cell * 0.16);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const w = G.walls[y * cols + x];
    const px = G.ox + x * cell, py = G.oy + y * cell;
    const seen = G.explored.has(y * cols + x);
    const segs = [];
    if (w & 1) segs.push([px, py, px + cell, py]);
    if (w & 8) segs.push([px, py, px, py + cell]);
    if (y === rows - 1 && (w & 4)) segs.push([px, py + cell, px + cell, py + cell]);
    if (x === cols - 1 && (w & 2)) segs.push([px + cell, py, px + cell, py + cell]);
    for (const [x1, y1, x2, y2] of segs) {
      ctx.strokeStyle = seen ? '#62779c' : 'rgba(84,102,134,0.45)';
      ctx.lineWidth = thick; ctx.lineCap = 'square';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (seen) {
        ctx.strokeStyle = 'rgba(168,196,230,0.55)';
        ctx.lineWidth = Math.max(1, thick * 0.32);
        ctx.beginPath(); ctx.moveTo(x1, y1 - thick * 0.28); ctx.lineTo(x2, y2 - thick * 0.28); ctx.stroke();
      }
    }
  }

  // hint thread
  if (G.hintPath && G.now < G.hintUntil) {
    ctx.strokeStyle = `rgba(126,240,201,${0.55 + 0.35 * pulse})`;
    ctx.lineWidth = Math.max(2.5, cell * 0.14);
    ctx.setLineDash([cell * 0.32, cell * 0.22]);
    ctx.beginPath();
    G.hintPath.forEach((c, i) => {
      const p = cellCenter(c.x, c.y);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // ember shards
  for (const s of G.shards) {
    if (s.got || !G.explored.has(s.y * cols + s.x)) continue;
    const c = cellCenter(s.x, s.y), r = cell * (0.20 + 0.035 * pulse);
    const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, cell * 0.75);
    glow.addColorStop(0, 'rgba(255,150,60,0.40)'); glow.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(c.x, c.y, cell * 0.75, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffb454';
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - r * 1.5); ctx.lineTo(c.x + r, c.y); ctx.lineTo(c.x, c.y + r * 1.5); ctx.lineTo(c.x - r, c.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe9c4';
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - r * 0.8); ctx.lineTo(c.x + r * 0.45, c.y); ctx.lineTo(c.x, c.y + r * 0.8); ctx.lineTo(c.x - r * 0.45, c.y);
    ctx.closePath(); ctx.fill();
  }

  // Sun Key (always glints faintly, even unexplored, so it is worth hunting)
  if (!G.hasKey) {
    const c = cellCenter(G.keyCell.x, G.keyCell.y);
    const seen = G.explored.has(G.keyCell.y * cols + G.keyCell.x);
    const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, cell * 0.95);
    glow.addColorStop(0, `rgba(255,215,106,${seen ? 0.5 : 0.22 + 0.12 * pulse})`);
    glow.addColorStop(1, 'rgba(255,215,106,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(c.x, c.y, cell * 0.95, 0, 7); ctx.fill();
    drawKeyIcon(c.x - cell * 0.20, c.y + Math.sin(G.now * 2.4) * cell * 0.06, cell / 40, seen ? '#ffd76a' : 'rgba(255,215,106,0.75)');
  }

  // exit gate: a swirling dawn portal, chained until the key is held
  {
    const c = cellCenter(G.exit.x, G.exit.y);
    const open = G.hasKey;
    const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, cell * 1.25);
    glow.addColorStop(0, open ? 'rgba(126,240,201,0.55)' : 'rgba(120,140,180,0.30)');
    glow.addColorStop(1, 'rgba(126,240,201,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(c.x, c.y, cell * 1.25, 0, 7); ctx.fill();
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = open ? `rgba(126,240,201,${0.85 - i * 0.22})` : `rgba(150,168,200,${0.7 - i * 0.18})`;
      ctx.lineWidth = Math.max(2, cell * 0.09);
      ctx.beginPath();
      ctx.arc(c.x, c.y, cell * (0.42 - i * 0.11), G.now * (1.6 + i * 0.7) + i * 2.1, G.now * (1.6 + i * 0.7) + i * 2.1 + 4.4);
      ctx.stroke();
    }
    ctx.fillStyle = open ? '#d8fff0' : '#aebbd2';
    ctx.beginPath(); ctx.arc(c.x, c.y, cell * 0.10, 0, 7); ctx.fill();
    if (!open) { // chain links across the sealed gate
      ctx.strokeStyle = '#8b98b0'; ctx.lineWidth = Math.max(2, cell * 0.07);
      ctx.beginPath();
      ctx.moveTo(c.x - cell * 0.42, c.y - cell * 0.30); ctx.lineTo(c.x + cell * 0.42, c.y + cell * 0.30);
      ctx.moveTo(c.x + cell * 0.42, c.y - cell * 0.30); ctx.lineTo(c.x - cell * 0.42, c.y + cell * 0.30);
      ctx.stroke();
    }
    const labelX = Math.min(PLAY.x + PLAY.w - 62, Math.max(PLAY.x + 62, c.x));
    const labelY = c.y - cell * 0.72 < PLAY.y + 16 ? c.y + cell * 0.78 : c.y - cell * 0.72;
    ctx.fillStyle = 'rgba(10,14,22,0.78)';
    rr(labelX - 54, labelY - 12, 108, 24, 8); ctx.fill();
    text(open ? 'EXIT — OPEN' : 'EXIT GATE', labelX, labelY + 1, Math.max(11, Math.min(15, cell * 0.34)), open ? '#7ef0c9' : '#c3d2ea', 'center', SANS, 800);
  }

  drawShade(pulse);
  drawPlayer(pulse);

  // lantern light: warm pool around the player, darkness pooled at the edges
  const pc = cellCenter(G.player.px, G.player.py);
  const lightR = cell * (DIFFS[G.diff].light + (G.flareT > 0 ? 2.6 * (G.flareT / 0.9) : 0) + 0.6);
  const lg = ctx.createRadialGradient(pc.x, pc.y, cell * 0.4, pc.x, pc.y, lightR);
  lg.addColorStop(0, 'rgba(255,190,90,0.16)');
  lg.addColorStop(0.7, 'rgba(255,170,70,0.05)');
  lg.addColorStop(1, 'rgba(4,6,10,0.26)');
  ctx.save();
  rr(PLAY.x, PLAY.y, PLAY.w, PLAY.h, 14); ctx.clip();
  ctx.fillStyle = lg;
  ctx.fillRect(PLAY.x, PLAY.y, PLAY.w, PLAY.h);
  if (G.flareT > 0) {
    ctx.strokeStyle = `rgba(255,233,168,${G.flareT})`;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(pc.x, pc.y, cell * (1 + (0.9 - G.flareT) * 5), 0, 7); ctx.stroke();
  }
  ctx.restore();

  // particles
  for (const pt of G.particles) {
    ctx.globalAlpha = Math.max(0, 1 - pt.t / pt.life);
    ctx.fillStyle = pt.colour;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (G.flash > 0) {
    ctx.fillStyle = `rgba(120,80,220,${G.flash * 0.45})`;
    rr(PLAY.x, PLAY.y, PLAY.w, PLAY.h, 14); ctx.fill();
  }
  if (G.message && G.now < G.messageUntil && G.screen === 'play') {
    ctx.font = `600 16px ${SANS}`;
    const w = Math.min(PLAY.w - 40, ctx.measureText(G.message).width + 36);
    ctx.fillStyle = 'rgba(13,17,26,0.88)';
    rr(PLAY.x + (PLAY.w - w) / 2, PLAY.y + PLAY.h - 52, w, 38, 10); ctx.fill();
    ctx.strokeStyle = '#3d4a63'; ctx.stroke();
    text(G.message, PLAY.x + PLAY.w / 2, PLAY.y + PLAY.h - 32, 16, '#ffe9c4', 'center');
  }
}

function drawPlayer(pulse) {
  const p = G.player;
  const c = cellCenter(p.px, p.py);
  const s = G.cell;
  const bob = p.t < 1 ? Math.sin(G.now * 22) * s * 0.045 : Math.sin(G.now * 2.6) * s * 0.03;
  ctx.save();
  ctx.translate(c.x, c.y + bob);
  if (G.invuln > 0 && Math.floor(G.now * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  // cloak
  ctx.fillStyle = '#b3542e';
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.42);
  ctx.quadraticCurveTo(s * 0.34, -s * 0.30, s * 0.30, s * 0.40);
  ctx.quadraticCurveTo(0, s * 0.50, -s * 0.30, s * 0.40);
  ctx.quadraticCurveTo(-s * 0.34, -s * 0.30, 0, -s * 0.42);
  ctx.fill();
  ctx.fillStyle = '#8f3f20';
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.42);
  ctx.quadraticCurveTo(s * 0.20, -s * 0.28, s * 0.17, s * 0.42);
  ctx.quadraticCurveTo(0, s * 0.48, -s * 0.17, s * 0.42);
  ctx.quadraticCurveTo(-s * 0.20, -s * 0.28, 0, -s * 0.42);
  ctx.fill();
  // teal scarf, hood + face
  ctx.fillStyle = '#2e7f7a';
  rr(-s * 0.20, -s * 0.10, s * 0.40, s * 0.13, s * 0.06); ctx.fill();
  ctx.fillRect(-p.face * s * 0.24 - s * 0.05, -s * 0.02, s * 0.10, s * 0.30);
  ctx.fillStyle = '#5c2a16';
  ctx.beginPath(); ctx.arc(0, -s * 0.26, s * 0.23, 0, 7); ctx.fill();
  ctx.fillStyle = '#f6d3a3';
  ctx.beginPath(); ctx.arc(p.face * s * 0.03, -s * 0.22, s * 0.165, 0, 7); ctx.fill();
  ctx.fillStyle = '#2a1a10';
  ctx.beginPath(); ctx.arc(p.face * s * 0.09, -s * 0.24, s * 0.032, 0, 7); ctx.fill();
  ctx.strokeStyle = '#a86a42'; ctx.lineWidth = Math.max(1.2, s * 0.03);
  ctx.beginPath(); ctx.arc(p.face * s * 0.05, -s * 0.16, s * 0.06, 0.3, 2.2); ctx.stroke();
  // lantern on a short pole, swinging with the walk
  const lx = p.face * s * 0.42, ly = s * 0.10 + Math.sin(G.now * 5) * s * 0.03;
  ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(2, s * 0.06);
  ctx.beginPath(); ctx.moveTo(p.face * s * 0.18, -s * 0.05); ctx.lineTo(lx, ly - s * 0.20); ctx.stroke();
  const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, s * 0.85);
  glow.addColorStop(0, `rgba(255,200,100,${0.75 + 0.2 * pulse})`);
  glow.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lx, ly, s * 0.85, 0, 7); ctx.fill();
  ctx.fillStyle = '#3a2c18';
  rr(lx - s * 0.11, ly - s * 0.16, s * 0.22, s * 0.32, s * 0.05); ctx.fill();
  ctx.fillStyle = '#ffd76a';
  rr(lx - s * 0.07, ly - s * 0.11, s * 0.14, s * 0.22, s * 0.04); ctx.fill();
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath(); ctx.arc(lx, ly, s * 0.045, 0, 7); ctx.fill();
  ctx.restore();
}

function drawShade(pulse) {
  const s = G.shade;
  if (!s) return;
  const seen = G.explored.has(s.y * G.cols + s.x) ||
    Math.hypot(s.x - G.player.x, s.y - G.player.y) <= DIFFS[G.diff].light + 0.5;
  if (!seen) return;
  const c = cellCenter(s.px, s.py);
  const u = G.cell;
  ctx.save();
  ctx.translate(c.x, c.y + Math.sin(G.now * 3.4) * u * 0.05);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, u * 0.9);
  glow.addColorStop(0, 'rgba(110,80,220,0.35)'); glow.addColorStop(1, 'rgba(110,80,220,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, u * 0.9, 0, 7); ctx.fill();
  ctx.fillStyle = G.shadeStun > 0 ? 'rgba(70,60,110,0.92)' : 'rgba(24,18,44,0.96)';
  ctx.beginPath();
  ctx.moveTo(0, -u * 0.46);
  ctx.quadraticCurveTo(u * 0.36, -u * 0.34, u * 0.30, u * 0.30);
  for (let i = 0; i < 4; i++) {
    const x0 = u * (0.30 - i * 0.20);
    ctx.quadraticCurveTo(x0 - u * 0.10, u * (0.48 + 0.08 * Math.sin(G.now * 6 + i * 1.7)), x0 - u * 0.20, u * 0.30);
  }
  ctx.quadraticCurveTo(-u * 0.36, -u * 0.34, 0, -u * 0.46);
  ctx.fill();
  // eyes track the player; spirals when stunned
  const dx = Math.sign(G.player.x - s.x) * u * 0.05;
  ctx.fillStyle = G.shadeStun > 0 ? '#c9b8ff' : '#b79aff';
  for (const ex of [-0.13, 0.13]) {
    ctx.beginPath(); ctx.arc(ex * u + dx, -u * 0.16, u * (0.045 + 0.012 * pulse), 0, 7); ctx.fill();
  }
  if (G.shadeStun > 0) text('✦ ✦', 0, -u * 0.58, Math.max(11, u * 0.3), '#c9b8ff', 'center');
  ctx.restore();
}

function drawSidebar() {
  ctx.fillStyle = '#111724';
  rr(SIDE.x, SIDE.y, SIDE.w, SIDE.h, 14); ctx.fill();
  ctx.strokeStyle = '#2a3448'; ctx.lineWidth = 1.5; ctx.stroke();
  const x = SIDE.x + 20, w = SIDE.w - 40;
  let y = SIDE.y + 28;

  text('EXPLORED MAP', x, y, 14, '#ffd76a', 'left', SANS, 800);
  text(`${exploredPct()}% charted`, SIDE.x + SIDE.w - 20, y, 14, '#7ef0c9', 'right', SANS, 700);
  y += 16;
  // progress bar
  ctx.fillStyle = '#1c2436'; rr(x, y, w, 9, 5); ctx.fill();
  ctx.fillStyle = '#3fae8a'; rr(x, y, Math.max(9, w * exploredPct() / 100), 9, 5); ctx.fill();
  y += 22;

  // minimap: only charted cells appear, so the map visibly fills as you explore
  const mapH = 164;
  const ms = Math.min(w / G.cols, mapH / G.rows);
  const mx = SIDE.x + (SIDE.w - ms * G.cols) / 2, my = y + (mapH - ms * G.rows) / 2;
  ctx.fillStyle = '#0a0e16'; rr(x, y, w, mapH, 9); ctx.fill();
  ctx.strokeStyle = '#26314a'; ctx.stroke();
  for (let cy = 0; cy < G.rows; cy++) for (let cx = 0; cx < G.cols; cx++) {
    if (!G.explored.has(cy * G.cols + cx)) continue;
    ctx.fillStyle = (cx + cy) % 2 ? '#2e3c58' : '#27334c';
    ctx.fillRect(mx + cx * ms, my + cy * ms, ms - 0.5, ms - 0.5);
  }
  const dot = (cx, cy, colour, r) => {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(mx + (cx + 0.5) * ms, my + (cy + 0.5) * ms, r, 0, 7); ctx.fill();
  };
  for (const s of G.shards) if (!s.got && G.explored.has(s.y * G.cols + s.x)) dot(s.x, s.y, '#ffb454', Math.max(2, ms * 0.22));
  if (!G.hasKey) dot(G.keyCell.x, G.keyCell.y, '#ffd76a', Math.max(2.6, ms * 0.30));
  dot(G.exit.x, G.exit.y, G.hasKey ? '#7ef0c9' : '#7e93b5', Math.max(3, ms * 0.34));
  if (G.shade && G.explored.has(G.shade.y * G.cols + G.shade.x)) dot(G.shade.x, G.shade.y, '#9a7bff', Math.max(2.6, ms * 0.30));
  dot(G.player.x, G.player.y, '#fff3cf', Math.max(3.2, ms * 0.36));
  ctx.strokeStyle = '#ffb454'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(mx + (G.player.x + 0.5) * ms, my + (G.player.y + 0.5) * ms, Math.max(5, ms * 0.52), 0, 7); ctx.stroke();
  y += mapH + 22;

  // objective + compass
  const target = G.hasKey ? G.exit : G.keyCell;
  const dist = Math.abs(target.x - G.player.x) + Math.abs(target.y - G.player.y);
  text(G.hasKey ? 'OBJECTIVE — REACH THE GATE' : 'OBJECTIVE — FIND THE SUN KEY', x, y, 13, '#ffd76a', 'left', SANS, 800);
  y += 26;
  const ang = Math.atan2(target.y - G.player.y, target.x - G.player.x);
  ctx.save();
  ctx.translate(x + 18, y);
  ctx.strokeStyle = '#3d4a63'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, 17, 0, 7); ctx.stroke();
  ctx.rotate(ang);
  ctx.fillStyle = G.hasKey ? '#7ef0c9' : '#ffd76a';
  ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-7, -6); ctx.lineTo(-3, 0); ctx.lineTo(-7, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
  text(G.hasKey ? 'The gate stands open.' : 'Follow the golden glint —', x + 48, y - 10, 13.5, '#cfd6e4');
  text(G.hasKey ? 'Run for the dawn!' : 'the key hides in a dead end.', x + 48, y + 8, 13.5, '#cfd6e4');
  text(`${dist} paces as the crow flies · par ${G.par}`, x + 48, y + 26, 12, '#77839a');
  y += 48;

  // legend
  const legend = [
    ['#fff3cf', 'you'], ['#ffd76a', 'Sun Key'], ['#7ef0c9', 'exit gate'],
    ['#ffb454', 'ember shard'], ['#9a7bff', 'the Shade'],
  ];
  let lx = x;
  for (const [colour, label] of legend) {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(lx + 5, y, 5, 0, 7); ctx.fill();
    text(label, lx + 15, y + 1, 12.5, '#aeb8ca');
    lx += 24 + ctx.measureText(label).width + 14;
    if (lx > SIDE.x + SIDE.w - 90) { lx = x; y += 20; }
  }
  y += 28;

  // action buttons (also keyboard: Space / H / P / R)
  const bw = (w - 10) / 2;
  button('flare', x, y, bw, 37, G.flareCd > 0 ? `Flare ${G.flareCd.toFixed(0)}s` : '✦ Flare (Space)');
  button('hint', x + bw + 10, y, bw, 37, 'Hint +5s (H)');
  y += 45;
  button('pause', x, y, bw, 37, G.screen === 'paused' ? 'Resume (P)' : 'Pause (P)');
  button('restart', x + bw + 10, y, bw, 37, 'Restart (R)');
  y += 47;

  // touch / mouse direction pad
  const pad = 40, pcx = SIDE.x + SIDE.w / 2, pcy = y + pad + 4;
  button('up', pcx - pad / 2, pcy - pad - 4, pad, pad, '▲', { size: 17 });
  button('left', pcx - pad * 1.5 - 4, pcy, pad, pad, '◀', { size: 17 });
  button('down', pcx - pad / 2, pcy, pad, pad, '▼', { size: 17 });
  button('right', pcx + pad / 2 + 4, pcy, pad, pad, '▶', { size: 17 });
  text('Arrows / WASD walk · click a corridor', pcx, pcy + pad + 18, 12.5, '#77839a', 'center');
  text('to pathfind · swipe on touch · M mute', pcx, pcy + pad + 35, 12.5, '#77839a', 'center');
}

function overlayPanel(w, h) {
  ctx.fillStyle = 'rgba(5,7,11,0.62)';
  ctx.fillRect(0, 0, W, H);
  const x = (W - w) / 2, y = (H - h) / 2;
  ctx.fillStyle = '#141b29';
  rr(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = '#c9822a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,215,106,0.35)'; ctx.lineWidth = 1;
  rr(x + 7, y + 7, w - 14, h - 14, 13); ctx.stroke();
  return { x, y, w, h };
}

function drawTitle() {
  const p = overlayPanel(760, 560);
  const cx = W / 2;
  text('✦  EMBERWICK  ✦', cx, p.y + 62, 52, '#ffd76a', 'center', FONT, 700);
  text('— the lantern maze —', cx, p.y + 104, 21, '#cfd6e4', 'center', FONT, 400);
  const lines = [
    'Eight stone depths. One lantern. Dawn is a rumour until you earn it.',
    'Find each depth’s Sun Key, gather ember shards, and step through',
    'the exit gate — while the Shade hunts your light. Every run is',
    'timed and counted, and the map fills in as you explore.',
  ];
  lines.forEach((l, i) => text(l, cx, p.y + 146 + i * 25, 16.5, '#aeb8ca', 'center', SANS, 500));

  text('DIFFICULTY', cx, p.y + 268, 13, '#77839a', 'center', SANS, 800);
  DIFFS.forEach((d, i) => {
    const bw = 168, bx = cx - bw * 1.5 - 12 + i * (bw + 12);
    button(`diff${i}`, bx, p.y + 284, bw, 44, d.label, { primary: G.diff === i, size: 17 });
  });
  text('Cozy: brighter lantern, slower Shade · Dire: dim light, fast Shade, richer score', cx, p.y + 346, 13, '#77839a', 'center');

  button('start', cx - 170, p.y + 372, 340, 58, G.level > 0 ? `▶  Continue — Depth ${G.level + 1}` : '▶  Light the lantern', { primary: true, size: 20 });

  // depth select (unlocked depths)
  text('DEPTHS', cx, p.y + 462, 12, '#77839a', 'center', SANS, 800);
  LEVELS.forEach((lv, i) => {
    const bx = cx - 4 * 52 + i * 52;
    const locked = i + 1 > G.unlocked;
    button(`level${i}`, bx, p.y + 478, 44, 40, locked ? '🔒' : String(i + 1), { primary: G.level === i && !locked, size: 16 });
  });
  if (G.best) text(`Best full descent: ${G.best} points`, cx, p.y + 540, 14, '#ffb454', 'center');
  else text('Arrows / WASD · click to pathfind · Space flare · H hint · P pause', cx, p.y + 540, 13.5, '#77839a', 'center');
}

function drawClear(winGame) {
  const st = G.clearStats;
  const p = overlayPanel(640, winGame ? 520 : 480);
  const cx = W / 2;
  text(winGame ? '☀ DAWN, AT LAST ☀' : '✦ DEPTH ESCAPED ✦', cx, p.y + 56, 38, '#ffd76a', 'center', FONT, 700);
  text(winGame ? 'You carried the last lantern out of Emberwick.' : `${st.name} lies behind you. The stair descends…`, cx, p.y + 96, 16, '#cfd6e4', 'center');
  for (let i = 0; i < 3; i++)
    text(i < st.stars ? '★' : '☆', cx - 52 + i * 52, p.y + 140, 44, i < st.stars ? '#ffd76a' : '#46536c', 'center');
  const rows = winGame ? [
    ['Total time', fmtTime(G.totalTime)], ['Total moves', String(G.totalMoves)],
    ['Final depth time', fmtTime(st.time)], ['Final depth moves', `${st.moves} (par ${st.par})`],
    ['Shards in the deep', `${st.shards}/${st.shardTotal}`], ['Map charted', `${st.explored}%`],
    ['TOTAL SCORE', String(G.totalScore)], ['Best descent', String(Math.max(G.best, G.totalScore))],
  ] : [
    ['Time', fmtTime(st.time)], ['Moves', `${st.moves} (par ${st.par})`],
    ['Ember shards', `${st.shards}/${st.shardTotal}`], ['Map charted', `${st.explored}%`],
    ['Hints used', String(st.hints)], ['Depth score', `+${st.levelScore}`],
    ['Running total', String(G.totalScore)],
  ];
  rows.forEach(([k, v], i) => {
    const y = p.y + 188 + i * 30;
    const hot = k.includes('TOTAL');
    text(k, cx - 190, y, hot ? 18 : 16, hot ? '#ffd76a' : '#9aa5b8', 'left', SANS, hot ? 800 : 600);
    text(v, cx + 190, y, hot ? 20 : 16, hot ? '#ffd76a' : '#e8e2d4', 'right', SANS, 800);
  });
  const by = p.y + p.h - 78;
  if (winGame) {
    button('again', cx - 260, by, 250, 54, '↻  Descend again', { primary: true, size: 18 });
    button('title', cx + 10, by, 250, 54, 'Title screen', { size: 18 });
  } else {
    button('next', cx - 260, by, 250, 54, `▶  Depth ${G.level + 2}: ${LEVELS[G.level + 1].name}`, { primary: true, size: 16 });
    button('replay', cx + 10, by, 250, 54, '↻  Replay depth', { size: 18 });
  }
}

function drawPaused() {
  const p = overlayPanel(460, 330);
  const cx = W / 2;
  text('❚❚  PAUSED', cx, p.y + 58, 36, '#ffd76a', 'center', FONT, 700);
  text('The lantern gutters, but does not go out.', cx, p.y + 98, 15.5, '#aeb8ca', 'center');
  text(`Depth ${G.level + 1} · ${fmtTime(G.time)} · ${G.moves} moves · ${exploredPct()}% charted`, cx, p.y + 130, 15, '#cfd6e4', 'center');
  button('resume', cx - 140, p.y + 162, 280, 52, '▶  Resume', { primary: true, size: 18 });
  button('restart2', cx - 140, p.y + 226, 134, 46, 'Restart', { size: 16 });
  button('title2', cx + 6, p.y + 226, 134, 46, 'Title', { size: 16 });
}

function draw() {
  ctx.setTransform(viewScale, 0, 0, viewScale, viewOX, viewOY);
  G.buttons = [];
  drawBackdrop();
  drawHeader();
  drawMaze();
  drawSidebar();
  if (G.screen === 'title') drawTitle();
  else if (G.screen === 'paused') drawPaused();
  else if (G.screen === 'clear') drawClear(false);
  else if (G.screen === 'win') drawClear(true);
}

// ---------- actions & input ----------
function act(id) {
  if (id.startsWith('diff')) { G.diff = Number(id.slice(4)); beep(740, 0.07, 'triangle', 0.04); return; }
  if (id.startsWith('level')) {
    const i = Number(id.slice(5));
    if (i + 1 <= G.unlocked) { G.score = 0; startLevel(i, false); G.screen = 'title'; beep(660, 0.07, 'triangle', 0.04); }
    return;
  }
  switch (id) {
    case 'start': G.score = 0; startLevel(G.level, G.level > 0); G.screen = 'play'; message(`Depth ${G.level + 1}: ${LEVELS[G.level].name}. Find the Sun Key.`); break;
    case 'next': G.score = 0; startLevel(G.level + 1); G.screen = 'play'; message(`Depth ${G.level + 1}: ${LEVELS[G.level].name}. Find the Sun Key.`); break;
    case 'replay': G.totalScore -= G.score; G.score = 0; startLevel(G.level); G.screen = 'play'; break;
    case 'again': G.level = 0; G.score = 0; G.seed = (Math.random() * 1e9) | 0; startLevel(0, false); G.screen = 'play'; break;
    case 'title': case 'title2': G.screen = 'title'; break;
    case 'pause': if (G.screen === 'play') G.screen = 'paused'; else if (G.screen === 'paused') G.screen = 'play'; break;
    case 'resume': G.screen = 'play'; break;
    case 'restart': case 'restart2': G.score = 0; startLevel(G.level); G.screen = 'play'; message('The depth reshapes itself. Again, lantern-bearer.'); break;
    case 'flare': flare(); break;
    case 'hint': hint(); break;
    case 'up': padStep(DIRS[0]); break;
    case 'right': padStep(DIRS[1]); break;
    case 'down': padStep(DIRS[2]); break;
    case 'left': padStep(DIRS[3]); break;
  }
}
function padStep(dir) {
  if (G.screen !== 'play') return;
  G.autoPath = [];
  tryStep(dir);
}
function toLogical(e) {
  const rect = canvas.getBoundingClientRect();
  const px = (e.clientX - rect.left) * (canvas.width / rect.width);
  const py = (e.clientY - rect.top) * (canvas.height / rect.height);
  return { x: (px - viewOX) / viewScale, y: (py - viewOY) / viewScale };
}
let touchStart = null;
canvas.addEventListener('pointermove', (e) => { mouse.x = toLogical(e).x; mouse.y = toLogical(e).y; });
canvas.addEventListener('pointerdown', (e) => {
  const p = toLogical(e);
  mouse.x = p.x; mouse.y = p.y;
  touchStart = p;
  const btn = [...G.buttons].reverse().find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (btn) { act(btn.id); return; }
  if (G.screen === 'play' && p.x >= PLAY.x && p.x <= PLAY.x + PLAY.w && p.y >= PLAY.y && p.y <= PLAY.y + PLAY.h) {
    const cx = Math.floor((p.x - G.ox) / G.cell), cy = Math.floor((p.y - G.oy) / G.cell);
    if (cx >= 0 && cy >= 0 && cx < G.cols && cy < G.rows) {
      const { prev, dist } = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y);
      if (dist[cy * G.cols + cx] > 0) {
        G.autoPath = pathTo(prev, G.cols, cx, cy).slice(1);
        message(`Walking the ${G.autoPath.length}-step path… (any arrow key takes back control)`, 1.6);
      }
    }
  }
});
canvas.addEventListener('pointerup', (e) => {
  if (!touchStart || G.screen !== 'play') { touchStart = null; return; }
  const p = toLogical(e);
  const dx = p.x - touchStart.x, dy = p.y - touchStart.y;
  if (Math.hypot(dx, dy) > 36) {
    padStep(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? DIRS[1] : DIRS[3]) : (dy > 0 ? DIRS[2] : DIRS[0]));
  }
  touchStart = null;
});

addEventListener('keydown', (e) => {
  const code = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) {
    held.add(code);
    if (G.screen === 'title' && code.startsWith('Arrow')) return;
    return;
  }
  if (e.repeat) return;
  if (code === 'Space' || code === 'Enter') {
    if (G.screen === 'title') act('start');
    else if (G.screen === 'clear') act('next');
    else if (G.screen === 'win') act('again');
    else if (G.screen === 'paused') act('resume');
    else if (code === 'Space') flare();
  }
  else if (code === 'KeyP' || code === 'Escape') act('pause');
  else if (code === 'KeyH') hint();
  else if (code === 'KeyR' && G.screen !== 'title') act('restart');
  else if (code === 'KeyN' && G.screen === 'play') { G.seed = (Math.random() * 1e9) | 0; act('restart'); }
  else if (code === 'KeyM') { G.muted = !G.muted; message(G.muted ? 'Sound off.' : 'Sound on.'); }
  else if (code === 'KeyF') { G.wideLight = !G.wideLight; reveal(G.player.x, G.player.y); message(G.wideLight ? 'Lantern wide open — the whole depth is charted.' : 'Lantern hooded again.'); }
  else if (['Digit1', 'Digit2', 'Digit3'].includes(code) && G.screen === 'title') G.diff = Number(code.slice(-1)) - 1;
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());

// ---------- screenshot staging (?shot=start|play|deep|end&seed=N) ----------
// Each scene plays the real rules forward instantly along BFS routes, so the frame
// is an honest moment of the game and the same seed always gives the same frame.
function walkTo(tx, ty, maxSteps, secondsPerStep = 0.42) {
  const { prev, dist } = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y);
  if (dist[ty * G.cols + tx] < 0) return;
  const path = pathTo(prev, G.cols, tx, ty).slice(1, 1 + maxSteps);
  for (const cell of path) {
    G.player.x = G.player.px = G.player.fx = G.player.tx = cell.x;
    G.player.y = G.player.py = G.player.fy = G.player.ty = cell.y;
    G.player.t = 1; G.moves++; G.time += secondsPerStep;
    onEnterCell(cell.x, cell.y);
    if (G.screen !== 'play' && G.screen !== 'title') break;
  }
}
function nearestShard() {
  const { dist } = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y);
  return G.shards.filter(s => !s.got)
    .sort((a, b) => dist[a.y * G.cols + a.x] - dist[b.y * G.cols + b.x])[0] || null;
}
function stageShot(name) {
  G.diff = 1;
  if (name === 'play') {
    startLevel(1, false);
    G.screen = 'play';
    const shard = nearestShard();
    if (shard) walkTo(shard.x, shard.y, 999);
    walkTo(G.keyCell.x, G.keyCell.y, 12);
    if (G.shade) { // bring the Shade into view, a few corridors away
      const { dist } = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y);
      let best = null, bestScore = 1e9;
      for (let i = 0; i < dist.length; i++) {
        if (dist[i] >= 4 && dist[i] <= 7 && Math.abs(dist[i] - 5) < bestScore) {
          bestScore = Math.abs(dist[i] - 5); best = i;
        }
      }
      if (best !== null) {
        G.shade.x = G.shade.px = G.shade.fx = G.shade.tx = best % G.cols;
        G.shade.y = G.shade.py = G.shade.fy = G.shade.ty = (best / G.cols) | 0;
        reveal(G.shade.x, G.shade.y, 1.6);
      }
    }
    message(G.hasKey ? 'The Sun Key is yours — run for the gate!' : `Ember shard gathered — ${G.shardsGot} of ${G.shards.length}. The key glints ahead…`);
  } else if (name === 'deep') {
    startLevel(5, false);
    G.screen = 'play';
    const shard = nearestShard();
    if (shard) walkTo(shard.x, shard.y, 999);
    walkTo(G.keyCell.x, G.keyCell.y, 999);
    walkTo(G.exit.x, G.exit.y, 13);
    G.flareT = 0.55; G.flareCd = 4;
    reveal(G.player.x, G.player.y, DIFFS[G.diff].light + 2.2);
    if (G.shade) {
      const { dist } = bfs(G.walls, G.cols, G.rows, G.player.x, G.player.y);
      let best = null;
      for (let i = 0; i < dist.length; i++) if (dist[i] === 3) { best = i; break; }
      if (best !== null) {
        G.shade.x = G.shade.px = G.shade.fx = G.shade.tx = best % G.cols;
        G.shade.y = G.shade.py = G.shade.fy = G.shade.ty = (best / G.cols) | 0;
        G.shadeStun = 2.4;
        reveal(G.shade.x, G.shade.y, 1.6);
      }
    }
    message('Lantern flare! The Shade recoils, stunned.');
  } else if (name === 'end') {
    startLevel(2, false);
    G.screen = 'play';
    // two nearest shards on the way to the key, then out: a believable, counted run
    for (let i = 0; i < 2; i++) {
      const shard = nearestShard();
      if (shard) walkTo(shard.x, shard.y, 999);
    }
    walkTo(G.keyCell.x, G.keyCell.y, 999);
    walkTo(G.exit.x, G.exit.y, 999);
  } else {
    startLevel(0, false);
    G.screen = 'play';
    walkTo(G.keyCell.x, G.keyCell.y, 11);
    G.screen = 'title';
  }
  G.now = 2.35; // a fixed, flattering moment for pulses and glows
  G.messageUntil = G.now + 99;
}

const shot = params.get('shot');
if (shot) stageShot(shot);
else { startLevel(0, false); G.screen = 'title'; }

let last = performance.now();
function frame(nowMs) {
  const dt = Math.min(0.05, (nowMs - last) / 1000);
  last = nowMs;
  if (!shot) update(dt);
  else { G.now += dt * 0.25; } // staged scenes breathe gently but stay put
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
