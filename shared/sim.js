// The rules of Wurstscheibers. Pure, integer-only and deterministic: the same
// config, seed and inputs always give the same game. Replays rely on this, and
// online play will too. No clocks, no Math.random, no DOM.

// Bump whenever a change here would make an old replay play out differently.
export const SIM_VERSION = 7;

export const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3, FIRE = 4, RELEASE = 5;
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
const MAX_QUEUED_TURNS = 3;

// Boxes. Driving into one changes that player's weapons for the rest of the round.
export const MEGA = 'mega', PIXIE = 'pixie', SCHIEBER = 'schieber', RAPID = 'rapid';
export const BOX_KINDS = [MEGA, PIXIE, SCHIEBER, RAPID];
export const BOX_SIZE = 5;     // cells per side
const MAX_BOXES = 4;           // waiting on the board at once
const BOX_HEAD_DISTANCE = 15;  // never appear closer to a head than this
const MEGA_FACTOR = 2, PIXIE_FACTOR = 0.4;
// Wurst Schieber: sideways offset of each shot. Also just beyond the standard
// blast radius, so each shot does its own damage.
const VOLLEY = [0, -8, 8, -16, 16];
// Rapid Fire: cells from one shot to the next, leaving a gap of five missile
// widths. Within the standard blast radius, so the shots set each other off.
const RAPID_SPACING = 6;
const FUSE = 2; // ticks for a blast to set off the next missile, so a chain can be seen

export const DEFAULT_CONFIG = Object.freeze({
  width: 256,
  height: 144,
  tickRate: 36,         // ticks per second; a snake moves one cell per tick
  missileSpeed: 4,      // cells per tick
  blastRadius: 7,       // cells
  cooldown: 22,         // ticks between shots
  boxEvery: 180,        // ticks between new boxes; 0 = no boxes
  blastCarves: true,    // explosions remove the tail cells they reach
});

const LIMITS = {
  width: [40, 400], height: [40, 400], tickRate: [5, 120],
  missileSpeed: [2, 12], blastRadius: [1, 30], cooldown: [1, 600],
  boxEvery: [0, 3600],
};

/** Fill in defaults and force every value into a safe range. */
export function normalizeConfig(raw = {}) {
  const config = { ...DEFAULT_CONFIG };
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const value = Number(raw?.[key]);
    if (raw?.[key] != null && Number.isFinite(value)) {
      config[key] = Math.min(max, Math.max(min, Math.round(value)));
    }
  }
  if (typeof raw?.blastCarves === 'boolean') config.blastCarves = raw.blastCarves;
  return config;
}

export function createState(rawConfig, seed = 0) {
  const config = normalizeConfig(rawConfig);
  const { width: w, height: h } = config;
  const spawn = (x, y, dir) => ({
    x, y, dir, turns: [], blastRadius: config.blastRadius, cooldown: 0, firing: false, schieber: false, rapid: false, alive: true, cause: null, killer: -1,
  });
  const state = {
    config,
    tick: 0,
    grid: new Uint8Array(w * h), // 0 = empty, otherwise player index + 1
    players: [ // face to face
      spawn(Math.floor(w / 4), Math.floor(h / 2), RIGHT),
      spawn(w - Math.floor(w / 4), Math.floor(h / 2), LEFT),
    ],
    missiles: [],
    nextMissileId: 1,
    boxes: [],       // [{ id, kind, x, y }], x/y = top left cell
    nextBoxId: 1,
    boxTimer: Math.ceil(config.boxEvery / 2),
    rng: seed >>> 0,
    over: false,
    winner: -1,  // player index, or -1 for a draw / unfinished game
    events: [],  // what happened during the latest tick, for graphics and sound
  };
  state.players.forEach((p, i) => { state.grid[p.y * w + p.x] = i + 1; });
  return state;
}

export function cloneState(s) {
  return {
    ...s,
    grid: s.grid.slice(),
    players: s.players.map((p) => ({ ...p, turns: p.turns.slice() })),
    missiles: s.missiles.map((m) => ({ ...m })),
    boxes: s.boxes.slice(),
    events: [],
  };
}

/** Squared distance on a board whose edges wrap around. */
export function wrappedDist2(config, ax, ay, bx, by) {
  let dx = Math.abs(ax - bx), dy = Math.abs(ay - by);
  dx = Math.min(dx, config.width - dx);
  dy = Math.min(dy, config.height - dy);
  return dx * dx + dy * dy;
}

/** Is this cell inside the blast? Like missiles, blasts stop at the edges. */
export function inBlast(blast, x, y) {
  return (x - blast.x) ** 2 + (y - blast.y) ** 2 <= blast.radius ** 2;
}

/** Ticks between shots with Rapid Fire; never slower than normal. */
export function rapidInterval(config) {
  const interval = Math.ceil(RAPID_SPACING / (config.missileSpeed - 1)); // the shooter moves too
  return Math.min(interval, config.cooldown);
}

