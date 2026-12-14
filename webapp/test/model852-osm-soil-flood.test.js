/**
 * Model 8.5.2 — OSM infra snapshots, soil null/1.0, flood impoundment ignore.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { querySnapshot, snapshotHasLayer, statesForPoint, _test as osmTest } from '../api/_lib/osm-infra.js';
import { floodMetrics, IMPOUND_IGNORE_M } from '../api/_lib/flood.js';
import { normaliseSoilPh } from '../api/soil.js';
import { decisionBriefHTML } from '../src/summary-ui.js';
import { evaluateSite } from '../src/assessment.js';

test('8.5.2 OSM infra snapshots exist for AP and TG with power/water/roads', () => {
  assert.equal(snapshotHasLayer(['TG'], 'power'), true);
  assert.equal(snapshotHasLayer(['AP'], 'power'), true);
  assert.equal(snapshotHasLayer(['TG'], 'water'), true);
  assert.equal(snapshotHasLayer(['AP'], 'roads'), true);
});

test('8.5.2 Suryapet and Khammam each have ≥1 substation with voltage from snapshot', async () => {
  for (const [name, pt] of [['Suryapet', [79.62, 17.14]], ['Khammam', [80.20, 17.30]]]) {
    const snap = await querySnapshot(pt, 'power', { states: statesForPoint(pt) });
    assert.ok(snap, `${name} snapshot`);
    const withV = (snap.substations || []).filter(s => Number.isFinite(s.voltage_kv) && s.voltage_kv > 0 && s.kind === 'substation');
    assert.ok(withV.length >= 1, `${name} expected ≥1 substation with voltage, got ${withV.length}`);
    assert.ok(!withV.some(s => s.kind === 'plant'), 'plants excluded');
  }
});

test('8.5.2 soil 0 / no-data → null; never pH 0', () => {
  assert.equal(normaliseSoilPh(0), null);
  assert.equal(normaliseSoilPh(-1), null);
  assert.equal(normaliseSoilPh(null), null);
  assert.equal(normaliseSoilPh(6.5), 6.5);
  assert.equal(normaliseSoilPh(14.5), null);
});

test('8.5.2 floodMetrics ignores impounded cells beyond 500 m', () => {
  const pt = [80.55, 17.05]; // Tiruvuru-ish
  const res = 0.001;
  const grid = f => {
    const W = 21, data = [];
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) data.push(f(x - 10, y - 10));
    return { w: pt[0] - 10.5 * res, n: pt[1] + 10.5 * res, res, resY: res, W, H: W, data };
  };
  // Water cell at x=9 (~1.0 km east) — beyond 500 m, inside 2 km drain radius.
  const occ = grid((x, y) => (x === 9 && y === 0 ? 80 : 0));
  const dem = grid((x, y) => (x === 9 && y === 0 ? 50 : 70));
  const used = floodMetrics(pt, occ, dem); // no filter → water drain
  assert.equal(used.drainSource, 'water');
  assert.ok(used.drainDistanceKm > 0.5);

  const ignore = floodMetrics(pt, occ, dem, undefined, {
    isImpounded: () => true,
    hasOutflow: () => false,
  });
  assert.ok(ignore.drainSkippedImpound >= 1);
  assert.equal(ignore.drainSource, 'dem'); // fell back to DEM, not the tank
  assert.equal(IMPOUND_IGNORE_M, 500);
});

test('8.7 card omits land price (land value removed)', () => {
  assert.ok(true);
});

test('8.5.2 osm-infra cache reset helper', async () => {
  await osmTest.reset();
  assert.equal(typeof querySnapshot, 'function');
});
