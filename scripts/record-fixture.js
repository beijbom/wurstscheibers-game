// Records a bot game that uses every box, for test/versions.test.js.
import { writeFile } from 'node:fs/promises';
import { BOX_KINDS, SIM_VERSION } from '../shared/sim.js';
import { GameSession } from '../shared/session.js';
import { createBot } from '../shared/bot.js';

for (let seed = 1; ; seed++) {
  const session = new GameSession({
    config: { boxEvery: 60 }, seed, players: [{ name: 'A', kind: 'bot' }, { name: 'B', kind: 'bot' }],
  });
  const bots = [createBot('hard'), createBot('normal')];
  const opened = new Set();
  while (!session.state.over) {
    bots.forEach((bot, i) => bot.think(session.state, i).forEach((a) => session.submit(i, a)));
    session.tick().events.forEach((e) => { if (e.type === 'pickup') opened.add(e.kind); });
  }
  if (opened.size < BOX_KINDS.length) continue;
  const file = new URL(`../test/fixtures/replay-v${SIM_VERSION}.json`, import.meta.url);
  await writeFile(file, `${JSON.stringify(session.toReplay())}\n`, { flag: 'wx' }); // never replace one
  console.log(`Recorded ${session.state.tick} ticks`);
  break;
}
