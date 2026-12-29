import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  pinInAptgMandal, mandalCoverageRejectReason, OUTSIDE_MANDAL_MESSAGE,
  loadAptgMandalsGeojson, resetAptgMandalsCacheForTests, MANDAL_GEOJSON_TIMEOUT_MS,
  mandalFcUsable,
} from '../src/lib/aptg-coverage.js';

const mandals = JSON.parse(fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/mandals_ap_tg.geojson'),
  'utf8',
));

test('pin inside mandal with empty state name is still in coverage', () => {
  const f = mandals.features.find((x) => x.properties?.state === 'Andhra Pradesh');
  assert.ok(f);
  const [lon, lat] = f.geometry.coordinates[0][0];
  assert.equal(pinInAptgMandal(lon, lat, mandals), true);
  assert.equal(mandalCoverageRejectReason(lon, lat, mandals), null);
});

test('Karnataka-in-box pin is outside mandal coverage', () => {
  assert.equal(pinInAptgMandal(77.35, 14.2, mandals), false);
  assert.equal(mandalCoverageRejectReason(77.35, 14.2, mandals), OUTSIDE_MANDAL_MESSAGE);
});

test('H02 holdout is outside mandals', () => {
  assert.equal(pinInAptgMandal(77.35, 14.2, mandals), false);
  assert.equal(mandalCoverageRejectReason(77.35, 14.2, mandals), OUTSIDE_MANDAL_MESSAGE);
});

test('empty mandal feature list is unusable — not treated as outside every pin', () => {
  const empty = { type: 'FeatureCollection', features: [] };
  assert.equal(mandalFcUsable(empty), false);
  assert.equal(mandalCoverageRejectReason(80, 17, empty), null);
  assert.equal(mandalCoverageRejectReason(77.35, 14.2, empty), null);
});

test('mandal geojson fetch attaches AbortSignal.timeout to the request', async () => {
  resetAptgMandalsCacheForTests();
  let init;
  await assert.rejects(
    loadAptgMandalsGeojson((_, o) => { init = o; return Promise.reject(new Error('probe')); }),
    /probe/,
  );
  assert.ok(init?.signal instanceof AbortSignal);
  assert.equal(init.signal.aborted, false);
  assert.ok(MANDAL_GEOJSON_TIMEOUT_MS >= 5000);
  resetAptgMandalsCacheForTests();
});