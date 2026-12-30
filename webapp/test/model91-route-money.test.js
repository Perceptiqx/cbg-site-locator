/**
 * Model 9.1 — one route for score and money.
 * Shared delivery/compression/connection lines; I.route selector; routes[] table.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { economics } from '../src/engine.js';
import { inputsForRoute } from '../src/logistics/route-costs.js';
import { evaluateRoutes } from '../src/logistics/route-engine.js';
import { MODEL_85_VERSION, DEFAULT_SCORING_MODEL } from '../src/config/scoring-mode.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { loadFixture } from './golden/load-fixture.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData } from '../src/gw-category.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

function pinA() {
  const fix = loadFixture('A');
  return evaluateSite(
    { tpd: 15, scoringModel: '9.1.1', pinLandClass: fix.live.landcoverAtPin?.class },
    fix.live,
    fix.analysis,
    null,
    {},
  );
}

test('9.1 version labels', () => {
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(DEFAULT_SCORING_MODEL, '9.3.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.3.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.3.1');
});

test('9.1 economics supports blend route (no trunk fallback)', () => {
  const A = pinA();
  assert.equal(A.selectedRouteId, 'blend-trunk-k9');
  assert.ok(A.basisInputs?.routeCost, 'selected blend must carry routeCost');
  assert.equal(A.basisInputs.routeCost.mode, 'blend');
  assert.ok(A.basisInputs.routeCost.kgDayCascade > 0);
  assert.ok(A.basisInputs.routeCost.kgDayPipeline > 0);
  // Money must not equal pure trunk.
  const trunk = A.routes.find(r => r.id === 'trunk');
  const best = A.routes.find(r => r.chosen);
  assert.ok(best && trunk);
  assert.ok(Math.abs(best.margin - trunk.margin) > 0.2, `blend margin ${best.margin} must differ from trunk ${trunk.margin}`);
});

test('9.1 cascade money differs from trunk money', () => {
  const A = pinA();
  const trunk = A.routes.find(r => r.id === 'trunk');
  const cas = A.routes.find(r => r.id === 'cascade');
  assert.ok(trunk && cas);
  assert.ok(Math.abs(cas.margin - trunk.margin) > 1.0);
  assert.ok(cas.margin > trunk.margin);
});

test('9.1 money margin − route-engine margin is a route-independent constant', () => {
  const A = pinA();
  const rows = A.routes.filter(r => Number.isFinite(r.margin) && Number.isFinite(r.routeEngineMarginKg));
  assert.ok(rows.length >= 3, 'need trunk, cascade and at least one other');
  const deltas = rows.map(r => r.margin - r.routeEngineMarginKg);
  const spread = Math.max(...deltas) - Math.min(...deltas);
  assert.ok(spread < 0.08, `delta spread ${spread} across ${rows.map((r, i) => `${r.id}:${deltas[i].toFixed(3)}`).join(', ')}`);
});

test('9.1 I.route forces score and money onto that route', () => {
  const fix = loadFixture('A');
  const cascade = evaluateSite(
    { tpd: 15, scoringModel: '9.1.1', route: 'cascade', pinLandClass: fix.live.landcoverAtPin?.class },
    fix.live,
    fix.analysis,
    null,
    {},
  );
  assert.equal(cascade.selectedRouteId, 'cascade');
  assert.equal(cascade.basisInputs?.routeCost?.mode, 'cascade');
  const trunk = evaluateSite(
    { tpd: 15, scoringModel: '9.1.1', route: 'trunk', pinLandClass: fix.live.landcoverAtPin?.class },
    fix.live,
    fix.analysis,
    null,
    {},
  );
  assert.equal(trunk.selectedRouteId, 'trunk');
  assert.ok(Math.abs(cascade.economics.marginKg - trunk.economics.marginKg) > 1);
});

test('9.1 evaluateSite routes[] carries required fields', () => {
  const A = pinA();
  assert.ok(Array.isArray(A.routes) && A.routes.length >= 3);
  for (const r of A.routes) {
    assert.ok(r.id && r.label, r.id);
    assert.ok(Number.isFinite(r.kgDayPipeline) || r.kgDayPipeline === 0);
    assert.ok(Number.isFinite(r.kgDayCascade) || r.kgDayCascade === 0);
    assert.ok(Number.isFinite(r.costPts), `${r.id} costPts`);
    assert.ok(Number.isFinite(r.gasPts), `${r.id} gasPts`);
    assert.ok(Number.isFinite(r.siteScore), `${r.id} siteScore`);
    assert.ok(Number.isFinite(r.margin), `${r.id} margin`);
    assert.ok(Number.isFinite(r.badYearMargin), `${r.id} badYearMargin`);
    assert.ok(Number.isFinite(r.surplus), `${r.id} surplus`);
    assert.ok(Number.isFinite(r.totalBuild), `${r.id} totalBuild`);
    assert.ok(Number.isFinite(r.baseLoanCover), `${r.id} baseLoanCover`);
    assert.ok(Number.isFinite(r.badYearLoanCover), `${r.id} badYearLoanCover`);
    assert.ok(Number.isFinite(r.certainty), `${r.id} certainty`);
    assert.ok(Array.isArray(r.flipsIf) && r.flipsIf.length >= 2, `${r.id} flipsIf`);
  }
});

test('9.1 Pin A golden: best = trunk+9 stations; trunk/cascade score & margin', () => {
  const A = pinA();
  const best = A.routes.find(r => r.chosen);
  const trunk = A.routes.find(r => r.id === 'trunk');
  const cas = A.routes.find(r => r.id === 'cascade');
  assert.ok(best);
  assert.equal(best.id, 'blend-trunk-k9');
  assert.equal(best.cascadeStations, 9);
  // Expected: best score 88.2; trunk 87.0 / ₹23.82; cascade 87.2 / ~₹25.7 (±2% score, ±0.2 ₹/kg).
  assert.ok(Math.abs(best.siteScore - 88.2) / 88.2 <= 0.025, `best score ${best.siteScore}`);
  assert.ok(Math.abs(trunk.siteScore - 87.0) / 87.0 <= 0.025, `trunk score ${trunk.siteScore}`);
  assert.ok(Math.abs(cas.siteScore - 87.2) / 87.2 <= 0.025, `cascade score ${cas.siteScore}`);
  assert.ok(Math.abs(trunk.margin - 23.82) <= 0.2, `trunk margin ${trunk.margin}`);
  assert.ok(Math.abs(cas.margin - 25.7) <= 0.25, `cascade margin ${cas.margin}`);
  console.log(`PIN_A_GOLDEN\tbest=${best.id}\tscore=${best.siteScore}\tmargin=${best.margin?.toFixed(2)}`);
  console.log(`PIN_A_GOLDEN\ttrunk score=${trunk.siteScore}\tmargin=${trunk.margin?.toFixed(2)}`);
  console.log(`PIN_A_GOLDEN\tcascade score=${cas.siteScore}\tmargin=${cas.margin?.toFixed(2)}`);
});

test('9.1 shared cost lines: inputsForRoute matches route-engine delivery net', () => {
  const A = pinA();
  for (const id of ['trunk', 'cascade', A.selectedRouteId]) {
    const opt = A.routePlan.options.find(o => o.id === id);
    const RI = inputsForRoute(A.inputs, id, { analysis: A.scoreInputs.analysis });
    assert.ok(RI.routeCost, id);
    const E = economics(RI, { computeBreakEven: false });
    assert.ok(Math.abs(E.costs.delivery - RI.routeCost.deliveryNetKg) < 1e-9, id);
    assert.ok(opt && Number.isFinite(opt.marginKg));
  }
});
