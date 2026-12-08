import test from 'node:test';
import assert from 'node:assert/strict';
import { floodMetrics, demTileUrl, GET, _test, FLOOD_METHOD, floodCacheKey } from '../api/_lib/flood.js';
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
  assert.deepEqual([G.occurrenceFailPct, G.handFailM, G.handReviewM, G.bufferM, G.drainMinDistM, G.drainDemPercentile], [10, 2, 5, 500, 150, 5]);
});

test('metrics: pin occurrence, max within the buffer, HAND to the lowest mapped-water cell', () => {
  const occ = grid((x, y) => (x === 3 && y === 0 ? 40 : x === 8 && y === 0 ? 90 : 0));
  const dem = grid((x, y) => (x === 3 && y === 0 ? 61 : x === 8 && y === 0 ? 58 : x === -9 ? 50 : 64));
  const m = floodMetrics(pt, occ, dem);
  assert.equal(m.occurrencePct, 0);
  assert.equal(m.maxOccurrence500m, 40); // cell 8 (~850 m) is outside 500 m
  assert.equal(m.pinElevM, 64);
  assert.equal(m.hand, 6); // lowest water cell (58 m), not the lower dry cell (50 m)
  assert.equal(m.drainSource, 'water');
  assert.match(m.drainBasis, /mapped-water/);
});

// Updated for hand-v2: DEM fallback uses the 5th-percentile elevation of cells beyond drainMinDistM
// (not the single-cell minimum), so a 70+x ramp no longer yields hand === 10 from pin−min.
test('metrics: without mapped water HAND falls back to DEM percentile beyond min distance; missing grids stay null', () => {
  const m = floodMetrics(pt, grid(() => 0), grid((x) => 70 + x));
  assert.equal(m.drainSource, 'dem');
  assert.match(m.drainBasis, /no mapped water/);
  assert.match(m.drainBasis, /percentile|DEM/i);
  // Pin elev ≈ 70 (3×3 median); 5th-pct of cells beyond 150 m is above the absolute min (60 at the western edge).
  assert.ok(m.hand != null && m.hand < 10, `expected hand < 10 from percentile drain, got ${m.hand}`);
  assert.ok(m.drainDistanceKm > 0.15, 'drain must be outside drainMinDistM');
  const none = floodMetrics(pt, null, null);
  assert.equal(none.hand, null); assert.equal(none.occurrencePct, null);
});

test('metrics: pin lowest on otherwise flat grid → hand not self-zero fail; gate not fail', () => {
  // Pin cell is a local DEM minimum (old bug: drain at distance 0 → hand = pin − pin = 0 → fail).
  // 3×3 median lifts pin elev; a broad outer basin beyond drainMinDistM pulls the 5th-pct drain down.
  const dem = grid((x, y) => {
    if (x === 0 && y === 0) return 50; // pin is the single lowest pixel near the site
    const r = Math.hypot(x, y);
    if (r >= 3 && r <= 6) return 56; // outer basin beyond 150 m (~333–666 m)
    return 64;
  });
  const m = floodMetrics(pt, grid(() => 0), dem);
  assert.equal(m.drainSource, 'dem');
  assert.ok(m.hand > 0, `expected positive HAND after 3×3 median vs outer basin, got ${m.hand}`);
  assert.ok(m.drainDistanceKm > 0.15);
  assert.notEqual(floodGate({ ...m, occurrencePct: 0, maxOccurrence500m: 0 }).status, 'fail');
});

test('gate: pass, review and fail thresholds', () => {
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 8, drainSource: 'water' }).status, 'pass');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 8 }).ok, true);
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 4.7, drainSource: 'water' }).status, 'review');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 30, hand: 8 }).status, 'review');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 30, hand: 8 }).ok, null);
  assert.equal(floodGate({ occurrencePct: 15, maxOccurrence500m: 15, hand: 8 }).status, 'fail');
  // Water-based HAND below fail → still fail
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1.5, drainSource: 'water' }).ok, false);
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1.5, drainSource: 'water' }).status, 'fail');
});

test('gate: DEM-only HAND 1 m → review, never fail', () => {
  const g = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1, drainSource: 'dem', drainBasis: '5th-percentile DEM elevation within 2 km beyond 150 m (no mapped water)' });
  assert.equal(g.status, 'review');
  assert.equal(g.ok, null);
  assert.match(g.text, /DEM-only drainage; confirm on site/);
});

test('gate: water-based HAND 1.5 m → still fail', () => {
  const g = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1.5, drainSource: 'water', drainBasis: 'lowest mapped-water cell' });
  assert.equal(g.status, 'fail');
  assert.equal(g.ok, false);
});

test('gate: old snapshot without drainSource, "no mapped water" basis, hand 0 → review', () => {
  const g = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 0, drainBasis: 'lowest DEM cell within 2 km (no mapped water)' });
  assert.equal(g.status, 'review');
  assert.equal(g.ok, null);
  assert.match(g.text, /DEM-only drainage; confirm on site/);
});

test('gate: unknown or partial data is pending, never pass', () => {
  for (const F of [null, { error: 'down' }, { occurrencePct: 0, maxOccurrence500m: 0, hand: null }, { occurrencePct: null, hand: 9 }]) {
    const g = floodGate(F); assert.equal(g.status, 'pending'); assert.equal(g.ok, null); assert.match(g.text, /Flood check pending/);
  }
  assert.equal(floodGate({ occurrencePct: null, hand: 1, drainSource: 'water' }).status, 'fail');
});

test('gate: a field check overrides review and fail, and both values are shown', () => {
  const g = floodGate({ occurrencePct: 30, maxOccurrence500m: 40, hand: 1, drainSource: 'water' }, 'pass');
  assert.equal(g.ok, true); assert.equal(g.status, 'pass');
  assert.match(g.text, /field check pass \(screen fail/);
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 9 }, 'fail').ok, false);
});

test('score: fail becomes a critical constraint, review a material one, and the score is unchanged', () => {
  const pass = siteScore({ ...base, flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 9, drainSource: 'water' } });
  const review = { ...base, flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 3, drainSource: 'dem' } }, fail = { ...base, flood: { occurrencePct: 50, maxOccurrence500m: 50, hand: 1, drainSource: 'water' } };
  assert.equal(siteScore(review).score, pass.score); assert.equal(siteScore(fail).score, pass.score);
  assert.ok(constraints(siteScore(review), review).some(c => c.kind === 'flood' && c.severity === 'material'));
  assert.ok(decide(siteScore(fail), fail).constraints.some(c => c.severity === 'critical' && /Flood/.test(c.text)));
  assert.equal(gateOf({ occurrencePct: 50, maxOccurrence500m: 50, hand: 1, drainSource: 'water' }, 'pass').ok, true);
});

test('cache key changes with the method version', () => {
  assert.equal(FLOOD_METHOD, 'hand-v2');
  assert.equal(floodCacheKey(pt), '80.0000,17.0000:hand-v2');
  assert.notEqual(floodCacheKey(pt, 'hand-v1'), floodCacheKey(pt, 'hand-v2'));
  assert.equal(_test.method, 'hand-v2');
  assert.match(_test.cacheKey(pt), /hand-v2/);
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
