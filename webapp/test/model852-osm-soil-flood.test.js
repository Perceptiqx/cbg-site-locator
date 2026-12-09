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

test('8.5.2 card shows amber land price estimate until Mac IGRS', () => {
  const A = evaluateSite({ tpd: 15 }, {
    place: { state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.4 }])) },
    gw: { stations: [{ name: 'W', d: 1, lat: 16.88, lon: 80.25, latest: { depth: 8, t: '2026-11-25' }, deepest: { depth: 10 }, dry_est: 9, monthly: [], age_days: 4 }] },
    osm: { roads: [{ d: 0.5, class: 'primary' }], lines: [], substations: [{ d: 2, voltage_kv: 33, kind: 'substation' }] },
  }, {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cascadeOutlets: [{ d: 12, type: 'cng', name: 'O', absorptionKgDay: 800 }],
    ga: { code: '5.06', residual_tpd: 20 },
  }, null, {});
  const html = decisionBriefHTML(A);
  assert.match(html, /Land price: estimate \(mandal prior\)/);
  assert.match(html, /land-price-estimate/);
  assert.equal(A.inputs.landValueAssessment?.step, 'estimate');
});

test('8.5.2 osm-infra cache reset helper', async () => {
  await osmTest.reset();
  assert.equal(typeof querySnapshot, 'function');
});