/** Seeded random integer in [0, n). */
function roll(state, n) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state.rng ^ (state.rng >>> 15), 1 | state.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
}

function spawnBox(state) {
  const { config, grid, players, boxes } = state;
  if (boxes.length >= MAX_BOXES) return;
  const kind = BOX_KINDS[roll(state, BOX_KINDS.length)];
  const half = (BOX_SIZE - 1) / 2;
  search: for (let attempt = 0; attempt < 20; attempt++) {
    const x = 1 + roll(state, config.width - BOX_SIZE - 1);
    const y = 1 + roll(state, config.height - BOX_SIZE - 1);
    if (players.some((p) => wrappedDist2(config, x + half, y + half, p.x, p.y) < BOX_HEAD_DISTANCE ** 2)) continue;
    if (boxes.some((b) => Math.abs(b.x - x) <= BOX_SIZE && Math.abs(b.y - y) <= BOX_SIZE)) continue;
    for (let cy = y - 1; cy <= y + BOX_SIZE; cy++) {
      for (let cx = x - 1; cx <= x + BOX_SIZE; cx++) if (grid[cy * config.width + cx]) continue search;
    }
    const box = { id: state.nextBoxId++, kind, x, y };
    boxes.push(box);
    state.events.push({ type: 'box', ...box });
    return;
  }
}

function openBox(state, i, box) {
  const { config } = state, p = state.players[i];
  if (box.kind === MEGA) p.blastRadius = Math.round(config.blastRadius * MEGA_FACTOR);
  if (box.kind === PIXIE) p.blastRadius = Math.max(1, Math.round(config.blastRadius * PIXIE_FACTOR));
  if (box.kind === SCHIEBER) p.schieber = true;
  if (box.kind === RAPID) { p.rapid = true; p.cooldown = Math.min(p.cooldown, rapidInterval(config)); }
  state.events.push({ type: 'pickup', player: i, kind: box.kind, x: box.x, y: box.y });
}

function queueTurn(player, dir) {
  const last = player.turns.length ? player.turns[player.turns.length - 1] : player.dir;
  if (player.turns.length >= MAX_QUEUED_TURNS) return;
  if (dir === last || dir === (last + 2) % 4) return; // no-op or U-turn
  player.turns.push(dir);
}

/**
 * Advance one tick, in place. `actions` is a list of [playerIndex, action],
 * where action is UP/RIGHT/DOWN/LEFT, FIRE (key down) or RELEASE (key up).
 */
