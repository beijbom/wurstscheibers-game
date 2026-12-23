import { UP, RIGHT, DOWN, LEFT, FIRE } from '../shared/sim.js';

const WASD = { KeyW: UP, KeyD: RIGHT, KeyS: DOWN, KeyA: LEFT, Space: FIRE };
const ARROWS = { ArrowUp: UP, ArrowRight: RIGHT, ArrowDown: DOWN, ArrowLeft: LEFT, Enter: FIRE };

/** Which player and action a key event's key means, or null. */
export function readKey({ code }, twoPlayers) {
  if (code in WASD) return [0, WASD[code]];
  if (code in ARROWS) return [twoPlayers ? 1 : 0, ARROWS[code]];
  return null;
}
