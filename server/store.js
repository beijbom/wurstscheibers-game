// Replay storage: one JSON file per game. Swap this file for a database later;
// nothing else knows how replays are kept.
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { SIM_VERSION } from '../shared/sim.js';

const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const ID = /^[2-9a-zA-Z]{10}$/;
const newId = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

const summarize = ({ id, simVersion, createdAt, players, result, ticks, config }) =>
  ({ id, simVersion, createdAt, players, result, ticks, tickRate: config.tickRate });

export async function openStore(dir) {
  await mkdir(dir, { recursive: true });
  const index = [];
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      index.push(summarize(JSON.parse(await readFile(path.join(dir, file), 'utf8'))));
    } catch (error) {
      console.warn(`Skipping unreadable replay ${file}: ${error.message}`);
    }
  }
  index.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return {
    async save(replay) {
      const record = { id: newId(), createdAt: new Date().toISOString(), ...replay };
      const file = path.join(dir, `${record.id}.json`);
      await writeFile(`${file}.tmp`, JSON.stringify(record));
      await rename(`${file}.tmp`, file); // never leave a half-written replay
      index.push(summarize(record));
      return record.id;
    },
    async load(id) {
      if (!ID.test(id)) return null;
      try {
        return JSON.parse(await readFile(path.join(dir, `${id}.json`), 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    recent: (limit = 20) => index.filter((g) => g.simVersion === SIM_VERSION).slice(-limit).reverse(),
  };
}
