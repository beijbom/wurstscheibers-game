// The menu, with two computer players fighting it out behind it.
import { GameSession } from '../shared/session.js';
import { createBot } from '../shared/bot.js';
import { $, formatTime, renderer, setView, showPanel, ticker } from './screen.js';
import { rules } from './settings.js';
import { recentGames } from './api.js';

const RESTART_AFTER = 2000; // ms

export function showMenu(openReplay) {
  if (location.pathname !== '/') history.pushState(null, '', '/');
  setView(demo(), { hud: false });
  showPanel('menu');
  listRecent(openReplay);
}

/** Decoration, so it isn't recorded. */
function demo() {
  let session, bots, run, restartIn;
  const begin = () => {
    session = new GameSession({ config: rules(), players: [] });
    bots = [createBot('hard'), createBot('normal')];
    restartIn = RESTART_AFTER;
    renderer.reset(session.state);
    run = ticker(session.state.config.tickRate, () => {
      if (session.state.over) return;
      bots.forEach((bot, i) => bot.think(session.state, i).forEach((a) => session.submit(i, a)));
      renderer.observe(session.tick());
    });
  };
  begin();
  return {
    frame(ms) {
      renderer.draw(run(ms));
      if (session.state.over && (restartIn -= ms) < 0) begin();
    },
  };
}

async function listRecent(openReplay) {
  let games;
  try {
    games = await recentGames();
  } catch (error) {
    console.warn(error.message);
    return; // keep whatever is listed
  }
  $('recent').hidden = !games.length;
  $('replays').replaceChildren(...games.slice(0, 8).map((game) => {
    const item = document.createElement('li'), link = document.createElement('a');
    const what = document.createElement('span'), length = document.createElement('time');
    what.textContent = headline(game);
    length.textContent = formatTime(game.ticks, game.tickRate);
    link.href = `/r/${game.id}`;
    link.onclick = (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return; // new tab or window
      event.preventDefault();
      openReplay(game.id);
    };
    link.append(what, length);
    item.append(link);
    return item;
  }));
}

/** "You lost to Computer (hard)", "Oscar beat Ketchup" */
function headline({ players, result: { winner }, mine }) {
  const versusBot = players[1].kind === 'bot';
  const first = versusBot || winner < 0 ? 0 : winner; // the human, or else the winner
  const name = mine && versusBot ? 'You' : players[first].name;
  const verb = winner < 0 ? 'drew with' : winner === first ? 'beat' : 'lost to';
  return `${name} ${verb} ${players[1 - first].name}`;
}
