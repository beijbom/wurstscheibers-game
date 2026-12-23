import { DEFAULT_CONFIG, FIRE, RELEASE, normalizeConfig } from '/shared/sim.js';
import { GameSession } from '/shared/session.js';
import { ReplayPlayer, cleanName } from '/shared/replay.js';
import { createBot } from '/shared/bot.js';
import { BOX_NAMES, Renderer } from './renderer.js';
import { readKey } from './input.js';
import { beep, playEvents } from './sound.js';
import { loadReplay, recentGames, saveForLater, saveReplay, sendPending } from './api.js';

const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('arena'));
const PANELS = ['menu', 'result', 'paused', 'missing'];
const COUNTDOWN_STEP = 500; // ms

let view = null;      // the running view: { frame(ms), key?(event), leave?() }
let navigation = 0;   // guards against a slow replay load landing on a newer screen
let lastSave = Promise.resolve(); // so the menu can list a game that was just quit
let wins = [0, 0];

// ---------- shared helpers ----------
function showPanel(name) {
  for (const p of PANELS) $(p).hidden = p !== name;
  if (name) $(name).querySelector('.primary')?.focus({ preventScroll: true });
}

function setView(next, { hud = true, transport = false } = {}) {
  navigation++;
  view?.leave?.();
  view = next;
  $('hud').hidden = !hud;
  $('transport').hidden = !transport;
  $('banner').textContent = '';
}

function time(ticks, rate) {
  const s = Math.floor(ticks / rate);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function updateHud(state, players, showWins = true) {
  state.players.forEach((p, i) => {
    $(`name${i}`).textContent = players[i].name;
    $(`wins${i}`).textContent = showWins ? wins[i] : '';
    $(`charge${i}`).style.transform = `scaleX(${1 - p.cooldown / state.config.cooldown})`;
  });
  state.players.forEach((p, i) => {
    const normal = state.config.blastRadius;
    $(`powers${i}`).textContent = [p.blastRadius > normal && BOX_NAMES.mega, p.blastRadius < normal && BOX_NAMES.pixie,
      p.schieber && BOX_NAMES.schieber, p.rapid && BOX_NAMES.rapid].filter(Boolean).join(' + ');
  });
  $('clock').textContent = time(state.tick, state.config.tickRate);
}

/** Turns real time into whole ticks. Returns progress into the next one. */
function ticker(rate, onTick) {
  let owed = 0;
  return (ms, speed = 1) => {
    owed += (Math.min(ms, 100) * speed * rate) / 1000;
    while (owed >= 1) { owed--; onTick(); }
    return owed;
  };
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

async function copy(url, button) {
  const label = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = 'Copied';
  } catch {
    window.getSelection()?.removeAllRanges();
    button.textContent = 'Copy failed';
  }
  setTimeout(() => { button.textContent = label; }, 1500);
}

// ---------- menu ----------
function showMenu() {
  if (location.pathname !== '/') history.pushState(null, '', '/');
  wins = [0, 0];
  // Two bots play behind the menu. This is decoration, so it isn't recorded.
  let session, bots, run, restartIn;
  const begin = () => {
    session = new GameSession({ config: rules(), players: [] });
    bots = [createBot('hard'), createBot('normal')];
    renderer.reset(session.state);
    restartIn = 2000;
    run = ticker(session.state.config.tickRate, () => {
      if (session.state.over) return;
      bots.forEach((bot, i) => bot.think(session.state, i).forEach((a) => session.submit(i, a)));
      renderer.observe(session.tick());
    });
  };
  setView({
    frame(ms) {
      renderer.draw(run(ms));
      if (session.state.over && (restartIn -= ms) < 0) begin();
    },
  }, { hud: false });
  begin();
  showPanel('menu');
  listRecent();
}

/** "You lost to Computer (hard)", "Oscar beat Ketchup" */
function headline({ players, result: { winner }, mine }) {
  const versusBot = players[1].kind === 'bot';
  const first = versusBot || winner < 0 ? 0 : winner; // the human, or else the winner
  const name = mine && versusBot ? 'You' : players[first].name;
  const verb = winner < 0 ? 'drew with' : winner === first ? 'beat' : 'lost to';
  return `${name} ${verb} ${players[1 - first].name}`;
}

async function listRecent() {
  let games;
  try {
    await lastSave;
    await sendPending();
    games = await recentGames();
  } catch (error) {
    console.warn(error.message);
    return; // keep whatever is listed
  }
  $('recent').hidden = !games.length;
  $('replays').replaceChildren(...games.slice(0, 8).map((g) => {
    const li = document.createElement('li'), a = document.createElement('a');
    const what = document.createElement('span'), length = document.createElement('time');
    what.textContent = headline(g);
    length.textContent = time(g.ticks, g.tickRate);
    a.href = `/r/${g.id}`;
    a.onclick = (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      openReplay(g.id);
    };
    a.append(what, length);
    li.append(a);
    return li;
  }));
}

// ---------- mode ----------
const chosenMode = () => document.querySelector('[name=mode]:checked').value;
function showMode() {
  for (const part of document.querySelectorAll('[data-mode]')) part.hidden = part.dataset.mode !== chosenMode();
}
for (const option of document.querySelectorAll('[name=mode]')) {
  option.onchange = () => {
    showMode();
    try { localStorage.setItem('wurst.mode', option.value); } catch { /* not remembered */ }
  };
  try { if (localStorage.getItem('wurst.mode') === option.value) option.checked = true; } catch { /* default */ }
}
showMode();

// ---------- names ----------
const DEFAULT_NAMES = ['Mustard', 'Ketchup'];
const playerName = (i) => cleanName($(`player${i}`).value) || DEFAULT_NAMES[i];
DEFAULT_NAMES.forEach((_, i) => {
  const input = $(`player${i}`), key = `wurst.name${i}`;
  try { input.value = localStorage.getItem(key) ?? ''; } catch { /* not remembered */ }
  input.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); $('play').click(); } };
  input.oninput = () => { try { localStorage.setItem(key, input.value); } catch { /* not remembered */ } };
});

