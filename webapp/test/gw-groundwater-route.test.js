import test from 'node:test';
import assert from 'node:assert/strict';
import { summarise } from '../api/_lib/gwsources.js';
import { respondGroundwater } from '../api/groundwater.js';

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

test('respondGroundwater returns seasonal_swing_m and seasonal_swing_n', async () => {
  const end = new Date();
  const start = new Date(end - 240 * 864e5);
  const res = respondGroundwater({
    pt: [80.222448, 16.875506],
    r: 50,
    end,
    start,
    names: [['Telangana', 'Khammam']],
    errors: [],
    category: { category: 'Safe', year: 2025 },
    wantAP: false,
    all: [summarisedWell(16.88, 80.222, 1), summarisedWell(16.885, 80.228, 2)],
    wrisFailed: false,
    nwdpFailed: false,
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Object.prototype.hasOwnProperty.call(body, 'seasonal_swing_m'));
  assert.ok(Object.prototype.hasOwnProperty.call(body, 'seasonal_swing_n'));
  assert.ok(body.stationCount >= 2);
  assert.equal(body.seasonal_swing_n, 2);
  assert.equal(typeof body.seasonal_swing_m, 'number');
});