// Which rules a replay needs. Shared links must keep working, so before
// changing how sim.js plays: copy it to shared/sim-v<N>.js (N = its current
// SIM_VERSION), add N below, then bump SIM_VERSION. test/versions.test.js
// fails if the rules change without this.
import * as current from './sim.js';

const ARCHIVED = new Set([5, 6]); // versions with a shared/sim-v<N>.js

/** The rules module for a version, or null if we don't have it. */
export async function rulesFor(version) {
  if (version === current.SIM_VERSION) return current;
  if (ARCHIVED.has(version)) return import(`./sim-v${version}.js`);
  return null;
}