// ---------- rules panel ----------
const seconds = (n, c) => `${(n / c.tickRate).toFixed(1)} s`;
const KNOBS = [
  ['tickRate', 'Snake speed', 10, 80, 2, (n) => `${n} cells/s`],
  ['missileSpeed', 'Missile speed', 2, 12, 1, (n) => `${n}× snake`],
  ['blastRadius', 'Blast radius', 1, 25, 1, (n) => `${n} cells`],
  ['cooldown', 'Reload time', 5, 120, 1, seconds],
  ['boxEvery', 'New box every', 0, 720, 18, (n, c) => (n ? seconds(n, c) : 'never')],
  ['width', 'Arena size', 96, 384, 32, (n, c) => `${c.width}×${c.height}`],
];
let config = { ...DEFAULT_CONFIG };
try { config = normalizeConfig(JSON.parse(localStorage.getItem('wurst.rules.v3')) ?? {}); } catch { /* defaults */ }
const rules = () => ({ ...config });

function buildKnobs() {
  const refresh = [];
  const change = (key, value) => {
    config[key] = value;
    if (key === 'width') config.height = Math.round((value * 9) / 16);
    try {
      const changed = Object.entries(config).filter(([k, v]) => v !== DEFAULT_CONFIG[k]);
      localStorage.setItem('wurst.rules.v3', JSON.stringify(Object.fromEntries(changed)));
    } catch { /* not saved */ }
    refresh.forEach((f) => f());
  };
  const rows = KNOBS.map(([key, name, min, max, stepBy, format]) => {
    const label = document.createElement('label'), input = document.createElement('input'), out = document.createElement('output');
    Object.assign(input, { type: 'range', min, max, step: stepBy });
    input.oninput = () => change(key, Number(input.value));
    refresh.push(() => { input.value = config[key]; out.textContent = format(config[key], config); });
    label.append(name, input, out);
    return label;
  });
  const label = document.createElement('label'), box = document.createElement('input');
  box.type = 'checkbox';
  box.onchange = () => change('blastCarves', box.checked);
  refresh.push(() => { box.checked = config.blastCarves; });
  label.append('Blasts cut tails', box);
  $('knobs').replaceChildren(...rows, label);
  refresh.forEach((f) => f());
}
$('reset-rules').onclick = () => {
  config = { ...DEFAULT_CONFIG };
  localStorage.removeItem('wurst.rules.v3');
  buildKnobs();
};

