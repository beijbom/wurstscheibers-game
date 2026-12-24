import test from 'node:test';
import assert from 'node:assert/strict';
import { countryOf, flag } from '../client/country.js';

test('time zones map to countries', () => {
  assert.equal(countryOf('America/Los_Angeles'), 'US');
  assert.equal(countryOf('Europe/Stockholm'), 'SE');
  assert.equal(countryOf('Asia/Calcutta'), 'IN');
  assert.equal(countryOf('UTC'), null);
  assert.equal(flag('SE'), '\u{1F1F8}\u{1F1EA}');
});

test('every zone a browser may report is covered', () => {
  const missing = Intl.supportedValuesOf('timeZone').filter((zone) => zone.includes('/') && !countryOf(zone));
  assert.deepEqual(missing, []);
});
