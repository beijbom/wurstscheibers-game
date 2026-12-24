// What every screen shares: the arena, the panels, the score bar and the clock.
// Exactly one view runs at a time; see setView().
import { BOX_NAMES, Renderer } from './renderer.js';

export const $ = (id) => document.getElementById(id);
export const renderer = new Renderer($('arena'));
const PANELS = ['menu', 'result', 'paused', 'missing'];

let view = null;

/**
 * Replace the running view. A view has frame(ms), called every frame, and may
 * have key(event), keyup(event), pause(), and leave(closing), called when it is
 * replaced or the page closes.
 */
export function setView(next, { hud = true, transport = false } = {}) {
  view?.leave?.(false);
  view = next;
  $('hud').hidden = !hud;
  $('transport').hidden = !transport;
  $('banner').textContent = '';
}
export const isCurrent = (candidate) => view === candidate;

export function startLoop() {
  window.addEventListener('keydown', (event) => view?.key?.(event));
  window.addEventListener('keyup', (event) => view?.keyup?.(event));
  window.addEventListener('blur', () => view?.pause?.());
  window.addEventListener('pagehide', () => view?.leave?.(true));
  let previous = performance.now();
  requestAnimationFrame(function loop(now) {
    requestAnimationFrame(loop);
    const ms = Math.max(0, now - previous);
    previous = now;
    view?.frame(ms);
  });
}

/** Show one panel, or none. */
export function showPanel(name) {
  for (const panel of PANELS) $(panel).hidden = panel !== name;
  if (name) $(name).querySelector('.primary')?.focus({ preventScroll: true });
}

/** Turns real time into whole ticks. Returns progress into the next one. */
export function ticker(rate, onTick) {
  let owed = 0;
  return (ms, speed = 1) => {
    owed += (Math.min(ms, 100) * speed * rate) / 1000;
    while (owed >= 1) { owed--; onTick(); }
    return owed;
  };
}

export function formatTime(ticks, rate) {
  const s = Math.floor(ticks / rate);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Milliseconds since 1970, or null if there is no usable date. */
const parseDate = (date) => { const t = Date.parse(date); return Number.isNaN(t) ? null : t; };

/** "23 Dec 2026, 14:05", in the reader's own language and time zone. */
export function formatDate(date) {
  const t = parseDate(date);
  return t === null ? '' : new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** "5m ago", "3h ago", "2d ago": short enough for a list. */
export function formatAge(date, now = Date.now()) {
  const t = parseDate(date);
  if (t === null) return '';
  const minutes = Math.max(0, Math.floor((now - t) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / (60 * 24))}d ago`;
}

/** Called every frame, so leave the page alone unless something changed. */
function setText(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}

export function updateHud(state, players, wins = null) {
  const { blastRadius, cooldown, tickRate } = state.config;
  state.players.forEach((p, i) => {
    const boxes = [
      p.blastRadius > blastRadius && BOX_NAMES.mega, p.blastRadius < blastRadius && BOX_NAMES.pixie,
      p.schieber && BOX_NAMES.schieber, p.rapid && BOX_NAMES.rapid,
    ];
    setText(`name${i}`, players[i].name);
    setText(`wins${i}`, wins ? String(wins[i]) : '');
    setText(`powers${i}`, boxes.filter(Boolean).join(' + '));
    $(`charge${i}`).style.transform = `scaleX(${Math.max(0, 1 - p.cooldown / cooldown)})`;
  });
  setText('clock', formatTime(state.tick, tickRate));
}

export const replayUrl = (id) => `${location.origin}/r/${id}`;

/** Copy a link, reporting back on the button itself. */
export async function copyLink(url, button) {
  const label = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => { button.textContent = label; }, 1500);
}
