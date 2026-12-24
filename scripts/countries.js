// Writes client/zones.js from the system's public domain time zone table.
// Only needed when a country gets a new time zone.
import { readFile, writeFile } from 'node:fs/promises';

// Older spellings that browsers still report
const OLD_NAMES = {
  ER: 'Africa/Asmera', CA: 'America/Coral_Harbour', GL: 'America/Godthab', IN: 'Asia/Calcutta',
  AR: 'America/Buenos_Aires America/Catamarca America/Cordoba America/Jujuy America/Mendoza',
  US: 'America/Indianapolis America/Louisville', NP: 'Asia/Katmandu', MM: 'Asia/Rangoon',
  VN: 'Asia/Saigon', FO: 'Atlantic/Faeroe', UA: 'Europe/Kiev', KI: 'Pacific/Enderbury',
  FM: 'Pacific/Ponape Pacific/Truk',
};

const countries = {};
for (const line of (await readFile('/usr/share/zoneinfo/zone.tab', 'utf8')).split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [country, , zone] = line.split('\t');
  (countries[country] ??= []).push(zone);
}
for (const [country, zones] of Object.entries(OLD_NAMES)) {
  for (const zone of zones.split(' ')) if (!countries[country].includes(zone)) countries[country].push(zone);
}
const rows = Object.keys(countries).sort().map((c) => `  ${c}: '${countries[c].join(' ')}',`);
await writeFile(new URL('../client/zones.js', import.meta.url),
  `// Made by scripts/countries.js: the time zones of each country.\nexport const ZONES = {\n${rows.join('\n')}\n};\n`);