// ---------- playing ----------
function startGame() {
  const twoPlayers = chosenMode() === 'local';
  const level = document.querySelector('[name=level]:checked').value;
  const players = twoPlayers
    ? [0, 1].map((i) => ({ name: playerName(i), kind: 'human' }))
    : [{ name: playerName(0), kind: 'human' }, { name: `Computer (${level})`, kind: 'bot' }];
  const session = new GameSession({ config: rules(), players });
  const bot = twoPlayers ? null : createBot(level);
  let countdown = 3 * COUNTDOWN_STEP, shown = 4, paused = false, recorded = false;

  const run = ticker(session.state.config.tickRate, () => {
    if (session.state.over) return;
    bot?.think(session.state, 1).forEach((a) => session.submit(1, a));
    const state = session.tick();
    renderer.observe(state);
    playEvents(state.events);
    if (state.over) finish();
  });

  function finish() {
    recorded = true;
    const { state } = session;
    if (state.winner >= 0) wins[state.winner]++;
    const saving = saveReplay(session.toReplay());
    saving.catch(() => {}); // reported by showResult
    const mine = view;
    setTimeout(() => { if (view === mine) showResult(state, players, saving, twoPlayers ? -1 : 0); }, 900);
  }

  setView({
    frame(ms) {
      if (paused) return renderer.draw(1);
      if (countdown > 0) {
        countdown -= ms;
        const n = Math.ceil(countdown / COUNTDOWN_STEP);
        if (n !== shown) { shown = n; beep(n <= 0); $('banner').textContent = n > 0 ? n : ''; }
        renderer.draw(1);
      } else {
        renderer.draw(run(ms));
      }
      updateHud(session.state, players);
    },
    key(event) {
      if (session.state.over) {
        // Swallow keys still being mashed until the result panel is up
        if ($('result').hidden) event.preventDefault();
        return;
      }
      if (event.code === 'Escape') {
        event.preventDefault();
        if (paused) this.resume(); else this.pause();
        return;
      }
      const input = paused ? null : readKey(event.code, twoPlayers);
      if (!input) return;
      event.preventDefault();
      if (!event.repeat && countdown <= 0) session.submit(...input);
    },
    keyup(event) {
      const input = readKey(event.code, twoPlayers);
      if (input?.[1] === FIRE) session.submit(input[0], RELEASE);
    },
    resume() { paused = false; showPanel(null); },
    pause() {
      if (session.state.over || paused) return;
      paused = true;
      // Key-ups can get lost while the window is in the background
      session.state.players.forEach((p, i) => { if (p.firing) session.submit(i, RELEASE); });
      showPanel('paused');
    },
    // Quit games are recorded too, marked unfinished
    leave(closing) {
      if (recorded || session.state.tick === 0) return;
      recorded = true;
      if (closing) saveForLater(session.toReplay());
      else lastSave = saveReplay(session.toReplay()).catch((e) => console.warn(e.message));
    },
  });
  showPanel(null);
  document.activeElement?.blur();
  renderer.reset(session.state);
}

/** `you` is the index of the only human, or -1 if two people are playing. */
function showResult(state, players, saving, you) {
  const w = state.winner;
  $('result-title').textContent = w < 0 ? 'Draw' : you < 0 ? `${players[w].name} wins` : w === you ? 'You won' : 'You lost';
  $('result-title').className = w < 0 ? '' : `c${w}`;
  $('result-why').textContent = explain(state, players, you);
  $('watch').disabled = $('share').disabled = true;
  $('save-status').textContent = 'Saving replay…';
  showPanel('result');
  const mine = view;
  saving.then((id) => {
    if (view !== mine) return;
    $('watch').disabled = $('share').disabled = false;
    $('watch').onclick = () => openReplay(id);
    $('share').onclick = () => copy(`${location.origin}/r/${id}`, $('share'));
    $('save-status').textContent = 'Replay saved.';
  }, (error) => {
    if (view !== mine) return;
    $('save-status').textContent = error.queued
      ? "Couldn't reach the server. The replay is kept in this browser and will upload later."
      : `Replay not saved: ${error.message}`;
  });
}

