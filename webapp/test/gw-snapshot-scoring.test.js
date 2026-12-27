import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { groundwaterEstimate } from '../src/estimation.js';
import { evaluateSite } from '../src/assessment.js';
import { siteScore } from '../src/sitescore.js';
import { normalizeGwWellsPack, ageDaysFromLatest, applyDryEstFromSwing } from '../src/lib/gw-snapshot-normalize.js';
import { gwFromSnapshot } from '../src/lib/gw-wells-snapshot.js';
import { loadFixture } from '../test/golden/load-fixture.js';
import { setCropMixData } from '../src/crop-mix.js';

const SNAP_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data/snapshots/gw_wells_ap_tg.json');
const PINS = [
  { name: 'pin-a', lon: 80.222448, lat: 16.875506 },
  { name: 'perf-tz', lon: 79.1123, lat: 17.4312 },
  { name: 'guntur', lon: 80.4365, lat: 16.3067 },
];

test('committed snapshot: no persisted age_days; derived at load', () => {
  const raw = JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8'));
  const withStored = (raw.stations || []).filter((s) => s.age_days != null).length;
  assert.equal(withStored, 0, `expected 0 stored age_days, found ${withStored}`);
  const pack = normalizeGwWellsPack(raw);
  const withLatest = pack.stations.filter((s) => s.latest?.depth != null);
  assert.ok(withLatest.length > 100);
  for (const s of withLatest) {
    assert.ok(s.latest.t, `missing latest.t on ${s.name}`);
    assert.ok(Number.isFinite(s.age_days), `age_days not derived for ${s.name}`);
    assert.ok(s.age_days >= 0 && s.age_days <= 400, `age_days out of range for ${s.name}: ${s.age_days}`);
  }
});

for (const pin of PINS) {
  test(`groundwaterEstimate uses wells at ${pin.name}`, () => {
    const pack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8')));
    const snap = gwFromSnapshot([pin.lon, pin.lat], pack);
    const G = groundwaterEstimate({ stations: snap.stations, category: { category: 'safe' } });
    assert.ok(G.n >= 1, `expected n>=1, got ${G.n}`);
    assert.ok(G.depth < 18, `expected local depth, got ${G.depth}`);
    assert.ok(G.score > 0.75, `expected score >0.75, got ${G.score}`);
  });
}

const siteScoreShell = (groundwaterN) => ({
  estimates: {
    procurement: { selected: { coverage: 2, deliveredPerT: 1000, radius: 25, criteria: { land: 0.8, affordability: 0.5 }, averageRoadKm: 10, yieldT: 140, observed: true } },
    feedstock: { napierFraction: 1, unresolvedShare: 0, value: 0.6, low: 0.4, high: 0.8, others: [] },
    water: { value: 0.7, low: 0.5, high: 0.9, status: 'modelled', factors: [] },
    groundwater: { n: groundwaterN },
    power: { lead: { d: 2, name: 'SS', voltageKv: 33 }, status: 'modelled' },
    coverage: { land: true },
    inputs: { cascadePlan: { weightedKm: 30, outletsUsed: 4, shortfallPct: 0 }, landCapexCr: 2 },
    napierGrid: { scoreInputs: { gridLoaded: true, signUpShare10: 0.05, averageHaulKm: 12, waterAssured: 0.8, competitionShare: 0.1 } },
  },
  analysis: { tapoff: { d: 1, f: { properties: { status: 'planned' } } }, cgs: { d: 40 }, tapCluster: { plants: 1, tpd: 12 }, ga: { residual_tpd: 20 } },
  scoringModel: '9.3.1', tpd: 15,
  economics: { marginKg: 20, downsideMargin: 5, complete: false, costs: { feedstock: 28, power: 12 }, annualKg: 4e6, digestate: { fomNetAnnual: 3e7 } },
  routes: [{ mode: 'interim', marginKg: 20, downsideMargin: 5, feedKg: 28, powerKg: 12, deliveryGrossKg: 1, deliveryKg: -1, creditKg: 2 }],
  deliveryMode: 'interim', priceKg: 98, pinLandClass: 40, roadAccessKm: 0.8, flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
  habitation: { km: 2, basis: 'open_buildings' }, habitationKm: 2, setbackKm: 2,
  evidence: {},
});

test('siteScore: wells in estimates do not trigger noWells25 Strong block', () => {
  const withWells = siteScore(siteScoreShell(6));
  const noWells = siteScore(siteScoreShell(0));
  assert.equal(noWells.blockStrong, true);
  assert.equal(withWells.blockStrong, false);
});

test('evaluateSite: snapshot wells feed estimate.groundwater.n', () => {
  const fix = loadFixture('A');
  const pack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8')));
  const gwSnap = gwFromSnapshot([fix.lon, fix.lat], pack);
  assert.ok(gwSnap.stations.length >= 1);
  setCropMixData({ version: 't', rows: [], contractTargetAcres: 1298, backupSharePct: 20, cropInputs: {} });
  const live = {
    ...fix.live,
    gwWellsSnap: { ...gwSnap, fromSnapshot: true },
    gw: { category: { category: 'safe' }, stations: gwSnap.stations, fromSnapshot: true },
    buildings: { settled: true, ready: true, setback: { km: 2 } },
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '9.3.1' }, live, fix.analysis, null, {});
  assert.ok((A.estimate?.groundwater?.n ?? 0) >= 1);
});

test('evaluateSite: no wells within 25 km blocks Strong (blockStrong)', () => {
  const fix = loadFixture('A');
  setCropMixData({ version: 't', rows: [], contractTargetAcres: 1298, backupSharePct: 20, cropInputs: {} });
  const live = {
    ...fix.live,
    gwWellsSnap: { stations: [], fromSnapshot: true, radius_km: 25 },
    gw: { category: { category: 'safe' }, stations: [] },
    buildings: { settled: true, ready: true, setback: { km: 2 } },
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '9.3.1' }, live, fix.analysis, null, {});
  assert.equal(A.estimate?.groundwater?.n ?? 0, 0);
  assert.equal(A.score?.blockStrong, true);
});

test('siteScore: zero groundwater wells triggers noWells25 Strong block', () => {
  assert.equal(siteScore(siteScoreShell(0)).blockStrong, true);
});

test('applyDryEstFromSwing returns swing metadata', () => {
  const asOfMs = Date.parse('2026-12-26');
  const stations = [
    { d: 5, age_days: 5, latest: { t: '2026-12-20', depth: 5 }, deepest: { depth: 9 }, monthly: [1, 2, 3, 4, 5, 6] },
    { d: 8, age_days: 5, latest: { t: '2026-12-21', depth: 6 }, deepest: { depth: 11 }, monthly: [1, 2, 3, 4, 5, 6] },
  ];
  const { seasonal_swing_m, seasonal_swing_n, stations: out } = applyDryEstFromSwing(stations, asOfMs);
  assert.equal(seasonal_swing_n, 2);
  assert.equal(seasonal_swing_m, 4.5);
  assert.equal(out.length, 2);
});

test('age_days recomputed when file had stale value', () => {
  const s = { name: 't', latest: { t: '2026-12-20', depth: 5 }, age_days: 999 };
  const pack = normalizeGwWellsPack({ stations: [s] });
  const asOfMs = Date.parse(pack.asOf);
  assert.notEqual(pack.stations[0].age_days, 999);
  assert.equal(pack.stations[0].age_days, ageDaysFromLatest('2026-12-20', asOfMs));
});