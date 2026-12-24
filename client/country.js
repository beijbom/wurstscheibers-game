// A player's country, guessed from the browser's time zone. That needs no
// permission and asks nobody else, and is no more precise than the country.
import { ZONES } from './zones.js';

/** Two-letter code, or null if the time zone doesn't say. */
export function countryOf(zone) {
  return Object.keys(ZONES).find((code) => ZONES[code].split(' ').includes(zone)) ?? null;
}

export const myCountry = () => countryOf(Intl.DateTimeFormat().resolvedOptions().timeZone);

/** 'SE' -> Swedish flag: each letter becomes its "regional indicator" symbol. */
export const flag = (code) => String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

export function countryName(code) {
  try { return new Intl.DisplayNames(undefined, { type: 'region' }).of(code); } catch { return code; }
}
