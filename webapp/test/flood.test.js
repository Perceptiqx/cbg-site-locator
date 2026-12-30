import test from 'node:test';
import assert from 'node:assert/strict';
import { floodMetrics, demTileUrl, GET, _test, FLOOD_METHOD, floodCacheKey } from '../api/_lib/flood.js';
import { floodGate, siteScore, decide, constraints } from '../src/sitescore.js';
import { evaluateSite } from '../src/assessment.js';
import { FLOOD_GATE, FLOOD_MITIGATION } from '../src/config/model-config.js';
import { observedFloodAt, pointInRing } from '../src/observed-flood.js';
import { economics, normaliseInputs } from '../src/engine.js';
import OBSERVED from '../public/data/observed_floods.json' with { type: 'json' };

const G = FLOOD_GATE;
// 21 × 21 grid at ~111 m cells centred on the pin.
const pt = [80, 17], res = 0.001;
const grid = f => { const W = 21, data = []; for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) data.push(f(x - 10, y - 10)); return { w: pt[0] - 10.5 * res, n: pt[1] + 10.5 * res, res, resY: res, W, H: W, data }; };
const base = { analysis: { score: 80 }, tpd: 15, needAcres: 1000, napierAble25: 5000, waterM3Day: 150, waterSupplyM3Day: 150, powerOptions: [{ d: 1, voltageKv: 11, suitable: true }], evidence: {} };
const gateOf = (flood, field) => siteScore({ ...base, flood, evidence: field ? { flood: field } : {} }).gates.find(g => g.kind === 'flood');

test('flood constants come from the library', () => {
  assert.deepEqual([G.occurrenceFailPct, G.handFailM, G.handReviewM, G.bufferM, G.drainMinDistM, G.drainDemPercentile], [10, 2, 5, 500, 150, 5]);
  assert.equal(G.waterHandFailKm, 1);
  assert.equal(G.waterHandReviewKm, 2);
  assert.equal(G.observedBufferM, 500);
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
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 8, drainSource: 'water', drainDistanceKm: 1.2 }).status, 'pass');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 8 }).ok, true);
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 4.7, drainSource: 'water', drainDistanceKm: 1.2 }).status, 'review');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 30, hand: 8 }).status, 'review');
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 30, hand: 8 }).ok, null);
  assert.equal(floodGate({ occurrencePct: 15, maxOccurrence500m: 15, hand: 8 }).status, 'fail');
  // Water-based HAND below fail with unknown/near drain → fail; at 1.78 km → review (Phase 5)
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1.5, drainSource: 'water' }).ok, false);
  assert.equal(floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1.5, drainSource: 'water' }).status, 'fail');
});

test('gate: DEM-only HAND 1 m → review, never fail', () => {
  const g = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1, drainSource: 'dem', drainBasis: '5th-percentile DEM elevation within 2 km beyond 150 m (no mapped water)' });
  assert.equal(g.status, 'review');
  assert.equal(g.ok, null);
  assert.match(g.text, /DEM-only drainage; confirm on site/);
});

test('gate: water-based HAND 1.5 m near drain → fail; at 1.78 km → review', () => {
  const near = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 1.5, drainSource: 'water', drainDistanceKm: 0.8, drainBasis: 'lowest mapped-water cell' });
  assert.equal(near.status, 'fail');
  assert.equal(near.ok, false);
  const far = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 0.1, drainSource: 'water', drainDistanceKm: 1.78, drainBasis: 'lowest mapped-water cell' });
  assert.equal(far.status, 'review');
  assert.equal(far.ok, null);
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
  assert.equal(FLOOD_METHOD, 'hand-v3');
  assert.equal(floodCacheKey(pt), '80.00000,17.00000:hand-v3');
  assert.notEqual(floodCacheKey(pt, 'hand-v2'), floodCacheKey(pt, 'hand-v3'));
  assert.equal(_test.method, 'hand-v3');
  assert.match(_test.cacheKey(pt), /hand-v3/);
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

test('Phase 5 / 8.4: estimated observed-hit is review; official hit fails; nearby unverified is review', () => {
  const estimated = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 9, drainSource: 'water', drainDistanceKm: 1.5, observedFlood: { hit: true, officialHit: false, events: ['munneru-2023'], nearestM: 0, features: [{ id: 'munneru-2023', inside: true, official: false }] } });
  assert.equal(estimated.status, 'review');
  assert.match(estimated.text, /Reported flooding nearby \(unverified\)/i);
  const official = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 9, drainSource: 'water', drainDistanceKm: 1.5, observedFlood: { hit: true, officialHit: true, events: ['official-2024'], nearestM: 0, features: [{ id: 'official-2024', inside: true, official: true, precision: 'official', sourceMapId: 'map-1' }] } });
  assert.equal(official.status, 'fail');
  assert.match(official.text, /official observed flood/i);
  const near = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 9, drainSource: 'water', drainDistanceKm: 1.5, observedFlood: { hit: false, events: ['nrsc-ap-2024-09'], nearestM: 200, features: [{ id: 'nrsc-ap-2024-09', official: false, nearestM: 200 }] } });
  assert.equal(near.status, 'review');
  assert.match(near.text, /Reported flooding nearby \(unverified\)/i);
});

test('Phase 5: mitigation adds capex and changes fail to review (mitigated)', () => {
  const F = { occurrencePct: 15, maxOccurrence500m: 20, hand: 1, drainSource: 'water', drainDistanceKm: 0.5 };
  assert.equal(floodGate(F).status, 'fail');
  const g = floodGate(F, null, G, { mitigation: true });
  assert.equal(g.status, 'review');
  assert.equal(g.mitigated, true);
  assert.match(g.text, /mitigated/);
  const I = normaliseInputs({ floodMitigation: true, plantCapexCr: 75, landCapexCr: 2, planningEstimate: true, roadKm: 10, cascadePayloadKg: 4000, cascadeCycleHours: 8, truckKmRate: 40, labourLakhYr: 60, maintenanceLakhYr: 100, otherOpexLakhYr: 20, waterPriceM3: 10, powerFixedLakh: 40 });
  assert.ok(I.floodMitigationCapexCr > 0);
  assert.equal(I.floodMitigationCapexCr, FLOOD_MITIGATION.platformRaiseM * FLOOD_MITIGATION.plantFootprintAcres * FLOOD_MITIGATION.fillLakhPerAcreMetre / 100);
  const withMit = economics(I, { computeBreakEven: false });
  const without = economics({ ...I, floodMitigation: false }, { computeBreakEven: false });
  assert.ok(withMit.fundedCapitalCr > without.fundedCapitalCr);
});

test('Phase 5: old snapshot without observedFlood behaves as distance/HAND rules only', () => {
  const g = floodGate({ occurrencePct: 0, maxOccurrence500m: 0, hand: 0.1, drainSource: 'water', drainDistanceKm: 1.78 });
  assert.equal(g.status, 'review');
  assert.equal(g.evidence?.observed, null);
});

test('Phase 5: observed_floods GeoJSON hit-tests the Munneru screening polygon', () => {
  assert.ok(OBSERVED.features.length >= 3);
  const inside = observedFloodAt([80.25, 16.88], OBSERVED);
  assert.equal(inside.hit, true);
  assert.ok(inside.events.includes('munneru-2023'));
  const dry = observedFloodAt([79.5, 17.5], OBSERVED);
  assert.equal(dry.hit, false);
  assert.ok(pointInRing([80.25, 16.88], OBSERVED.features.find(f => f.properties.id === 'munneru-2023').geometry.coordinates[0]));
});
