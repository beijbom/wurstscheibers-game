import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, step, normalizeConfig, UP, RIGHT, DOWN, LEFT, FIRE } from '../shared/sim.js';

/** A small board with both snakes placed by hand. */
function board(a, b, config = {}) {
  const s = createState({ width: 60, height: 40, cooldown: 10, blastRadius: 3, ...config });
  s.grid.fill(0);
  [a, b].forEach((place, i) => {
    Object.assign(s.players[i], place);
    s.grid[place.y * 60 + place.x] = i + 1;
  });
  return s;
}
const run = (s, ticks) => { for (let i = 0; i < ticks && !s.over; i++) step(s); return s; };

test('every edge wraps to the opposite side', () => {
  for (const [from, to] of [
    [{ x: 5, y: 0, dir: UP }, { x: 5, y: 39 }], [{ x: 5, y: 39, dir: DOWN }, { x: 5, y: 0 }],
    [{ x: 0, y: 5, dir: LEFT }, { x: 59, y: 5 }], [{ x: 59, y: 5, dir: RIGHT }, { x: 0, y: 5 }],
  ]) {
    const s = step(board(from, { x: 30, y: 20, dir: RIGHT }));
    assert.deepEqual({ x: s.players[0].x, y: s.players[0].y }, to);
  }
});

test('the tail never disappears', () => {
  const s = run(board({ x: 5, y: 5, dir: RIGHT }, { x: 5, y: 20, dir: RIGHT }), 40);
  assert.equal(s.grid.filter((c) => c === 1).length, 41);
});

test('driving into any tail kills, including your own after a full lap', () => {
  const s = run(board({ x: 5, y: 5, dir: RIGHT }, { x: 55, y: 20, dir: DOWN }), 39);
  assert.equal(s.over, false);
  step(s); // player 1 has circled the 40-tall board
  assert.equal(s.winner, 0);
  assert.equal(s.players[1].cause, 'crash');
});

test('meeting head on is a draw', () => {
  const s = run(board({ x: 10, y: 5, dir: RIGHT }, { x: 14, y: 5, dir: LEFT }), 5);
  assert.equal(s.over, true);
  assert.equal(s.winner, -1);
});

test('U-turns are ignored; two quick turns are both kept', () => {
  const s = board({ x: 10, y: 10, dir: RIGHT }, { x: 40, y: 30, dir: RIGHT });
  step(s, [[0, LEFT]]);
  assert.equal(s.players[0].x, 11);
  step(s, [[0, DOWN], [0, LEFT]]);
  assert.deepEqual([s.players[0].x, s.players[0].y], [11, 11]);
  step(s);
  assert.deepEqual([s.players[0].x, s.players[0].y], [10, 11]);
});

test('a blast near the head kills even when the missile hits a tail', () => {
  const s = board({ x: 5, y: 20, dir: RIGHT }, { x: 25, y: 18, dir: DOWN });
  step(s, [[0, FIRE]]);
  run(s, 6);
  assert.equal(s.winner, 0);
  assert.equal(s.players[1].cause, 'blast');
  assert.equal(s.players[1].killer, 0);
});

test('a blast on a tail far from any head does nothing', () => {
  const s = board({ x: 5, y: 20, dir: RIGHT }, { x: 30, y: 35, dir: RIGHT });
  s.grid[20 * 60 + 30] = 2;
  step(s, [[0, FIRE]]);
  run(s, 8);
  assert.equal(s.missiles.length, 0);
  assert.equal(s.over, false);
  assert.equal(s.grid[20 * 60 + 30], 2);
});

test('blastCarves punches holes in tails', () => {
  const s = board({ x: 5, y: 20, dir: RIGHT }, { x: 30, y: 35, dir: RIGHT }, { blastCarves: true });
  s.grid[20 * 60 + 30] = 2;
  step(s, [[0, FIRE]]);
  run(s, 8);
  assert.equal(s.grid[20 * 60 + 30], 0);
});

test('you can blow yourself up', () => {
  const s = board({ x: 5, y: 20, dir: RIGHT }, { x: 30, y: 35, dir: RIGHT });
  s.grid[20 * 60 + 8] = 2;
  step(s, [[0, FIRE]]);
  assert.equal(s.winner, 1);
  assert.equal(s.players[0].killer, 0);
});

test('firing respects the cooldown', () => {
  const s = board({ x: 5, y: 20, dir: RIGHT }, { x: 30, y: 35, dir: RIGHT });
  for (let i = 0; i < 5; i++) step(s, [[0, FIRE]]);
  assert.equal(s.nextMissileId, 2);
});

test('config values are forced into range', () => {
  const c = normalizeConfig({ width: 1e9, tickRate: 'fast', blastRadius: -4 });
  assert.equal(c.width, 400);
  assert.equal(c.tickRate, 36);
  assert.equal(c.blastRadius, 1);
});
