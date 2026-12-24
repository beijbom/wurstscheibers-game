// Replays from the game's point of view: safe uploads, checked downloads, and
// the list of everyone's latest games.
import { REPLAY_ID, newReplayId, verifyReplay } from '../shared/replay.js';
import { rulesFor } from '../shared/versions.js';
import * as backend from './backend.js';
import { loadJson, saveJson } from './storage.js';

const OUTBOX = 'wurst.pending.v2'; // [{ id, replay }] not yet known to be saved
const MINE = 'wurst.mine';         // ids of games played in this browser
const LONGEST_LISTED = 40_000;     // ticks; checking a longer one would stall the menu

const uploading = new Map(); // id -> promise
const checked = new Map();   // id -> listing, or null if it shouldn't be listed

/** Put a replay in the outbox, which is emptied whenever the menu opens. */
export function keepReplay(replay) {
  const item = { id: newReplayId(), replay };
  const kept = saveJson(OUTBOX, [...loadJson(OUTBOX, []), item].slice(-50));
  return { ...item, kept };
}

/**
 * Upload a game; resolves to its id. It stays in the outbox until the backend
 * has answered, so closing the page halfway doesn't lose it. If the error says
 * `queued`, it will be tried again later.
 */
export const saveReplay = (replay) => upload(keepReplay(replay));

function upload({ id, replay, kept = true }) {
  if (!uploading.has(id)) {
    uploading.set(id, send(id, replay, kept).finally(() => uploading.delete(id)));
  }
  return uploading.get(id);
}

async function send(id, replay, kept) {
  const forget = () => saveJson(OUTBOX, loadJson(OUTBOX, []).filter((item) => item.id !== id));
  try {
    await backend.save(id, replay);
  } catch (error) {
    if (error.rejected) forget();
    else error.queued = kept;
    throw error;
  }
  forget();
  saveJson(MINE, [id, ...loadJson(MINE, [])].slice(0, 50));
  return id;
}

async function emptyOutbox() {
  await Promise.allSettled(uploading.values());
  for (const item of loadJson(OUTBOX, [])) {
    try {
      await upload(item);
    } catch (error) {
      console.warn(error.message);
      if (!error.rejected) return; // offline: the rest would fail too
    }
  }
}

/**
 * Load a shared replay. Gives { replay, rules, createdAt }, or { problem } if it is
 * 'missing', 'outdated' or 'damaged'. Anyone can upload, so check it here.
 */
export async function loadReplay(id) {
  const raw = REPLAY_ID.test(id) ? await backend.load(id) : null;
  if (!raw) return { problem: 'missing' };
  const rules = await rulesFor(raw.simVersion);
  if (!rules) return { problem: 'outdated' };
  try {
    return { replay: verifyReplay(raw, rules), rules, createdAt: raw.createdAt };
  } catch (error) {
    console.warn(error.message);
    return { problem: 'damaged' };
  }
}

/** Finished games by anyone, newest first. Checked like any other replay. */
export async function recentGames() {
  await emptyOutbox();
  const games = [];
  for (const raw of await backend.recent()) {
    if (!checked.has(raw.id)) {
      checked.set(raw.id, await checkListing(raw));
      await new Promise((next) => setTimeout(next)); // let the menu animation breathe
    }
    const game = checked.get(raw.id);
    if (game) games.push(game);
  }
  const mine = loadJson(MINE, []);
  return games.map((game) => ({ ...game, mine: mine.includes(game.id) }));
}

async function checkListing(raw) {
  const rules = await rulesFor(raw.simVersion);
  if (!rules || !(raw.ticks <= LONGEST_LISTED)) return null;
  try {
    const { players, ticks, config, result } = verifyReplay(raw, rules);
    if (!result.finished || players.every((p) => p.kind === 'bot')) return null;
    return { id: raw.id, createdAt: raw.createdAt, players, ticks, tickRate: config.tickRate, result };
  } catch {
    return null;
  }
}
