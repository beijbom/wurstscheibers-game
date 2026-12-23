// Replays from the game's point of view: uploads with retry, checked downloads,
// and the list of games played in this browser.
import { REPLAY_ID, newReplayId, verifyReplay } from '/shared/replay.js';
import { rulesFor } from '/shared/versions.js';
import * as backend from './backend.js';

const PENDING = 'wurst.pending.v2', RECENT = 'wurst.recent';

const read = (key) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? []; } catch { return []; }
};
const write = (key, list) => {
  try { localStorage.setItem(key, JSON.stringify(list)); return true; } catch { return false; }
};

/** Keep a replay in this browser; it is uploaded the next time the menu opens. */
export const saveForLater = (replay, id = newReplayId()) =>
  write(PENDING, [...read(PENDING), { id, replay }].slice(-50));

/** Upload a finished game. Resolves to its id. */
export async function saveReplay(replay, id = newReplayId()) {
  try {
    await backend.save(id, replay);
  } catch (error) {
    if (!error.rejected) error.queued = saveForLater(replay, id);
    throw error;
  }
  const rules = await rulesFor(replay.simVersion);
  if (rules) {
    const { players, ticks, config, result } = verifyReplay(replay, rules);
    const game = { id, createdAt: new Date().toISOString(), players, result, ticks, tickRate: config.tickRate };
    write(RECENT, [game, ...read(RECENT)].slice(0, 20));
  }
  return id;
}

export async function sendPending() {
  const waiting = read(PENDING);
  if (!waiting.length) return;
  write(PENDING, []);
  for (const { id, replay } of waiting) await saveReplay(replay, id).catch((e) => console.warn(e.message));
}

/**
 * Load a shared replay. Gives { replay, rules }, or { problem } if it is
 * 'missing', 'outdated' or 'damaged'. Anyone can upload, so check it here.
 */
export async function loadReplay(id) {
  const raw = REPLAY_ID.test(id) ? await backend.load(id) : null;
  if (!raw) return { problem: 'missing' };
  const rules = await rulesFor(raw.simVersion);
  if (!rules) return { problem: 'outdated' };
  try {
    return { replay: verifyReplay(raw, rules), rules };
  } catch (error) {
    console.warn(error.message);
    return { problem: 'damaged' };
  }
}

export const recentGames = () => read(RECENT);
