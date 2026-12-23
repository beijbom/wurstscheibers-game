// Starts the page and moves between its three screens: menu, game and replay.
import { $, startLoop } from './screen.js';
import { initSettings } from './settings.js';
import { showMenu } from './menu.js';
import { startGame } from './game.js';
import { openReplay } from './watch.js';

function route() {
  const id = location.pathname.match(/^\/r\/([^/]+)$/)?.[1];
  if (id) openReplay(id);
  else showMenu(openReplay);
}

$('play').onclick = () => startGame(openReplay);
$('again').onclick = () => startGame(openReplay, { rematch: true });
for (const button of document.querySelectorAll('.to-menu')) button.onclick = () => showMenu(openReplay);
window.addEventListener('popstate', route);
window.addEventListener('pageshow', (event) => { if (event.persisted) route(); });

initSettings();
startLoop();
route();
