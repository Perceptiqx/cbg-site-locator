import test from 'node:test';
import assert from 'node:assert/strict';
import { findReplayOsmKey, replayLatLonFragment } from './helpers/replay-coord-keys.js';

const PT = [80.222448, 16.875506];

test('findReplayOsmKey matches OSM parts regardless of query order', () => {
  const keys = [
    'GET /api/osm?lat=16.88&lon=80.22&parts=industry,places,power,roads,water',
    'GET /api/osm?lat=16.88&lon=80.22&parts=livestock',
    'GET /api/osm?lon=80.22&lat=16.88&parts=water,roads,power,places,industry',
  ];
  const frag = replayLatLonFragment(PT);
  assert.ok(keys[0].includes(frag));
  const main = findReplayOsmKey(keys, PT, { livestock: false });
  const live = findReplayOsmKey(keys, PT, { livestock: true });
  assert.match(main, /parts=/);
  assert.doesNotMatch(main, /livestock/);
  assert.match(live, /livestock/);
});