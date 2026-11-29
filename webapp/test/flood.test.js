import test from 'node:test';
import assert from 'node:assert/strict';
import { floodMetrics, demTileUrl, GET, _test } from '../api/_lib/flood.js';
import { floodGate, siteScore, decide, constraints } from '../src/sitescore.js';
import { evaluateSite } from '../src/assessment.js';
import { FLOOD_GATE } from '../src/config/model-config.js';

const G = FLOOD_GATE;
// 21 × 21 grid at ~111 m cells centred on the pin.
const pt = [80, 17], res = 0.001;
const grid = f => { const W = 21, data = []; for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) data.push(f(x - 10, y - 10)); return { w: pt[0] - 10.5 * res, n: pt[1] + 10.5 * res, res, resY: res, W, H: W, data }; };
const base = { analysis: { score: 80 }, tpd: 15, needAcres: 1000, napierAble25: 5000, waterM3Day: 150, waterSupplyM3Day: 150, powerOptions: [{ d: 1, voltageKv: 11, suitable: true }], evidence: {} };
const gateOf = (flood, field) => siteScore({ ...base, flood, evidence: field ? { flood: field } : {} }).gates.find(g => g.kind === 'flood');

test('flood constants come from the library', () => {
  assert.deepEqual([G.occurrenceFailPct, G.handFailM, G.handReviewM, G.bufferM], [10, 2, 5, 500]);
});

test('metrics: pin occurrence, max within the buffer, HAND to the lowest mapped-water cell', () => {
  const occ = grid((x, y) => (x === 3 && y === 0 ? 40 : x === 8 && y === 0 ? 90 : 0));
  const dem = grid((x, y) => (x === 3 && y === 0 ? 61 : x === 8 && y === 0 ? 58 : x === -9 ? 50 : 64));
  const m = floodMetrics(pt, occ, dem);
  assert.equal(m.occurrencePct, 0);
  assert.equal(m.maxOccurrence500m, 40); // cell 8 (~850 m) is outside 500 m
  assert.equal(m.pinElevM, 64);
  assert.equal(m.hand, 6); // lowest water cell (58 m), not the lower dry cell (50 m)
  assert.match(m.drainBasis, /mapped-water/);
});

test('metrics: without mapped water HAND falls back to the lowest DEM cell; missing grids stay null', () => {
  const m = floodMetrics(pt, grid(() => 0), grid((x) => 70 + x));
  assert.equal(m.hand, 10); assert.match(m.drainBasis, /lowest DEM cell/);
  const none = floodMetrics(pt, null, null);
  assert.equal(none.hand, null); assert.equal(none.occurrencePct, null);
});

test('gate: pass, review and fail thresholds', () => {
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 8 }).status, 'pass');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 8 }).ok, true);
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 4.7 }).status, 'review');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 30, hand: 8 }).status, 'review');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 30, hand: 8 }).ok, null);
  assert.equal(floodGate({ occurrencePct: 15, maxOccurrence500m: 15, hand: 8 }).status, 'fail');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1.5 }).ok, false);
});

test('gate: unknown or partial data is pending, never pass', () => {
  for (const F of [null, { error: 'down' }, { occurrencePct: 0, maxOccurrence500m: 0, hand: null }, { occurrencePct: null, hand: 9 }]) {
    const g = floodGate(F); assert.equal(g.status, 'pending'); assert.equal(g.ok, null); assert.match(g.text, /Flood check pending/);
  }
  assert.equal(floodGate({ occurrencePct: null, hand: 1 }).status, 'fail');
});

test('gate: a field check overrides review and fail, and both values are shown', () => {
  const g = floodGate({ occurrencePct: 30, maxOccurrence500m: 40, hand: 1 }, 'pass');
  assert.equal(g.ok, true); assert.equal(g.status, 'pass'); assert.equal(g.screen, 'fail');
  assert.match(g.text, /field check pass \(screen fail/);
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 9 }, 'fail').ok, false);
});

test('score: fail becomes a critical constraint, review a material one, and the score is unchanged', () => {
  const pass = siteScore({ ...base, flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 9 } });
  const review = { ...base, flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 3 } }, fail = { ...base, flood: { occurrencePct: 50, maxOccurrence500m: 50, hand: 1 } };
  assert.equal(siteScore(review).score, pass.score); assert.equal(siteScore(fail).score, pass.score);
  assert.ok(constraints(siteScore(review), review).some(c => c.kind === 'flood' && c.severity === 'material'));
  assert.ok(decide(siteScore(fail), fail).constraints.some(c => c.severity === 'critical' && /Flood/.test(c.text)));
  assert.equal(gateOf({ occurrencePct: 50, maxOccurrence500m: 50, hand: 1 }, 'pass').ok, true);
});

test('endpoint failure keeps the rest of the analysis working', async () => {
  const live = { place: { state: 'Telangana', district: 'Khammam' }, err: { flood: 'Flood screening unavailable' } };
  const A = evaluateSite({ tpd: 15 }, live, { pt: [80.4, 17], score: 80, tapoff: { d: 3 } });
  const g = A.score.gates.find(x => x.kind === 'flood');
  assert.equal(g.ok, null); assert.match(g.text, /unavailable/);
  assert.ok(A.economics.costKg > 0);

  _test.reset();
  const real = globalThis.fetch; globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    const r = await GET(new Request('http://x/api/landcover?kind=flood&lon=80.243&lat=16.887'));
    assert.equal(r.status, 502); assert.match((await r.json()).error, /Flood screening unavailable/);
  } finally { globalThis.fetch = real; }
});

test('DEM tile naming follows Copernicus GLO-30', () => {
  assert.match(demTileUrl([80.243, 16.887]), /Copernicus_DSM_COG_10_N16_00_E080_00_DEM\.tif$/);
});