export function step(state, actions = []) {
  if (state.over) return state;
  const { config, grid, players } = state;
  const { width: w, height: h } = config;
  const events = (state.events = []);
  const kill = (i, cause, killer) => {
    const p = players[i];
    if (!p.alive) return;
    p.alive = false; p.cause = cause; p.killer = killer;
    events.push({ type: 'death', player: i, x: p.x, y: p.y, cause, killer });
  };

  // 1. Inputs
  const wantsFire = players.map(() => false);
  for (const [i, action] of actions) {
    if (!players[i]?.alive) continue;
    if (action === FIRE) wantsFire[i] = players[i].firing = true;
    else if (action === RELEASE) players[i].firing = false;
    else queueTurn(players[i], action);
  }

  // 2. Heads move simultaneously
  const next = players.map((p) => {
    if (!p.alive) return null;
    if (p.turns.length) p.dir = p.turns.shift();
    if (p.cooldown > 0) p.cooldown--;
    return { x: (p.x + DX[p.dir] + w) % w, y: (p.y + DY[p.dir] + h) % h };
  });
  const crashes = [];
  next.forEach((n, i) => {
    if (!n) return;
    const p = players[i], owner = grid[n.y * w + n.x];
    const headOn = next.some((o, j) => o && j !== i && (
      (o.x === n.x && o.y === n.y) // into the same cell, or into each other's
      || (o.x === p.x && o.y === p.y && n.x === players[j].x && n.y === players[j].y)));
    if (headOn) crashes.push([i, 'headon', -1]);
    else if (owner) crashes.push([i, 'crash', owner - 1]);
  });
  for (const crash of crashes) kill(...crash);
  players.forEach((p, i) => {
    if (!p.alive) return;
    p.x = next[i].x; p.y = next[i].y;
    grid[p.y * w + p.x] = i + 1;
  });

  // 3. Boxes. If both heads arrive on the same tick, both get it.
  state.boxes = state.boxes.filter((box) => {
    let taken = false;
    players.forEach((p, i) => {
      if (!p.alive || p.x < box.x || p.y < box.y || p.x >= box.x + BOX_SIZE || p.y >= box.y + BOX_SIZE) return;
      openBox(state, i, box);
      taken = true;
    });
    return !taken;
  });

  // Explosions are resolved the moment they happen. A blast sets off every
  // missile it reaches, whose blasts can reach further, possibly right back to
  // the shooter. The whole chain stops dead at once, then goes off link by link.
  // Blasts kill heads and clear tails.
  const exploding = [];
  const explode = (m) => {
    if (m.done) return;
    m.done = true;
    exploding.push({ type: 'explosion', x: m.x, y: m.y, radius: players[m.owner].blastRadius, owner: m.owner, id: m.id });
  };
  const lightFuses = (blast) => {
    const links = [{ x: blast.x, y: blast.y, radius: blast.radius, at: 0 }];
    for (const link of links) { // grows while we loop
      for (const m of state.missiles) {
        const at = link.at + FUSE;
        if (m.done || (m.fuse && m.fuse <= at) || !inBlast(link, m.x, m.y)) continue;
        m.fuse = at;
        links.push({ x: m.x, y: m.y, radius: players[m.owner].blastRadius, at });
      }
    }
  };
  const resolveBlasts = () => {
    for (const e of exploding) {
      events.push(e);
      lightFuses(e);
      players.forEach((p, i) => { if (p.alive && inBlast(e, p.x, p.y)) kill(i, 'blast', e.owner); });
      if (!config.blastCarves) continue;
      for (let y = Math.max(0, e.y - e.radius); y <= Math.min(h - 1, e.y + e.radius); y++) {
        for (let x = Math.max(0, e.x - e.radius); x <= Math.min(w - 1, e.x + e.radius); x++) {
          if (inBlast(e, x, y)) grid[y * w + x] = 0;
        }
      }
    }
    exploding.length = 0;
  };

  // 4. New missiles, once anything driven into a missile in flight has blown up
  for (const m of state.missiles) {
    // One waiting to go off is harmless until its turn
    if (m.fuse ? --m.fuse === 0 : grid[m.y * w + m.x]) explode(m);
  }
  resolveBlasts();
  players.forEach((p, i) => {
    if (!p.alive || p.cooldown > 0 || !(wantsFire[i] || p.firing)) return;
    p.cooldown = p.rapid ? rapidInterval(config) : config.cooldown;
    for (const side of p.schieber ? VOLLEY : [0]) {
      const x = p.x + DY[p.dir] * side, y = p.y + DX[p.dir] * side;
      // Outer shots need a free cell to start from
      if (side && (x < 0 || y < 0 || x >= w || y >= h || grid[y * w + x])) continue;
      state.missiles.push({ id: state.nextMissileId++, owner: i, x, y, dir: p.dir, fuse: 0, done: false });
    }
    events.push({ type: 'fire', player: i, x: p.x, y: p.y });
  });

  // 5. Missiles advance one cell at a time so they can't skip over anything.
  //    Only snakes wrap around: a missile explodes at the edge.
  for (let s = 0; s < config.missileSpeed; s++) {
    for (const m of state.missiles) {
      if (m.done || m.fuse) continue;
      const x = m.x + DX[m.dir], y = m.y + DY[m.dir];
      if (x < 0 || y < 0 || x >= w || y >= h) { explode(m); continue; }
      m.px = m.x; m.py = m.y;
      m.x = x; m.y = y;
    }
    const flying = state.missiles.filter((m) => !m.done && !m.fuse);
    for (let a = 0; a < flying.length; a++) {
      for (let b = a + 1; b < flying.length; b++) {
        const m = flying[a], n = flying[b];
        const met = m.x === n.x && m.y === n.y;
        const swapped = m.x === n.px && m.y === n.py && n.x === m.px && n.y === m.py;
        if (met || swapped) { explode(m); explode(n); }
      }
    }
    for (const m of flying) if (grid[m.y * w + m.x]) explode(m);
    resolveBlasts();
  }
  state.missiles = state.missiles.filter((m) => !m.done);

  if (config.boxEvery && --state.boxTimer <= 0) {
    state.boxTimer = config.boxEvery;
    spawnBox(state);
  }

  // 6. Last one standing
  state.tick++;
  const alive = players.flatMap((p, i) => (p.alive ? [i] : []));
  if (alive.length <= 1) {
    state.over = true;
    state.winner = alive.length ? alive[0] : -1;
  }
  return state;
}

/** Fingerprint of a position; equal hashes mean two machines agree. */
export function hashState(s) {
  let hash = 0x811c9dc5;
  const mix = (n) => { hash = Math.imul(hash ^ (n & 0xffff), 0x01000193) >>> 0; };
  for (const cell of s.grid) mix(cell);
  for (const p of s.players) [p.x, p.y, p.dir, p.blastRadius, p.cooldown, +p.alive, +p.firing, +p.schieber, +p.rapid].forEach(mix);
  for (const m of s.missiles) [m.x, m.y, m.dir, m.owner, m.fuse].forEach(mix);
  for (const b of s.boxes) [b.x, b.y, BOX_KINDS.indexOf(b.kind)].forEach(mix);
  [s.rng, s.rng >>> 16, s.tick].forEach(mix);
  return hash.toString(16).padStart(8, '0');
}
