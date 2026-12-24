// Watching a replay: play, pause, seek, change speed.
import { ReplayPlayer } from '../shared/replay.js';
import { $, copyLink, formatDate, formatTime, isCurrent, renderer, replayUrl, setView, showPanel, ticker, updateHud } from './screen.js';
import { countryName, flag } from './country.js';
import { playEvents } from './sound.js';
import { loadReplay } from './api.js';

const PROBLEMS = {
  missing: ['Replay not found', 'The link may be incomplete, or the replay was deleted.'],
  outdated: ['Replay needs other rules', "It was recorded with rules this page doesn't have. Reloading may help."],
  damaged: ['Replay is damaged', "Its recording doesn't add up, so it can't be played."],
};

export async function openReplay(id) {
  if (location.pathname !== `/r/${id}`) history.pushState(null, '', `/r/${id}`);
  const loading = { frame() {} };
  setView(loading, { hud: false });
  showPanel(null);
  let loaded, problem;
  try {
    loaded = await loadReplay(id);
    problem = PROBLEMS[loaded.problem];
  } catch (error) {
    problem = ["Couldn't load the replay", error.message];
  }
  if (!isCurrent(loading)) return; // the player has moved on
  if (problem) {
    [$('missing-title').textContent, $('missing-why').textContent] = problem;
    showPanel('missing');
    return;
  }
  watch(id, loaded);
}

function watch(id, { replay, rules, createdAt }) {
  const playback = new ReplayPlayer(replay, rules);
  const rate = replay.config.tickRate;
  let playing = true, progress = 1;
  const run = ticker(rate, () => {
    if (playback.done) return;
    const state = playback.tick();
    renderer.observe(state);
    playEvents(state.events);
  });
  const jump = (tick) => {
    playback.restart();
    renderer.reset(playback.state);
    while (playback.state.tick < tick && !playback.done) renderer.observe(playback.tick(), { quiet: true });
    renderer.redrawTails();
    progress = 1;
  };
  const setPlaying = (on) => { playing = on; $('toggle').textContent = on ? 'Pause' : 'Play'; };
  const toggle = () => {
    if (playback.done) jump(0);
    setPlaying(!playing);
  };

  setView({
    frame(ms) {
      if (playing) progress = run(ms, Number($('speed').value));
      if (playing && playback.done) {
        playing = false;
        progress = 1;
        $('toggle').textContent = 'Play again';
      }
      renderer.draw(progress);
      updateHud(playback.state, replay.players);
      $('seek').value = playback.state.tick;
      $('position').textContent = `${formatTime(playback.state.tick, rate)} / ${formatTime(replay.ticks, rate)}`;
    },
    key(event) {
      if (event.code !== 'Space' || event.target.closest?.('button, select')) return;
      event.preventDefault();
      if (!event.repeat) toggle();
    },
  }, { transport: true });
  const { country } = replay.players[0];
  $('played').textContent = [country && `${flag(country)} ${countryName(country)}`, formatDate(createdAt)].filter(Boolean).join(' · ');
  $('seek').max = replay.ticks;
  $('seek').oninput = () => { setPlaying(false); jump(Number($('seek').value)); };
  $('toggle').onclick = toggle;
  $('copy-link').onclick = () => copyLink(replayUrl(id), $('copy-link'));
  setPlaying(true);
  renderer.reset(playback.state);
}
