// Playing a round: countdown, keys, pause, result. Every round is recorded.
import { FIRE, RELEASE } from '../shared/sim.js';
import { GameSession } from '../shared/session.js';
import { createBot } from '../shared/bot.js';
import { $, copyLink, isCurrent, renderer, replayUrl, setView, showPanel, ticker, updateHud } from './screen.js';
import { botLevel, isTwoPlayers, playerName, rules } from './settings.js';
import { myCountry } from './country.js';
import { readKey } from './input.js';
import { beep, playEvents } from './sound.js';
import { keepReplay, saveReplay } from './api.js';

const COUNTDOWN_STEP = 500; // ms
const RESULT_DELAY = 900;   // ms, to watch the ending

let wins = [0, 0];

/** Start a first round, or a rematch that keeps the score. */
export function startGame(openReplay, { rematch = false } = {}) {
  if (!rematch) wins = [0, 0];
  const twoPlayers = isTwoPlayers(), level = botLevel();
  const you = twoPlayers ? -1 : 0; // the only human, if there is just one
  const human = (i) => ({ name: playerName(i), kind: 'human', country: myCountry() });
  const players = twoPlayers ? [human(0), human(1)] : [human(0), { name: `Computer (${level})`, kind: 'bot' }];
  const bot = twoPlayers ? null : createBot(level);
  const session = new GameSession({ config: rules(), players });
  const { state } = session;
  let countdown = 3 * COUNTDOWN_STEP, shown = 4, progress = 1, paused = false;
  const holdingFire = new Set(); // players with their fire key down
  const releaseFire = (player) => {
    if (holdingFire.delete(player)) session.submit(player, RELEASE);
  };

  const run = ticker(state.config.tickRate, () => {
    if (state.over) return;
    bot?.think(state, 1).forEach((a) => session.submit(1, a));
    session.tick();
    renderer.observe(state);
    playEvents(state.events);
    if (state.over) finish();
  });

  function finish() {
    if (state.winner >= 0) wins[state.winner]++;
    const saving = saveReplay(session.toReplay());
    saving.catch(() => {}); // showResult reports it
    setTimeout(() => {
      if (isCurrent(view)) showResult({ state, players, you, saving, view, openReplay });
    }, RESULT_DELAY);
  }

  function countDown(ms) {
    countdown -= ms;
    const n = Math.ceil(countdown / COUNTDOWN_STEP);
    if (n === shown) return;
    shown = n;
    beep(n <= 0);
    $('banner').textContent = n > 0 ? n : '';
  }

  const view = {
    frame(ms) {
      if (!paused) {
        if (countdown > 0) countDown(ms);
        else progress = run(ms);
      }
      renderer.draw(progress);
      updateHud(state, players, wins);
    },
    key(event) {
      if (state.over) {
        // A fire key still held or mashed must not press "Play again"
        if (event.repeat || $('result').hidden) event.preventDefault();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return; // browser shortcut
      if (event.code === 'Escape') {
        event.preventDefault();
        if (paused) view.resume(); else view.pause();
        return;
      }
      const input = paused ? null : readKey(event, twoPlayers);
      if (!input) return;
      event.preventDefault();
      if (event.repeat || countdown > 0) return;
      const [player, action] = input;
      if (action === FIRE) holdingFire.add(player);
      session.submit(player, action);
    },
    keyup(event) {
      const [player, action] = readKey(event, twoPlayers) ?? [];
      if (action === FIRE) releaseFire(player);
    },
    pause() {
      if (state.over || paused) return;
      paused = true;
      // Key-ups can get lost while the window is in the background
      players.forEach((_, i) => releaseFire(i));
      showPanel('paused');
    },
    resume() { paused = false; showPanel(null); },
    // Quit rounds are recorded too, as unfinished
    leave(closing) {
      if (state.over || state.tick === 0) return;
      if (closing) keepReplay(session.toReplay());
      else saveReplay(session.toReplay()).catch((e) => console.warn(e.message));
    },
  };
  $('resume').onclick = view.resume;
  setView(view);
  showPanel(null);
  document.activeElement?.blur();
  renderer.reset(state);
}

function showResult({ state, players, you, saving, view, openReplay }) {
  const w = state.winner;
  $('result-title').textContent = w < 0 ? 'Draw' : you < 0 ? `${players[w].name} wins` : w === you ? 'You won' : 'You lost';
  $('result-title').className = w < 0 ? '' : `c${w}`;
  $('result-why').textContent = explain(state, players, you);
  $('watch').disabled = $('share').disabled = true;
  $('save-status').textContent = 'Saving replay…';
  showPanel('result');
  saving.then((id) => {
    if (!isCurrent(view)) return;
    $('watch').disabled = $('share').disabled = false;
    $('watch').onclick = () => openReplay(id);
    $('share').onclick = () => copyLink(replayUrl(id), $('share'));
    $('save-status').textContent = 'Replay saved.';
  }, (error) => {
    if (!isCurrent(view)) return;
    $('save-status').textContent = error.queued
      ? "Couldn't reach the server. The replay is kept in this browser and will upload later."
      : `Replay not saved: ${error.message}`;
  });
}

function explain(state, players, you) {
  const dead = state.players.flatMap((p, i) => (p.alive ? [] : [{ ...p, i }]));
  if (dead.length > 1) return dead.every((d) => d.cause === 'headon') ? 'Head-on collision.' : 'You both went at once.';
  const [d] = dead, own = d.killer === d.i;
  const [name, was, their] = d.i === you ? ['You', 'were', 'your'] : [players[d.i].name, 'was', 'their'];
  if (d.cause === 'blast') return own ? `${name} got caught in ${their} own blast.` : `${name} ${was} blown up.`;
  if (own) return `${name} drove into ${their} own tail.`;
  return `${name} drove into ${d.killer === you ? 'your' : `${players[d.killer].name}'s`} tail.`;
}
