import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { groundwaterEstimate } from '../src/estimation.js';
import { normalizeGwWellsPack, ageDaysFromLatest } from '../src/lib/gw-snapshot-normalize.js';
import { gwFromSnapshot } from '../src/lib/gw-wells-snapshot.js';

const SNAP_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data/snapshots/gw_wells_ap_tg.json');
const PINS = [
  { name: 'pin-a', lon: 80.222448, lat: 16.875506 },
  { name: 'perf-tz', lon: 79.1123, lat: 17.4312 },
  { name: 'guntur', lon: 80.4365, lat: 16.3067 },
];

test('committed snapshot: latest.t + age_days after normalize', () => {
  const pack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8')));
  assert.ok(pack.stations.length > 500);
  const withLatest = pack.stations.filter((s) => s.latest?.depth != null);
  assert.ok(withLatest.length > 100);
  for (const s of withLatest) {
    assert.ok(s.latest.t, `missing latest.t on ${s.name}`);
    assert.ok(Number.isFinite(Date.parse(s.latest.t)), `bad latest.t ${s.latest.t}`);
    assert.ok(Number.isFinite(s.age_days), `missing age_days on ${s.name}`);
    assert.ok(s.age_days >= 0 && s.age_days <= 400, `age_days ${s.age_days} on ${s.name}`);
  }
});

for (const pin of PINS) {
  test(`groundwaterEstimate uses wells at ${pin.name}`, () => {
    const pt = [pin.lon, pin.lat];
    const pack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8')));
    const snap = gwFromSnapshot(pt, pack);
    const G = groundwaterEstimate({ stations: snap.stations, category: { category: 'safe' } });
    assert.ok(G.n >= 1, `expected n>=1, got ${G.n}`);
    assert.ok(G.depth < 18, `expected local depth, got ${G.depth}`);
    assert.ok(G.score > 0.75, `expected score >0.75, got ${G.score}`);
  });
}

test('site with wells within 25 km is not noWells25', () => {
  const pt = [80.222448, 16.875506];
  const pack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8')));
  const snap = gwFromSnapshot(pt, pack);
  assert.ok(snap.stations.length >= 1);
  const gw = groundwaterEstimate({ stations: snap.stations, category: { category: 'safe' } });
  const X = { groundwater: { n: gw.n } };
  const noWells25 = (X.groundwater?.n ?? 0) === 0;
  assert.equal(noWells25, false);
});

test('age_days stable for fixed asOf', () => {
  const pack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8')), { referenceMs: Date.parse('2026-12-26') });
  const s = pack.stations.find((x) => x.latest?.t);
  const age = ageDaysFromLatest(s.latest.t, Date.parse(pack.asOf));
  assert.ok(Number.isFinite(s.age_days));
  assert.ok(Math.abs(s.age_days - age) <= 1);
});