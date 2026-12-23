// Replays from the game's point of view: uploads with retry, checked downloads,
// and the list of everyone's latest games.
import { REPLAY_ID, newReplayId, verifyReplay } from '/shared/replay.js';
import { rulesFor } from '/shared/versions.js';
import * as backend from './backend.js';

const PENDING = 'wurst.pending.v2', MINE = 'wurst.mine';
const LONGEST_LISTED = 40_000; // ticks; checking a longer one would stall the menu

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
  write(MINE, [id, ...read(MINE)].slice(0, 50)); // ids of games played in this browser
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

/** Finished games by anyone, newest first. Checked like any other replay. */
export async function recentGames() {
  const games = [], mine = read(MINE);
  for (const raw of await backend.recent()) {
    const rules = await rulesFor(raw.simVersion);
    if (!rules || !(raw.ticks <= LONGEST_LISTED)) continue;
    try {
      const { players, ticks, config, result } = verifyReplay(raw, rules);
      if (!result.finished || players.every((p) => p.kind === 'bot')) continue;
      games.push({ id: raw.id, mine: mine.includes(raw.id), players, ticks, tickRate: config.tickRate, result });
    } catch { /* skip damaged ones */ }
    await new Promise((next) => setTimeout(next)); // let the menu animation breathe
  }
  return games;
}
