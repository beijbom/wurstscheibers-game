// One recorded game per released rules version. If this fails after a change to
// sim.js, old links would break: see shared/versions.js for what to do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { SIM_VERSION } from '../shared/sim.js';
import { verifyReplay } from '../shared/replay.js';
import { rulesFor } from '../shared/versions.js';

const dir = new URL('./fixtures/', import.meta.url);
const files = (await readdir(dir)).filter((name) => name.endsWith('.json'));

test('the current rules have a recorded game', () => {
  assert.ok(files.includes(`replay-v${SIM_VERSION}.json`), 'run: node scripts/record-fixture.js');
});

for (const file of files) {
  test(`${file} still plays out the same`, async () => {
    const replay = JSON.parse(await readFile(new URL(file, dir), 'utf8'));
    const rules = await rulesFor(replay.simVersion);
    assert.ok(rules, `no rules for version ${replay.simVersion}`);
    verifyReplay(replay, rules); // throws unless it ends exactly as recorded
  });
}