// ---------- replays ----------
async function openReplay(id, { push = true } = {}) {
  if (push) history.pushState(null, '', `/r/${id}`);
  setView({ frame() {} }, { hud: false });
  showPanel(null);
  const ticket = navigation;
  let replay, rules, problem;
  try {
    const loaded = await loadReplay(id);
    ({ replay, rules } = loaded);
    problem = {
      missing: ['Replay not found', 'The link may be incomplete, or the replay was deleted.'],
      outdated: ['Replay needs other rules', "It was recorded with rules this page doesn't have. Reloading may help."],
      damaged: ['Replay is damaged', "Its recording doesn't add up, so it can't be played."],
    }[loaded.problem];
  } catch (error) {
    problem = ["Couldn't load the replay", error.message];
  }
  if (ticket !== navigation) return; // the player has moved on
  if (problem) {
    [$('missing-title').textContent, $('missing-why').textContent] = problem;
    showPanel('missing');
    return;
  }

  const playback = new ReplayPlayer(replay, rules);
  const rate = replay.config.tickRate;
  let playing = true;
  const run = ticker(rate, () => {
    if (playback.done) return;
    const state = playback.tick();
    renderer.observe(state);
    playEvents(state.events);
  });
  const setPlaying = (on) => { playing = on; $('toggle').textContent = on ? 'Pause' : 'Play'; };
  const jump = (tick) => {
    playback.restart();
    renderer.reset(playback.state);
    while (playback.state.tick < tick && !playback.done) renderer.observe(playback.tick(), { quiet: true });
    renderer.redrawTails();
  };
  const toggle = () => {
    if (playback.done) { jump(0); setPlaying(true); } else setPlaying(!playing);
  };

  setView({
    frame(ms) {
      renderer.draw(playing && !playback.done ? run(ms, Number($('speed').value)) : 1);
      if (playing && playback.done) { playing = false; $('toggle').textContent = 'Play again'; }
      updateHud(playback.state, replay.players, false);
      $('seek').value = playback.state.tick;
      $('position').textContent = `${time(playback.state.tick, rate)} / ${time(replay.ticks, rate)}`;
    },
    key(event) {
      if (event.code !== 'Space' || event.target.closest?.('button, select')) return;
      event.preventDefault();
      toggle();
    },
  }, { transport: true });
  $('seek').max = replay.ticks;
  $('seek').oninput = () => { setPlaying(false); jump(Number($('seek').value)); };
  $('toggle').onclick = toggle;
  $('copy-link').onclick = () => copy(`${location.origin}/r/${id}`, $('copy-link'));
  setPlaying(true);
  renderer.reset(playback.state);
}

// ---------- wiring ----------
function route() {
  const id = location.pathname.match(/^\/r\/([^/]+)$/)?.[1];
  if (id) openReplay(id, { push: false });
  else showMenu();
}

$('play').onclick = () => { wins = [0, 0]; startGame(); };
$('again').onclick = startGame;
$('resume').onclick = () => view.resume();
for (const button of document.querySelectorAll('.to-menu')) button.onclick = showMenu;
window.addEventListener('keydown', (event) => view?.key?.(event));
window.addEventListener('keyup', (event) => view?.keyup?.(event));
window.addEventListener('blur', () => view?.pause?.());
window.addEventListener('popstate', route);
window.addEventListener('pagehide', () => { view?.leave?.(true); });
window.addEventListener('pageshow', (event) => { if (event.persisted) route(); });

buildKnobs();
route();
let previous = performance.now();
requestAnimationFrame(function loop(now) {
  view?.frame(Math.max(0, now - previous));
  previous = now;
  requestAnimationFrame(loop);
});
