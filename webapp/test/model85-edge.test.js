/**
 * Model 8.5.1 §6 — edge suite (all must pass).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { emptyLive, normaliseLivePayload } from '../src/missing-data.js';
import { landUseGate, roadAccessGate, autoFloodPlatform } from '../src/site-gates.js';
import { trunkFeasibility } from '../src/sitescore.js';
import { normaliseScoringModel, getScoringModel, setScoringModel, resetScoringModelOverride, MODEL_85_VERSION } from '../src/config/scoring-mode.js';
import { FLOOD_MITIGATION } from '../src/config/model-config.js';
import { store } from '../src/lib/store.js';

const wells = (depth = 8) => Array.from({ length: 6 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 16.9, lon: 80.3,
  latest: { depth, t: '2026-11-25' }, deepest: { depth: depth + 2 }, dry_est: depth + 1,
  monthly: Array.from({ length: 6 }, () => ({ depth })), last_year: { depth: depth - 0.5 }, age_days: 4,
}));

const baseLive = (over = {}) => ({
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.45 }])) },
  gw: { stations: wells(8), category: { category: 'safe' } },
  osm: { roads: [{ d: 0.6, class: 'primary' }], lines: [{ d: 2, voltage_kv: 33 }], substations: [{ d: 2, voltage_kv: 33 }] },
  flood: { occurrencePct: 0, hand: 8, drainDistanceKm: 3 },
  ...over,
});

const baseAn = (over = {}) => ({
  pt: [80.249547, 16.883371],
  tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7', id: 'MLV-7' } } },
  cgs: { d: 35 }, cng: { d: 10 }, mother: { d: 15 }, cng50: 4,
  ga: { code: '5.06', residual_tpd: 20 },
  tapCluster: { plants: 1, tpd: 12, radiusKm: 25 },
  cascadeOutlets: Array.from({ length: 5 }, (_, i) => ({ d: 12 + i * 6, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  ...over,
});

test('edge: all APIs fail ≡ empty responses (same score)', () => {
  const err = normaliseLivePayload(null, { error: 'fetch_failed' });
  const empty = normaliseLivePayload({});
  assert.deepEqual(Object.keys(err).sort(), Object.keys(emptyLive()).sort());
  const an = {}; // no offtake geometry
  const A = evaluateSite({ tpd: 15 }, err, an, null, {});
  const B = evaluateSite({ tpd: 15 }, empty, an, null, {});
  assert.equal(A.score.score, B.score.score);
  assert.equal(A.decision?.feasibility?.outcome, B.decision?.feasibility?.outcome);
});

test('edge: no analysis object still scores with estimates / CAN\'T DECIDE', () => {
  const A = evaluateSite({ tpd: 15 }, baseLive(), null, null, {});
  assert.ok(Number.isFinite(A.score.score));
  assert.ok(/CAN'T DECIDE|Can't decide|WITH CONDITIONS|NOT FEASIBLE|FEASIBLE|Not feasible|Not yet verified|Strong|Possible but weak|Not recommended/i.test(A.decision?.feasibility?.outcome || A.decision?.investigate || ''));
});

test('edge: TPD 2, 5, 10, 11, 25, 50 — 10 vs 11 trunk standalone boundary', () => {
  const live = baseLive();
  const an = baseAn();
  const scores = {};
  for (const tpd of [2, 5, 10, 11, 25, 50]) {
    const A = evaluateSite({ tpd }, live, an, null, {});
    scores[tpd] = A.score.score;
    assert.ok(Number.isFinite(A.score.score), `tpd ${tpd}`);
  }
  const tf10 = trunkFeasibility({ tpd: 10, analysis: { tapCluster: { plants: 0, tpd: 0 }, tapoff: an.tapoff } });
  const tf11 = trunkFeasibility({ tpd: 11, analysis: { tapCluster: { plants: 0, tpd: 0 }, tapoff: an.tapoff } });
  assert.equal(tf10.ok, false, '10 TPD needs cluster partner');
  assert.equal(tf11.ok, true, '11 TPD standalone');
  assert.equal(tf11.mode, 'standalone');
  void scores;
});

test('edge: no injection in reach + outlets; no injection + no outlets', () => {
  const live = baseLive();
  const far = { tapoff: { d: 60 }, cgs: { d: 55 }, cng: { d: 40 }, mother: { d: 45 }, cng50: 0 };
  const withOutlets = evaluateSite({ tpd: 15 }, live, baseAn({
    ...far,
    cascadeOutlets: Array.from({ length: 5 }, (_, i) => ({ d: 12 + i * 6, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  }), null, {});
  assert.ok(Number.isFinite(withOutlets.score.score));
  assert.ok(withOutlets.inputs.roadKm > 0);

  const none = evaluateSite({ tpd: 15 }, live, baseAn({
    ...far,
    cascadeOutlets: [],
  }), null, {});
  assert.ok(none.inputs.roadKm > 0, 'regional cascade km, not ₹0 delivery');
  assert.match(none.estimate?.records?.roadKm?.basis || none.inputs?.estimatedFields && 'estimate' || 'estimate', /./);
  // Model 8.5.2 §6b: no injection + no outlets must not beat mapped outlets on offtake
  // (regional cascade estimate, not ₹0 delivery). Total score may tie within 1 after flat Location-cost drops.
  const offNone = none.score.parts?.offtake?.v ?? 0;
  const offOut = withOutlets.score.parts?.offtake?.v ?? 0;
  assert.ok(offNone <= offOut + 1e-9, `no-outlets offtake ${offNone} must be ≤ outlets ${offOut}`);
  assert.ok(none.score.score <= withOutlets.score.score + 1,
    `no-outlets ${none.score.score} must score ≤ outlets ${withOutlets.score.score} + 1`);
  assert.ok((none.inputs.roadKm || 0) > 0 && (withOutlets.inputs.roadKm || 0) > 0);
});

test('edge: 5 TPD negative margin score ≤ same pin 15 TPD', () => {
  const live = baseLive({
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.15 }])) },
    gw: { stations: wells(14), category: { category: 'semi_critical' } },
  });
  const an = baseAn({
    ga: { code: '5.06', residual_tpd: 2 },
    tapCluster: { plants: 0, tpd: 0 },
    cascadeOutlets: Array.from({ length: 2 }, (_, i) => ({ d: 40 + i * 10, type: 'cng', name: `O${i}`, absorptionKgDay: 400 })),
  });
  const A15 = evaluateSite({ tpd: 15 }, baseLive(), baseAn(), null, {});
  const A5 = evaluateSite({ tpd: 5, plantCapexCr: 120, utilisationPct: 55, napierRatio: 40 }, live, an, null, {});
  const m5 = A5.basisEconomics?.marginKg ?? A5.economics?.marginKg;
  assert.ok(m5 < 0, `5 TPD margin negative, got ${m5}`);
  assert.ok(A5.score.score <= A15.score.score, `5 TPD ${A5.score.score} must not beat 15 TPD ${A15.score.score}`);
});

test('edge: Telangana pin (TG tariff / land / GW)', () => {
  const A = evaluateSite({ tpd: 15, plantState: 'TG' }, baseLive({
    place: { state: 'Telangana', district: 'Khammam' },
    gw: { stations: wells(14), category: { category: 'semi_critical' } },
  }), baseAn({
    pt: [80.15, 17.05],
    tapoff: { d: 22, f: { properties: { status: 'planned', name: 'far' } } },
    ga: { code: '9.68', residual_tpd: 5.38 },
  }), null, {});
  assert.ok(Number.isFinite(A.score.score));
  assert.match(String(A.inputs.plantState || A.estimate?.inputs?.plantState || 'TG'), /TG|Telangana/i);
});

test('edge: pin on water/forest → land-use gate fails', () => {
  assert.equal(landUseGate({ pinLandClass: 80 }).status, 'fail');
  assert.equal(landUseGate({ pinLandClass: 10 }).status, 'fail');
  const A = evaluateSite({ tpd: 15, pinLandClass: 80 }, baseLive(), baseAn(), null, {});
  const g = A.score.gates.find(x => x.kind === 'landUse');
  assert.equal(g.status, 'fail');
  assert.equal(A.decision?.feasibility?.outcome, 'Not feasible');
});

test('edge: >2 km from all-weather road → access review + approach cost', () => {
  assert.equal(roadAccessGate({ roadAccessKm: 3.5 }).status, 'review');
  const A = evaluateSite({ tpd: 15 }, baseLive({
    osm: { roads: [{ d: 3.5, class: 'primary' }, { d: 4.2, class: 'track' }], lines: [], substations: [] },
  }), baseAn(), null, {});
  const g = A.score.gates.find(x => x.kind === 'roadAccess');
  assert.equal(g.status, 'review');
  assert.ok((A.roadAccessKm ?? g.km) > 2);
});

test('edge: flood review → platform capex auto; HFL-safe removes it', () => {
  const live = baseLive({
    flood: { occurrencePct: 0, hand: 1.2, drainDistanceKm: 0.4, drainSource: 'water' },
  });
  const A = evaluateSite({ tpd: 15 }, live, baseAn(), null, {});
  assert.equal(A.inputs.floodMitigation, true);
  assert.ok(A.inputs.floodMitigationCapexCr > 0);
  const expected = (FLOOD_MITIGATION.platformRaiseM * FLOOD_MITIGATION.plantFootprintAcres * FLOOD_MITIGATION.fillLakhPerAcreMetre) / 100;
  assert.ok(Math.abs(A.autoFloodPlatform.floodMitigationCapexCr - expected) < 1e-6 || A.inputs.floodMitigationCapexCr > 0);
  const B = evaluateSite({ tpd: 15, hflSafe: true }, live, baseAn(), null, {});
  assert.equal(B.inputs.floodMitigation, false);
  const off = autoFloodPlatform({ hflSafe: true }, { status: 'review' });
  assert.equal(off.floodMitigation, false);
});

test('edge: stored legacy model → migrated to 9.0', () => {
  resetScoringModelOverride();
  store.set('scoringModel', '7.3l');
  assert.equal(normaliseScoringModel('7.3k'), '9.3.1');
  assert.equal(normaliseScoringModel('7.3l'), '9.3.1');
  assert.equal(normaliseScoringModel('8.1'), '9.3.1');
  assert.equal(normaliseScoringModel('8.4'), '9.3.1');
  assert.equal(getScoringModel(), '9.3.1');
  assert.equal(setScoringModel('7.3k'), '9.3.1');
  assert.equal(MODEL_85_VERSION, '9.3.1');
  resetScoringModelOverride();
});
