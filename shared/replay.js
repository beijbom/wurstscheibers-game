// A replay is the config, random seed and every input, not a video: a few KB per game.
// Rules modules are passed in, so old replays can run on the rules they were
// made with (see versions.js).
import * as current from './sim.js';

const ID_LETTERS = '23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
export const REPLAY_ID = /^[2-9a-zA-Z]{10}$/;

export function newReplayId() {
  let id = '';
  while (id.length < 10) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < ID_LETTERS.length * 4) id += ID_LETTERS[byte % ID_LETTERS.length]; // no bias
  }
  return id;
}

/** Steps through a recorded game; can jump to any tick. */
export class ReplayPlayer {
  constructor(replay, rules = current) {
    this.rules = rules;
    this.replay = replay;
    this.restart();
  }

  restart() {
    this.state = this.rules.createState(this.replay.config, this.replay.seed);
    this.cursor = 0;
  }

  get done() { return this.state.over || this.state.tick >= this.replay.ticks; }

  tick() {
    if (this.done) return this.state;
    const { inputs } = this.replay;
    const actions = [];
    while (this.cursor < inputs.length && inputs[this.cursor][0] === this.state.tick) {
      const [, player, action] = inputs[this.cursor++];
      actions.push([player, action]);
    }
    return this.rules.step(this.state, actions);
  }
}

const MAX_TICKS = 500_000; // hours; blasts clear tails, so games have no natural limit

/** Names are typed by strangers: drop invisible characters, keep them short. */
export const cleanName = (raw) => String(raw ?? '').replace(/\p{C}/gu, '').trim().slice(0, 24).trim();

const isInt = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

/**
 * Check an untrusted replay by playing it. Returns a clean copy with the result
 * worked out from the inputs, so a client can't claim a win it didn't earn.
 */
export function verifyReplay(raw, rules = current) {
  const { SIM_VERSION, RELEASE, hashState, normalizeConfig } = rules;
  const fail = (why) => { throw new Error(`Invalid replay: ${why}`); };
  if (!raw || typeof raw !== 'object') fail('not an object');
  if (raw.simVersion !== SIM_VERSION) fail(`sim version ${raw.simVersion}, expected ${SIM_VERSION}`);
  const config = normalizeConfig(raw.config);
  if (!isInt(raw.seed, 0, 2 ** 32 - 1)) fail('bad seed');
  if (!isInt(raw.ticks, 0, MAX_TICKS)) fail('bad length');
  if (!Array.isArray(raw.players) || raw.players.length !== 2) fail('needs two players');
  const players = raw.players.map((p) => ({
    name: cleanName(p?.name) || 'Player',
    kind: p?.kind === 'bot' ? 'bot' : 'human',
    country: /^[A-Z]{2}$/.test(p?.country) ? p.country : null,
  }));
  if (!Array.isArray(raw.inputs)) fail('no inputs');
  let last = 0;
  const inputs = raw.inputs.map((entry) => {
    if (!Array.isArray(entry)) fail('bad input');
    const [tick, player, action] = entry;
    if (!isInt(tick, last, raw.ticks) || !isInt(player, 0, 1) || !isInt(action, 0, RELEASE)) fail('bad input');
    last = tick;
    return [tick, player, action];
  });

  const replay = { simVersion: SIM_VERSION, config, seed: raw.seed, players, inputs, ticks: raw.ticks };
  const playback = new ReplayPlayer(replay, rules);
  while (!playback.done) playback.tick();
  const end = playback.state;
  if (end.tick !== raw.ticks) fail('game ended before the recording did');
  replay.hash = hashState(end);
  if (raw.hash !== replay.hash) fail('final position does not match');
  replay.result = {
    finished: end.over,
    winner: end.winner,
    deaths: end.players.flatMap((p, i) => (p.alive ? [] : [{ player: i, cause: p.cause, killer: p.killer }])),
  };
  return replay;
}
