// The Firebase build's storage code, against a stand-in for Firestore's HTTP API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

test('replays round-trip through Firestore', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wurst-'));
  const realFetch = globalThis.fetch;
  t.after(async () => { globalThis.fetch = realFetch; await rm(dir, { recursive: true }); });
  await cp(fileURLToPath(new URL('../client/backend.js', import.meta.url)), path.join(dir, 'backend.js'));
  await writeFile(path.join(dir, 'env.js'), "export const BACKEND = 'firebase';");
  await writeFile(path.join(dir, 'package.json'), '{"type":"module"}');

  const root = 'projects/demo/databases/(default)/documents';
  const documents = new Map();
  let refuse = 0;
  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    const reply = (status, data) => new Response(JSON.stringify(data), { status });
    if (url === '/__/firebase/init.json') return reply(200, { projectId: 'demo', apiKey: 'k' });
    if (refuse) return reply(refuse, { error: { message: 'refused' } });
    if (url.includes(':runQuery')) {
      assert.equal(JSON.parse(body).structuredQuery.limit, 12);
      return reply(200, [...documents].map(([name, fields]) => ({ document: { name, fields } })));
    }
    if (method === 'POST') {
      assert.equal(url, `https://firestore.googleapis.com/v1/${root}:commit?key=k`);
      const [write] = JSON.parse(body).writes;
      assert.deepEqual(write.currentDocument, { exists: false });
      if (documents.has(write.update.name)) return reply(409, { error: { message: 'exists' } });
      documents.set(write.update.name, { ...write.update.fields, createdAt: { timestampValue: '2026-12-23T10:00:00Z' } });
      return reply(200, {});
    }
    const name = url.slice('https://firestore.googleapis.com/v1/'.length).split('?')[0];
    return documents.has(name) ? reply(200, { name, fields: documents.get(name) }) : reply(404, {});
  };

  const { save, load, recent } = await import(pathToFileURL(path.join(dir, 'backend.js')));
  assert.equal(await load('abcdefghjk'), null);
  await save('abcdefghjk', { simVersion: 5, seed: 1 });
  await save('abcdefghjk', { simVersion: 5, seed: 2 }); // a retry: no error, no overwrite
  const saved = { simVersion: 5, seed: 1, id: 'abcdefghjk', createdAt: '2026-12-23T10:00:00Z' };
  assert.deepEqual(await load('abcdefghjk'), saved);
  assert.deepEqual(await recent(), [saved]);
  refuse = 403;
  await assert.rejects(save('bbbbbbbbbb', { simVersion: 5 }), { rejected: true });
  refuse = 429;
  await assert.rejects(save('bbbbbbbbbb', { simVersion: 5 }), { rejected: false });
});
