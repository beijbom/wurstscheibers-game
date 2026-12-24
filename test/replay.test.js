import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GameSession } from '../shared/session.js';
import { newReplayId, verifyReplay } from '../shared/replay.js';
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

test('names are cleaned up', () => {
  const replay = botGame(2).toReplay();
  const named = (name) => verifyReplay({ ...replay, players: [{ name }, {}] }).players[0].name;
  assert.equal(named('  Oscar\u202e\n '), 'Oscar');
  assert.equal(named('x'.repeat(99)).length, 24);
  assert.equal(named(' '), 'Player');
  const from = (country) => verifyReplay({ ...replay, players: [{ country }, {}] }).players[0].country;
  assert.equal(from('SE'), 'SE');
  assert.equal(from('<b>'), null);
});

test('tampered replays are rejected', () => {
  const good = botGame(3).toReplay();
  assert.throws(() => verifyReplay({ ...good, ticks: good.ticks + 1 }));
  assert.throws(() => verifyReplay({ ...good, hash: '00000000' }));
  assert.throws(() => verifyReplay({ ...good, inputs: [[0, 7, 1]] }));
  assert.throws(() => verifyReplay({ ...good, simVersion: 999 }));
  assert.throws(() => verifyReplay(null));
});

test('the server stores and returns replays', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wurst-'));
  const server = createApp(await openStore(dir));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const put = (id, body) => fetch(`${base}/api/replays/${id}`, { method: 'PUT', body });

  const session = botGame(5), id = newReplayId();
  assert.equal((await put(id, JSON.stringify(session.toReplay()))).status, 201);
  assert.equal((await put(id, JSON.stringify(botGame(6).toReplay()))).status, 409); // never overwritten
  const loaded = await (await fetch(`${base}/api/replays/${id}`)).json();
  assert.equal(loaded.result.winner, session.state.winner);
  assert.equal(loaded.seed, 5);

  assert.equal((await put(newReplayId(), '{nope')).status, 422);
  assert.equal((await put(newReplayId(), 'x'.repeat(1_100_000))).status, 413);
  assert.equal((await put('bad..id', '{}')).status, 400);
  assert.equal((await fetch(`${base}/api/replays/zzzzzzzzzz`)).status, 404);
  const recent = await (await fetch(`${base}/api/replays`)).json();
  assert.deepEqual(recent.map((r) => r.id), [id]);
  assert.equal((await fetch(`${base}/client/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/r/${id}`)).status, 200);
});
