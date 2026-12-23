// Uploads must survive bad connections and closed tabs.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const replay = JSON.parse(await readFile(new URL('./fixtures/replay-v6.json', import.meta.url), 'utf8'));
replay.players = [{ name: 'Ann', kind: 'human' }, { name: 'Computer', kind: 'bot' }];
const OUTBOX = 'wurst.pending.v2';

let stored, server, answer;
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => { stored.set(k, v); } },
});
globalThis.fetch = async (url, { method, body } = {}) => {
  if (method !== 'PUT') return new Response(JSON.stringify([...server.values()].reverse()));
  const status = await answer();
  const id = url.split('/').pop();
  if (status === 201) server.set(id, { ...JSON.parse(body), id });
  return new Response('{}', { status });
};
const { keepReplay, recentGames, saveReplay } = await import('../client/api.js');
const outbox = () => JSON.parse(stored.get(OUTBOX) ?? '[]');

beforeEach(() => { stored = new Map(); server = new Map(); answer = () => 201; });

test('a saved game leaves the outbox and is listed as mine', async () => {
  const id = await saveReplay(replay);
  assert.deepEqual(outbox(), []);
  const [game] = await recentGames();
  assert.equal(game.id, id);
  assert.equal(game.mine, true);
});

test('a game stays in the outbox while its upload is under way', async () => {
  let finish;
  answer = () => new Promise((resolve) => { finish = () => resolve(201); });
  const saving = saveReplay(replay);
  assert.equal(outbox().length, 1); // closing the tab now loses nothing
  finish();
  await saving;
  assert.equal(outbox().length, 0);
});

test('failed uploads are retried, and one failure does not drop the rest', async () => {
  answer = () => 503;
  await assert.rejects(saveReplay(replay), { queued: true });
  keepReplay(replay);
  await recentGames();
  assert.equal(outbox().length, 2);
  answer = () => 201;
  assert.equal((await recentGames()).length, 2);
  assert.equal(outbox().length, 0);
});

test('a refused replay is not kept', async () => {
  answer = () => 422;
  await assert.rejects(saveReplay(replay), { rejected: true });
  assert.deepEqual(outbox(), []);
});
