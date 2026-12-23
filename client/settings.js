// The choices in the menu: mode, skill, names and rules. Remembered per browser.
import { DEFAULT_CONFIG, normalizeConfig } from '../shared/sim.js';
import { cleanName } from '../shared/replay.js';
import { $ } from './screen.js';
import { loadJson, loadText, saveJson, saveText } from './storage.js';

const MODE = 'wurst.mode', NAME = 'wurst.name', RULES = 'wurst.rules.v3';
const DEFAULT_NAMES = ['Mustard', 'Ketchup'];
const picked = (group) => document.querySelector(`[name=${group}]:checked`).value;

export const isTwoPlayers = () => picked('mode') === 'local';
export const botLevel = () => picked('level');
export const playerName = (i) => cleanName($(`player${i}`).value) || DEFAULT_NAMES[i];

let config = normalizeConfig(loadJson(RULES, {}));
export const rules = () => ({ ...config });

const seconds = (n, c) => `${(n / c.tickRate).toFixed(1)} s`;
const KNOBS = [ // key, label, min, max, step, how to show the value
  ['tickRate', 'Snake speed', 10, 80, 2, (n) => `${n} cells/s`],
  ['missileSpeed', 'Missile speed', 2, 12, 1, (n) => `${n}× snake`],
  ['blastRadius', 'Blast radius', 1, 25, 1, (n) => `${n} cells`],
  ['cooldown', 'Reload time', 5, 120, 1, seconds],
  ['boxEvery', 'New box every', 0, 720, 18, (n, c) => (n ? seconds(n, c) : 'never')],
  ['width', 'Arena size', 96, 384, 32, (n, c) => `${c.width}×${c.height}`],
];

export function initSettings() {
  initMode();
  initNames();
  initRules();
}

function initMode() {
  const showOptions = () => {
    for (const part of document.querySelectorAll('[data-mode]')) part.hidden = part.dataset.mode !== picked('mode');
  };
  for (const option of document.querySelectorAll('[name=mode]')) {
    if (loadText(MODE) === option.value) option.checked = true;
    option.onchange = () => { saveText(MODE, option.value); showOptions(); };
  }
  showOptions();
}

function initNames() {
  DEFAULT_NAMES.forEach((_, i) => {
    const input = $(`player${i}`);
    input.value = loadText(NAME + i) ?? '';
    input.oninput = () => saveText(NAME + i, input.value);
    input.onkeydown = (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      $('play').click();
    };
  });
}

function initRules() {
  const refreshers = [];
  const update = (changes) => {
    config = { ...config, ...changes };
    // Keep only what differs, so better defaults still reach everyone
    const changed = Object.entries(config).filter(([key, value]) => value !== DEFAULT_CONFIG[key]);
    saveJson(RULES, Object.fromEntries(changed));
    for (const refresh of refreshers) refresh();
  };
  const row = (name, ...controls) => {
    const label = document.createElement('label');
    label.append(name, ...controls);
    $('knobs').append(label);
  };

  for (const [key, name, min, max, step, format] of KNOBS) {
    const input = document.createElement('input'), output = document.createElement('output');
    Object.assign(input, { type: 'range', min, max, step });
    input.oninput = () => {
      const value = Number(input.value);
      update(key === 'width' ? { width: value, height: Math.round((value * 9) / 16) } : { [key]: value });
    };
    refreshers.push(() => { input.value = config[key]; output.textContent = format(config[key], config); });
    row(name, input, output);
  }
  const carves = document.createElement('input');
  carves.type = 'checkbox';
  carves.onchange = () => update({ blastCarves: carves.checked });
  refreshers.push(() => { carves.checked = config.blastCarves; });
  row('Blasts cut tails', carves);

  $('reset-rules').onclick = () => update(DEFAULT_CONFIG);
  for (const refresh of refreshers) refresh();
}
