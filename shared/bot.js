// Computer opponent. It sees only the game state and answers with the same
// actions a human can send. To judge moves it plays the real rules forward,
// so it automatically follows any gameplay change made in sim.js.
import { DX, DY, FIRE, RELEASE, BOX_SIZE, cloneState, step, wrappedDist2 } from './sim.js';

const TAP = [FIRE, RELEASE]; // one shot at a time, even with Rapid Fire

export const BOT_LEVELS = {
  // For experimenting: never shoots, leaves the boxes to you, doesn't cut you off
  harmless: { thinkEvery: 1, aim: 0, dodges: true, noise: 0.5, peaceful: true },
  easy: { thinkEvery: 5, aim: 0.12, dodges: false, noise: 1.5 },
  normal: { thinkEvery: 3, aim: 0.45, dodges: true, noise: 0.5 },
  hard: { thinkEvery: 1, aim: 1, dodges: true, noise: 0.5 },
};

export function createBot(level = 'normal', random = Math.random) {
  const skill = BOT_LEVELS[level] ?? BOT_LEVELS.normal;
  return {
    think(state, me) {
      const p = state.players[me];
      if (!p.alive || state.over) return [];
      const blockedAhead = isBlocked(state, p, p.dir);
      if (!blockedAhead && state.tick % skill.thinkEvery !== 0) return [];

      const canShoot = p.cooldown <= 1 && random() < skill.aim;
      let best = null;
      for (const dir of [p.dir, (p.dir + 1) % 4, (p.dir + 3) % 4]) {
        if (isBlocked(state, p, dir)) continue;
        const actions = dir === p.dir ? [] : [dir];
        const land = territory(state, me, dir);
        let score = (100 * (land.mine - (skill.peaceful ? 0 : land.theirs))) / state.grid.length;
        if (dir === p.dir) score += 0.4;                     // don't twitch
        if (!land.contact) score += 0.3 * land.walls;        // sealed in: pack tightly
        score += random() * skill.noise;
        if (!skill.peaceful && boxDistance(state, p.x + DX[dir], p.y + DY[dir]) < boxDistance(state, p.x, p.y)) score += 0.8;
        if (enemyCanReach(state, me, dir)) score -= 40;      // a head-on is only a draw
        if (skill.dodges && state.missiles.length) {
          if (lookAhead(state, me, actions, 14).meBlasted) score -= 1000;
        }
        if (canShoot && lookAhead(state, me, [...actions, ...TAP], 40).goodShot) {
          score += 20;
          actions.push(...TAP);
        }
        // Boxed in: blast a way out
        else if (canShoot && state.config.blastCarves && land.mine < state.grid.length * 0.06
          && !lookAhead(state, me, [...actions, ...TAP], 40).meBlasted) {
          score += 5;
          actions.push(...TAP);
        }
        if (!best || score > best.score) best = { score, actions };
      }
      return best ? best.actions : [];
    },
  };
}

function isBlocked({ grid, config: { width: w, height: h } }, p, dir) {
  return grid[((p.y + DY[dir] + h) % h) * w + ((p.x + DX[dir] + w) % w)] !== 0;
}

/** Steps to the nearest box, or Infinity. */
function boxDistance({ boxes, config: { width: w, height: h } }, x, y) {
  const gap = (from, start, size) => { // steps to [start, start + BOX_SIZE) on a ring
    const offset = (((from - start) % size) + size) % size;
    return offset < BOX_SIZE ? 0 : Math.min(offset - BOX_SIZE + 1, size - offset);
  };
  return Math.min(...boxes.map((b) => gap(x, b.x, w) + gap(y, b.y, h)));
}

/** Could an enemy head enter the cell I'd move to on this very tick? */
function enemyCanReach({ players, config }, me, dir) {
  const { x, y } = players[me];
  return players.some((q, i) => i !== me && q.alive
    && wrappedDist2(config, x + DX[dir], y + DY[dir], q.x, q.y) === 1);
}

/** Play forward with everybody driving straight after `actions`. */
function lookAhead(state, me, actions, ticks) {
  const s = cloneState(state);
  step(s, actions.map((a) => [me, a]));
  for (let t = 1; t < ticks && !s.over; t++) step(s);
  const mine = s.players[me];
  return {
    meBlasted: !mine.alive && mine.cause === 'blast',
    goodShot: mine.alive && s.players.some((p, i) => i !== me && p.cause === 'blast' && p.killer === me),
  };
}

let owner = new Uint8Array(0), queue = new Int32Array(0);

/** How many cells each side can reach first, if I move one cell in `dir`. */
function territory(state, me, dir) {
  const { grid, players, config: { width: w, height: h } } = state;
  if (owner.length !== grid.length) {
    owner = new Uint8Array(grid.length);
    queue = new Int32Array(grid.length);
  }
  for (let i = 0; i < grid.length; i++) owner[i] = grid[i] ? 255 : 0;
  let head = 0, tail = 0, mine = 0, theirs = 0, contact = false, walls = 0;
  const p = players[me];
  const start = ((p.y + DY[dir] + h) % h) * w + ((p.x + DX[dir] + w) % w);
  const push = (cell, who) => { owner[cell] = who; queue[tail++] = cell; };
  push(start, 1);
  players.forEach((q, i) => { if (i !== me && q.alive) push(q.y * w + q.x, 2); });
  while (head < tail) {
    const cell = queue[head++], who = owner[cell];
    if (who === 1) mine++; else theirs++;
    const x = cell % w, y = (cell - x) / w;
    for (let d = 0; d < 4; d++) {
      const n = ((y + DY[d] + h) % h) * w + ((x + DX[d] + w) % w);
      if (owner[n] === 0) push(n, who);
      else if (owner[n] === 255) { if (cell === start) walls++; }
      else if (owner[n] !== who) contact = true;
    }
  }
  return { mine, theirs, contact, walls };
}
