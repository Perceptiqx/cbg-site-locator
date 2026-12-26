import test from 'node:test';
import assert from 'node:assert/strict';
import { summarise } from '../api/_lib/gwsources.js';
import { GET, _test } from '../api/groundwater.js';

function summarisedWell(lat, lon, id) {
  const raw = [];
  for (let m = 0; m < 8; m++) {
    for (const day of [1, 15]) {
      const d = new Date(Date.UTC(2026, 11 - m, day));
      raw.push({ t: `${d.toISOString().slice(0, 10)}T00:00`, depth: 5 + m * 0.4 });
    }
  }
  return {
    code: `tg-${id}`,
    name: `Well ${id}`,
    lat,
    lon,
    district: 'KHAMMAM',
    state: 'Telangana',
    agency: 'Telangana Ground Water Department',
    source: 'TGGWD',
    source_url: 'https://example.test/',
    ...summarise(raw),
  };
}

test('GET /api/groundwater returns seasonal_swing_m and seasonal_swing_n', async (t) => {
  _test.setMergedAll([
    summarisedWell(16.88, 80.222, 1),
    summarisedWell(16.885, 80.228, 2),
  ]);
  t.after(() => _test.reset());

  const res = await GET(new Request('http://local/api/groundwater?lat=16.875506&lon=80.222448&r=50'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Object.prototype.hasOwnProperty.call(body, 'seasonal_swing_m'));
  assert.ok(Object.prototype.hasOwnProperty.call(body, 'seasonal_swing_n'));
  assert.ok(body.stationCount >= 2);
  assert.equal(body.seasonal_swing_n, 2);
  assert.equal(typeof body.seasonal_swing_m, 'number');
  assert.ok(body.seasonal_swing_m >= 0);
});