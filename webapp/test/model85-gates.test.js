import test from 'node:test';
import assert from 'node:assert/strict';
import { landUseGate, roadAccessGate, autoFloodPlatform, nearestAllWeatherKm } from '../src/site-gates.js';
import { floodGate, siteScore } from '../src/sitescore.js';
import { evaluateSite } from '../src/assessment.js';
import { FLOOD_MITIGATION } from '../src/config/model-config.js';

test('land-use gate: water/forest fail; built-up review; cropland pass', () => {
  assert.equal(landUseGate({ pinLandClass: 80 }).status, 'fail');
  assert.equal(landUseGate({ pinLandClass: 10 }).status, 'fail');
  assert.equal(landUseGate({ pinLandClass: 90 }).status, 'fail');
  assert.equal(landUseGate({ pinLandClass: 50 }).status, 'pending');
  assert.equal(landUseGate({ pinLandClass: 50 }, null, undefined, { km: 0.6, basis: 'open_buildings' }).status, 'review');
  assert.equal(landUseGate({ pinLandClass: 40 }).status, 'pass');
  assert.equal(landUseGate({}).status, 'pending');
});

test('road-access gate: beyond 2 km is review; within is pass', () => {
  assert.equal(roadAccessGate({ roadAccessKm: 0.5 }).status, 'pass');
  assert.equal(roadAccessGate({ roadAccessKm: 3.2 }).status, 'review');
  assert.equal(nearestAllWeatherKm({ roads: [{ d: 1.1, class: 'primary' }, { d: 4, class: 'track' }] }), 1.1);
  assert.equal(roadAccessGate({}, { roads: [{ d: 2.5, class: 'secondary' }] }).status, 'review');
});

test('auto platform on flood review; removed when HFL safe', () => {
  const review = { status: 'review', ok: null };
  const on = autoFloodPlatform({ hflSafe: false }, review);
  assert.equal(on.floodMitigation, true);
  assert.equal(on.auto, true);
  assert.ok(on.floodMitigationCapexCr > 0);
  const expected = (FLOOD_MITIGATION.platformRaiseM * FLOOD_MITIGATION.plantFootprintAcres * FLOOD_MITIGATION.fillLakhPerAcreMetre) / 100;
  assert.equal(on.floodMitigationCapexCr, expected);
  const off = autoFloodPlatform({ hflSafe: true }, review);
  assert.equal(off.floodMitigation, false);
  assert.equal(off.floodMitigationCapexCr, 0);
});

test('siteScore includes landUse and roadAccess gates', () => {
  const S = siteScore({
    estimates: { procurement: { selected: { coverage: 2, deliveredPerT: 1000, radius: 25, criteria: { land: 0.8, affordability: 0.5 }, averageRoadKm: 10, yieldT: 140, observed: true } }, feedstock: { napierFraction: 1, unresolvedShare: 0, value: 0.6, low: 0.4, high: 0.8, others: [] }, water: { value: 0.7, low: 0.5, high: 0.9, status: 'modelled', factors: [] }, groundwater: { n: 3 }, power: { lead: { d: 2, name: 'SS', voltageKv: 33 }, status: 'modelled' }, coverage: { land: true }, inputs: { cascadePlan: { weightedKm: 30, outletsUsed: 4, shortfallPct: 0 }, landCapexCr: 2 } },
    analysis: { tapoff: { d: 1, f: { properties: { status: 'planned' } } }, cgs: { d: 40 }, tapCluster: { plants: 1, tpd: 12 }, ga: { residual_tpd: 20 } },
    scoringModel: '8.5', tpd: 15, economics: { marginKg: 20, downsideMargin: 5, complete: false, costs: { feedstock: 28, power: 12 }, annualKg: 4e6, digestate: { fomNetAnnual: 3e7 } },
    routes: [{ mode: 'interim', marginKg: 20, downsideMargin: 5, feedKg: 28, powerKg: 12, deliveryGrossKg: 1, deliveryKg: -1, creditKg: 2 }],
    deliveryMode: 'interim', priceKg: 98, pinLandClass: 40, roadAccessKm: 0.8, flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    evidence: {},
  });
  const kinds = S.gates.map(g => g.kind);
  assert.ok(kinds.includes('landUse'));
  assert.ok(kinds.includes('roadAccess'));
  assert.ok(kinds.includes('flood'));
  assert.equal(S.gates.find(g => g.kind === 'landUse').status, 'pass');
  assert.equal(S.gates.find(g => g.kind === 'roadAccess').status, 'pass');
});

test('evaluateSite auto-applies flood platform when flood is review', () => {
  const wells = Array.from({ length: 8 }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
    latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
  }));
  const live = {
    place: { state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])), grid: null },
    gw: { stations: wells, category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 1.5, drainDistanceKm: 0.5, drainSource: 'water' },
    osm: { roads: [{ d: 0.4, class: 'primary' }], lines: [], substations: [] },
  };
  const an = {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4, mother: { d: 15 },
    ga: { code: '5.06', residual_tpd: 27 }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, an, null, {});
  assert.equal(A.inputs.floodMitigation, true);
  assert.ok(A.inputs.floodMitigationCapexCr > 0);
  assert.equal(A.autoFloodPlatform.auto, true);
  const B = evaluateSite({ tpd: 15, scoringModel: '8.5', hflSafe: true }, live, an, null, {});
  assert.equal(B.inputs.floodMitigation, false);
});
