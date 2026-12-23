// Replay storage for the Node server: one JSON file per game.
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { REPLAY_ID } from '../shared/replay.js';

export async function openStore(dir) {
  await mkdir(dir, { recursive: true });
  const fileFor = (id) => path.join(dir, `${id}.json`);
  return {
    /** False if that id is taken: a saved replay is never overwritten. */
    async save(id, replay) {
      const record = { id, createdAt: new Date().toISOString(), ...replay };
      try {
        await writeFile(fileFor(id), JSON.stringify(record), { flag: 'wx' });
        return true;
      } catch (error) {
        if (error.code === 'EEXIST') return false;
        throw error;
      }
    },
    async load(id) {
      if (!REPLAY_ID.test(id)) return null;
      try {
        return JSON.parse(await readFile(fileFor(id), 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    /** The latest replays, newest first. */
    async recent(limit = 12) {
      const files = (await readdir(dir)).filter((name) => REPLAY_ID.test(name.replace(/\.json$/, '')));
      const dated = await Promise.all(files.map(async (name) => [(await stat(path.join(dir, name))).mtimeMs, name]));
      dated.sort((a, b) => b[0] - a[0]);
      return Promise.all(dated.slice(0, limit).map(([, name]) => this.load(name.slice(0, -5))));
    },
  };
}
