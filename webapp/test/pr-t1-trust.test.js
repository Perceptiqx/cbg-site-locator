/**
 * PR T1 — trust: snapshot parity, setback, city centres, coverage.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData, gwCategoryAt } from '../src/gw-category.js';
import { feasibilityVerdict } from '../src/sitescore.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { hardGateBlocksScore } from '../src/sitescore.js';
import { decisionHTML } from '../src/ui/screens.js';
import { engineSourceGaps, ENGINE_SOURCES } from '../src/lib/source-trust.js';
import { habitationDistance, setbackGate } from '../src/habitation.js';
import { loadOpenBuildingsNear, resetOpenBuildingsTileCache } from '../src/open-buildings-tiles.js';
import { coverageRejectReason } from '../src/lib/aptg-coverage.js';
import { loadFixture, listFixtureIds } from './golden/load-fixture.js';
import { setCropMixData } from '../src/crop-mix.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const PINS = JSON.parse(fs.readFileSync(path.join(HERE, '../tests/golden/pins.json'), 'utf8')).pins;
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

const CORE = JSON.parse(fs.readFileSync(path.join(HERE, '../public/data/crop_mix/core.json'), 'utf8'));
const GUNTUR_ROWS = JSON.parse(fs.readFileSync(path.join(HERE, '../public/data/crop_mix/districts/ap_guntur.json'), 'utf8'));
setCropMixData({ ...CORE, rows: GUNTUR_ROWS.rows });

function evalFixture(id) {
  const fix = loadFixture(id);
  const live = { ...fix.live };
  const cat = gwCategoryAt(fix.lon, fix.lat, { live: live.gw?.category || null });
  if (cat) live.gw = { ...(live.gw || {}), category: cat };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class },
    live,
    fix.analysis,
    null,
    {},
  );
  return { A, live, fix };
}

test('outside AP/TG rejected quickly', () => {
  assert.match(coverageRejectReason(72.8777, 19.0760), /Outside coverage/);
  assert.equal(coverageRejectReason(80.25, 16.88), null);
});

test('open buildings load for Guntur centre (fixture + tiles)', async () => {
  resetOpenBuildingsTileCache();
  const pt = [80.4365, 16.3067];
  const fix = loadFixture('Guntur_centre', { attachNapier: false });
  const { buildings: tiled } = await loadOpenBuildingsNear(pt);
  const buildings = (fix.live.openBuildings?.length ? fix.live.openBuildings : tiled);
  assert.ok(buildings.length > 0, 'expected buildings near Guntur centre');
  const H = habitationDistance(pt, { openBuildings: buildings, buildings: { openBuildings: buildings } });
  assert.ok(H.km != null && H.km < 0.3, `dwelling ${H.km} km`);
  const g = setbackGate(H, undefined, null);
  assert.equal(g.status, 'fail');
});

test('city centre pins never read Strong when setback pending or failing', () => {
  const centres = [
    { name: 'Vijayawada', pt: [80.6480, 16.5062] },
    { name: 'Guntur', pt: [80.4365, 16.3067] },
    { name: 'Warangal', pt: [79.5941, 17.9784] },
    { name: 'Tirupati', pt: [79.4192, 13.6288] },
  ];
  for (const { name, pt } of centres) {
    const live = {
      place: { state: name === 'Warangal' ? 'Telangana' : 'Andhra Pradesh' },
      land: {}, osm: { roads: [] }, napierGrid: {}, gwCategory: { category: 'Safe' },
      gwWellsSnap: { fromSnapshot: true, stations: [] }, buildings: { ready: false },
    };
    const A = evaluateSite({ tpd: 15, scoringModel: '9.3.1' }, live, { pt }, null, {});
    const FV = feasibilityVerdict(A.score, A.inputs);
    assert.notEqual(FV.outcome, 'Strong', `${name} Strong`);
    assert.match(FV.outcome || '', /Not yet verified:|Not feasible/i, `${name} outcome`);
    const vm = analysisViewModel(A, { place: live.place, scoreReady: true, moneyFinal: true });
    const html = decisionHTML(vm, A);
    assert.doesNotMatch(html, /Site · Strong/i, `${name} chip`);
    assert.match(html, /Not yet verified:|Not feasible/i, `${name} decision html`);
  }
});

test('live-parity: golden pins match Node evaluateSite with fixtures', () => {
  const expect = { A: { score: 87 }, Kolleru: { score: 63 }, Kondapalli: { score: 90 } };
  for (const id of ['A', 'Guntur_centre', 'Kolleru', 'Kondapalli']) {
    const { A } = evalFixture(id);
    assert.ok(Number.isFinite(A.score?.score), `${id} score`);
    if (id === 'Guntur_centre') {
      assert.notEqual(A.decision?.feasibility?.outcome, 'Strong');
    }
    if (expect[id]?.score != null) assert.equal(A.score.score, expect[id].score, `${id} score parity`);
    assert.ok(A.decision?.feasibility?.outcome || A.decision?.title, `${id} verdict`);
    assert.ok(A.basisEconomics?.marginKg != null, `${id} margin`);
    const vm = analysisViewModel(A, { scoreReady: true, moneyFinal: true });
    if (hardGateBlocksScore(A.score?.gates)) {
      assert.equal(vm.decision.score, null, `${id} vm hides score while hard gate pending/fail`);
    } else {
      assert.equal(vm.decision.score, A.score.score, `${id} vm display score`);
    }
  }
});

test('kill-switch: each live source settles when marked unavailable', () => {
  for (const s of ENGINE_SOURCES) {
    const live = { err: { [s.errKey]: 'disabled for test' } };
    const gaps = engineSourceGaps(live);
    assert.ok(!gaps.includes(s.label), `${s.key} gap when killed`);
  }
});

test('before table: golden pin score snapshot', () => {
  const rows = [];
  for (const p of PINS) {
    const { A } = evalFixture(p.id);
    const C = A.basisEconomics || A.economics;
    const IC = A.investmentCase || {};
    const V = A.investment || {};
    rows.push({
      id: p.id,
      score: A.score?.score,
      verdict: A.decision?.feasibility?.outcome || A.decision?.investigate || A.decision?.title,
      margin: C?.marginKg,
      baseCover: V.baseDebtCover ?? V.scenarios?.base?.minDscr,
      badCover: V.badYearDebtCover ?? V.scenarios?.downside?.minDscrPostRamp,
    });
  }
  assert.equal(rows.length, 16);
  // Pin A must remain in feasible band when fixtures + snapshots replay
  const a = rows.find(r => r.id === 'A');
  assert.equal(a.score, 87, 'Pin A golden score');
  assert.ok(rows.every(r => r.badCover != null && Number.isFinite(r.badCover)), 'bad-year cover for all pins');
});

test('crop mix district file loads', () => {
  assert.ok(GUNTUR_ROWS.rows?.length > 10);
});