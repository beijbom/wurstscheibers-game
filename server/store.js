// Replay storage for the Node server: one JSON file per game.
import { link, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { REPLAY_ID } from '../shared/replay.js';

export async function openStore(dir) {
  await mkdir(dir, { recursive: true });
  const fileFor = (id) => path.join(dir, `${id}.json`);
  return {
    /** False if that id is taken: a saved replay is never overwritten. */
    async save(id, replay) {
      const record = { id, createdAt: new Date().toISOString(), ...replay };
      const draft = `${fileFor(id)}.${randomUUID()}.tmp`;
      try {
        await writeFile(draft, JSON.stringify(record));
        await link(draft, fileFor(id)); // all or nothing, and fails if taken
        return true;
      } catch (error) {
        if (error.code === 'EEXIST') return false;
        throw error;
      } finally {
        await rm(draft, { force: true });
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
      const ids = (await readdir(dir)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
      const dated = await Promise.all(ids.map(async (id) => ({ id, saved: (await stat(fileFor(id))).mtimeMs })));
      dated.sort((a, b) => b.saved - a.saved);
      return Promise.all(dated.slice(0, limit).map(({ id }) => this.load(id)));
    },
  };
}
