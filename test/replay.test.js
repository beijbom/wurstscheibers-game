import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GameSession } from '../shared/session.js';
import { verifyReplay } from '../shared/replay.js';
import { createBot } from '../shared/bot.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function botGame(seed, a = 'normal', b = 'normal', config = { width: 80, height: 50 }) {
  const random = seeded(seed);
  const bots = [createBot(a, random), createBot(b, random)];
  const session = new GameSession({
    seed, config, players: [{ name: 'A', kind: 'bot' }, { name: 'B', kind: 'bot' }],
  });
  while (!session.state.over) {
    bots.forEach((bot, i) => bot.think(session.state, i).forEach((action) => session.submit(i, action)));
    session.tick();
  }
  return session;
}

test('recorded games replay to exactly the same ending', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const session = botGame(seed, 'normal', 'hard', { width: 80, height: 50, blastCarves: seed % 2 === 0 });
    const replay = verifyReplay(JSON.parse(JSON.stringify(session.toReplay())));
    assert.equal(replay.result.winner, session.state.winner);
    assert.equal(replay.result.finished, true);
  }
});

test('the harmless computer never shoots', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { inputs } = botGame(seed, 'normal', 'harmless');
    assert.equal(inputs.some(([, player, action]) => player === 1 && action >= 4), false);
  }
});

test('tampered replays are rejected', () => {
  const good = botGame(3).toReplay();
  assert.throws(() => verifyReplay({ ...good, ticks: good.ticks + 1 }));
  assert.throws(() => verifyReplay({ ...good, hash: '00000000' }));
  assert.throws(() => verifyReplay({ ...good, inputs: [[0, 7, 1]] }));
  assert.throws(() => verifyReplay({ ...good, simVersion: 999 }));
  assert.throws(() => verifyReplay(null));
});

test('the server stores, lists and returns replays', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wurst-'));
  const server = createApp(await openStore(dir));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body) => fetch(`${base}/api/replays`, { method: 'POST', body });

  const session = botGame(5);
  const created = await post(JSON.stringify(session.toReplay()));
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const loaded = await (await fetch(`${base}/api/replays/${id}`)).json();
  assert.equal(loaded.result.winner, session.state.winner);
  assert.equal((await (await fetch(`${base}/api/replays`)).json())[0].id, id);
  assert.equal((await openStore(dir)).recent()[0].id, id); // survives a restart

  assert.equal((await post('{nope')).status, 422);
  assert.equal((await post('x'.repeat(1_100_000))).status, 413);
  assert.equal((await fetch(`${base}/api/replays/zzzzzzzzzz`)).status, 404);
  assert.equal((await fetch(`${base}/client/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/r/${id}`)).status, 200);
});
