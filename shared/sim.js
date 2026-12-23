// The rules of Wurstscheibers. Pure, integer-only and deterministic: the same
// config plus the same inputs always gives the same game. Replays rely on
// this, and online play will too. No clocks, no randomness, no DOM.

// Bump whenever a change here would make an old replay play out differently.
export const SIM_VERSION = 2;

export const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3, FIRE = 4;
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
const MAX_QUEUED_TURNS = 3;

export const DEFAULT_CONFIG = Object.freeze({
  width: 224,
  height: 126,
  tickRate: 36,         // ticks per second; a snake moves one cell per tick
  missileSpeed: 4,      // cells per tick
  blastRadius: 7,       // cells
  cooldown: 45,         // ticks between shots
  blastCarves: true,    // explosions remove the tail cells they reach
});

const LIMITS = {
  width: [40, 400], height: [40, 400], tickRate: [5, 120],
  missileSpeed: [2, 12], blastRadius: [1, 30], cooldown: [1, 600],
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

export function createState(rawConfig) {
  const config = normalizeConfig(rawConfig);
  const { width: w, height: h } = config;
  const spawn = (x, y, dir) => ({
    x, y, dir, turns: [], cooldown: 0, alive: true, cause: null, killer: -1,
  });
  const state = {
    config,
    tick: 0,
    grid: new Uint8Array(w * h), // 0 = empty, otherwise player index + 1
    players: [
      spawn(Math.floor(w / 4), Math.floor(h / 3), RIGHT),
      spawn(w - 1 - Math.floor(w / 4), h - 1 - Math.floor(h / 3), LEFT),
    ],
    missiles: [],
    nextMissileId: 1,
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
export function inBlast(config, blast, x, y) {
  return (x - blast.x) ** 2 + (y - blast.y) ** 2 <= config.blastRadius ** 2;
}

function queueTurn(player, dir) {
  const last = player.turns.length ? player.turns[player.turns.length - 1] : player.dir;
  if (player.turns.length >= MAX_QUEUED_TURNS) return;
  if (dir === last || dir === (last + 2) % 4) return; // no-op or U-turn
  player.turns.push(dir);
}

/**
 * Advance one tick, in place. `actions` is a list of [playerIndex, action],
 * where action is UP/RIGHT/DOWN/LEFT or FIRE.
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
    if (action === FIRE) wantsFire[i] = true;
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
    const owner = grid[n.y * w + n.x];
    if (owner) crashes.push([i, 'crash', owner - 1]);
    else if (next.some((o, j) => o && j !== i && o.x === n.x && o.y === n.y)) {
      crashes.push([i, 'headon', -1]);
    }
  });
  for (const crash of crashes) kill(...crash);
  players.forEach((p, i) => {
    if (!p.alive) return;
    p.x = next[i].x; p.y = next[i].y;
    grid[p.y * w + p.x] = i + 1;
  });

  // 3. New missiles
  const explosions = [];
  const explode = (m) => {
    if (m.done) return;
    m.done = true;
    explosions.push({ type: 'explosion', x: m.x, y: m.y, owner: m.owner, id: m.id });
  };
  // Something may have driven into a missile already in flight.
  for (const m of state.missiles) if (grid[m.y * w + m.x]) explode(m);
  players.forEach((p, i) => {
    if (!p.alive || !wantsFire[i] || p.cooldown > 0) return;
    p.cooldown = config.cooldown;
    state.missiles.push({
      id: state.nextMissileId++, owner: i, x: p.x, y: p.y, dir: p.dir, done: false,
    });
    events.push({ type: 'fire', player: i, x: p.x, y: p.y });
  });

  // 4. Missiles advance one cell at a time so they can't skip over anything.
  //    Only snakes wrap around: a missile explodes at the edge.
  for (let s = 0; s < config.missileSpeed; s++) {
    for (const m of state.missiles) {
      if (m.done) continue;
      const x = m.x + DX[m.dir], y = m.y + DY[m.dir];
      if (x < 0 || y < 0 || x >= w || y >= h) { explode(m); continue; }
      m.px = m.x; m.py = m.y;
      m.x = x; m.y = y;
    }
    const flying = state.missiles.filter((m) => !m.done);
    for (let a = 0; a < flying.length; a++) {
      for (let b = a + 1; b < flying.length; b++) {
        const m = flying[a], n = flying[b];
        const met = m.x === n.x && m.y === n.y;
        const swapped = m.x === n.px && m.y === n.py && n.x === m.px && n.y === m.py;
        if (met || swapped) { explode(m); explode(n); }
      }
    }
    for (const m of flying) {
      if (grid[m.y * w + m.x]) explode(m);
    }
  }
  state.missiles = state.missiles.filter((m) => !m.done);

  // 5. Blasts kill heads, then clear tails
  for (const e of explosions) {
    events.push(e);
    players.forEach((p, i) => {
      if (p.alive && inBlast(config, e, p.x, p.y)) kill(i, 'blast', e.owner);
    });
  }
  if (config.blastCarves) {
    for (const e of explosions) {
      const r = config.blastRadius;
      for (let y = Math.max(0, e.y - r); y <= Math.min(h - 1, e.y + r); y++) {
        for (let x = Math.max(0, e.x - r); x <= Math.min(w - 1, e.x + r); x++) {
          if (inBlast(config, e, x, y)) grid[y * w + x] = 0;
        }
      }
    }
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
  for (const p of s.players) [p.x, p.y, p.dir, p.cooldown, p.alive ? 1 : 0].forEach(mix);
  for (const m of s.missiles) [m.x, m.y, m.dir, m.owner].forEach(mix);
  mix(s.tick);
  return hash.toString(16).padStart(8, '0');
}
