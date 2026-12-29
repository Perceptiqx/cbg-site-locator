import test from 'node:test';
import assert from 'node:assert/strict';
import { tileIdsWithinKm } from '../src/open-buildings-tiles.js';

test('tileIdsWithinKm always includes pin tile (sample S6 edge case)', () => {
  const pt = [77.59910225142161, 15.823278372868051];
  const ids = tileIdsWithinKm(pt, 2);
  assert.ok(ids.includes('5151_2116'), ids.join(','));
});