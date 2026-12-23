import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, step, hashState, BOX_SIZE, RIGHT, FIRE, RELEASE } from '../shared/sim.js';

/** A 224×126 arena, default weapons, player 0 facing a wall 94 cells ahead. */
function arena(config = {}) {
  const s = createState({ width: 224, height: 126, boxEvery: 0, ...config });
  s.grid.fill(0);
  Object.assign(s.players[0], { x: 5, y: 60, dir: RIGHT });
  Object.assign(s.players[1], { x: 5, y: 110, dir: RIGHT });
  for (let y = 40; y < 80; y++) s.grid[y * 224 + 99] = 2;
  return s;
}
const pickUp = (s, player, kind) => {
  const p = s.players[player];
  s.boxes.push({ id: 99, kind, x: p.x + 1, y: p.y });
  step(s);
};

test('driving into a box opens it once', () => {
  const s = arena();
  pickUp(s, 0, 'rapid');
  assert.equal(s.boxes.length, 0);
  assert.equal(s.players[0].rapid, true);
  assert.equal(s.players[1].rapid, false);
});

test('Mega and Pixie Blaster change the blast only for whoever takes them', () => {
  const s = arena();
  pickUp(s, 0, 'mega');
  assert.deepEqual(s.players.map((p) => p.blastRadius), [14, 7]);
  pickUp(s, 1, 'pixie');
  assert.deepEqual(s.players.map((p) => p.blastRadius), [14, 3]);
  step(s, [[0, FIRE], [1, FIRE]]);
  const radius = {};
  for (let i = 0; i < 60 && Object.keys(radius).length < 2; i++) {
    for (const e of s.events) if (e.type === 'explosion') radius[e.owner] = e.radius;
    step(s);
  }
  assert.deepEqual(radius, { 0: 14, 1: 3 });
});

test('Wurst Schieber fires five shots side by side', () => {
  const s = arena();
  pickUp(s, 0, 'schieber');
  step(s, [[0, FIRE]]);
  assert.deepEqual(s.missiles.map((m) => m.y).sort(), [44, 52, 60, 68, 76]);
  assert.equal(new Set(s.missiles.map((m) => m.x)).size, 1);
});

test('Rapid Fire shoots while held and stops on release', () => {
  const s = arena();
  pickUp(s, 0, 'rapid');
  step(s, [[0, FIRE]]);
  for (let i = 0; i < 9; i++) step(s);
  assert.equal(s.missiles.length, 4);
  const xs = s.missiles.map((m) => m.x);
  assert.deepEqual(xs.slice(1).map((x, i) => xs[i] - x), [9, 9, 9]);
  step(s, [[0, RELEASE]]);
  const fired = s.nextMissileId;
  for (let i = 0; i < 6; i++) step(s);
  assert.equal(s.nextMissileId, fired);
});

test('holding the key shoots at the normal reload pace, until released', () => {
  const s = arena({ cooldown: 5 });
  step(s, [[0, FIRE]]);
  for (let i = 0; i < 10; i++) step(s);
  assert.equal(s.nextMissileId, 4); // ticks 0, 5 and 10
  step(s, [[0, RELEASE]]);
  for (let i = 0; i < 8; i++) step(s);
  assert.equal(s.nextMissileId, 4);
});

const holdFire = (...kinds) => {
  const s = arena();
  for (const kind of kinds) pickUp(s, 0, kind);
  step(s, [[0, FIRE]]);
  for (let i = 0; i < 26 && !s.over; i++) step(s);
  return s;
};
test('Rapid Fire alone is safe; with Mega Blaster it chains back to your head', () => {
  assert.equal(holdFire('rapid').over, false);
  const s = holdFire('rapid', 'mega');
  assert.equal(s.winner, 1);
  assert.equal(s.players[0].cause, 'blast');
  assert.equal(s.players[0].killer, 0);
  assert.ok(s.events.filter((e) => e.type === 'explosion').length > 4);
});

test('boxes appear on free ground, and the seed decides them', () => {
  const play = (seed) => {
    const s = createState({ width: 224, height: 126, boxEvery: 20 }, seed);
    for (let i = 0; i < 60; i++) step(s);
    return s;
  };
  for (let seed = 0; seed < 50; seed++) {
    for (const b of play(seed).boxes) {
      assert.ok(b.x >= 1 && b.y >= 1 && b.x + BOX_SIZE < 224 && b.y + BOX_SIZE < 126);
    }
  }
  assert.equal(hashState(play(7)), hashState(play(7)));
  assert.notDeepEqual(play(7).boxes, play(8).boxes);
});
