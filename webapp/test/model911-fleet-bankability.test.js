/**
 * Model 9.1.1 — fleet capex in total build + bankability.fixes[] for bad-year cover.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { evaluateSite } from '../src/assessment.js';
import { economics } from '../src/engine.js';
import { investmentCase } from '../src/cashflow.js';
import { inputsForRoute } from '../src/logistics/route-costs.js';
import { MODEL_85_VERSION, DEFAULT_SCORING_MODEL } from '../src/config/scoring-mode.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData } from '../src/gw-category.js';
import { loadFixture } from './golden/load-fixture.js';

const SS = JSON.parse(fs.readFileSync(new URL('../../data/substations_ap_tg.geojson', import.meta.url)));
const GW = JSON.parse(fs.readFileSync(new URL('../../data/gw_category_ap_tg.json', import.meta.url)));
const M = JSON.parse(fs.readFileSync(new URL('../../data/mandals_ap_tg.geojson', import.meta.url)));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, M);

function pinA() {
  const fix = loadFixture('A');
  return evaluateSite(
    { tpd: 15, scoringModel: '9.1.1', pinLandClass: fix.live.landcoverAtPin?.class },
    fix.live,
    fix.analysis,
  );
}

test('9.1.1 model version', () => {
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(DEFAULT_SCORING_MODEL, '9.3.1');
});

test('9.1.1 total build includes route-engine fleet; trunk has zero fleet', () => {
  const A = pinA();
  const I = A.basisInputs;
  assert.ok(I.routeCost, 'selected route has routeCost');
  const fleet = I.routeCost.cascadeCapexCr || 0;
  const pipe = I.routeCost.pipelineCapexCr || 0;
  assert.ok(fleet > 0, `blend fleet capex ${fleet}`);
  assert.ok(Math.abs((A.basisEconomics.cascadeFleetCapexCr || 0) - fleet) < 1e-6);
  assert.ok(Math.abs((A.basisEconomics.pipelineCapexCr || 0) - pipe) < 1e-6);

  const trunkI = inputsForRoute(I, 'trunk', { analysis: I.analysis, stations: I.cascadeStations });
  const trunkE = economics(trunkI, { computeBreakEven: false });
  assert.equal(trunkE.cascadeFleetCapexCr, 0);

  const casI = inputsForRoute(I, 'cascade', { analysis: I.analysis, stations: I.cascadeStations });
  const casE = economics(casI, { computeBreakEven: false });
  assert.ok(casE.cascadeFleetCapexCr > 0, 'cascade-only includes fleet');

  // Generic fill must not stack on top of engine fleet.
  const withFill = economics({
    ...I,
    cascadeFillCapexCr: 2,
    manualOverrides: { ...I.manualOverrides, cascadeFillCapexCr: true },
  }, { computeBreakEven: false });
  assert.ok(Math.abs(withFill.fundedCapitalCr - A.basisEconomics.fundedCapitalCr) < 1e-6,
    'generic cascadeFillCapexCr ignored when routeCost is present');
});

test('9.1.1 Pin A bankability.fixes[] when bad-year cover fails', () => {
  const A = pinA();
  const V = A.investment;
  assert.ok(V?.ok);
  assert.ok(V.badYearDebtCover < 1.0, `expected fail, got ${V.badYearDebtCover}`);
  assert.ok(Array.isArray(V.fixes) && V.fixes.length >= 3, JSON.stringify(V.fixes));
  assert.ok(V.bankability?.fixes?.length === V.fixes.length);
  const byId = Object.fromEntries(V.fixes.map(f => [f.id, f]));
  for (const id of ['extra_equity', 'loan_tenor', 'debt_service_reserve', 'bad_year_margin']) {
    assert.ok(byId[id], `missing ${id}`);
    assert.ok(Number.isFinite(byId[id].value) && byId[id].value > 0, id);
    assert.ok(byId[id].unit);
    assert.ok(byId[id].label);
  }
  assert.equal(byId.extra_equity.unit, 'Rs cr');
  assert.equal(byId.loan_tenor.unit, 'years');
  assert.equal(byId.debt_service_reserve.unit, 'months');
  assert.equal(byId.bad_year_margin.unit, 'Rs/kg');
  console.log('PIN_A_911_FIXES\t' + JSON.stringify(V.fixes));
  console.log(`PIN_A_911_BUILD\tfunded=${A.basisEconomics.fundedCapitalCr?.toFixed(2)}\tfleet=${A.basisEconomics.cascadeFleetCapexCr?.toFixed(2)}\tpipe=${A.basisEconomics.pipelineCapexCr?.toFixed(2)}\tbadCover=${V.badYearDebtCover?.toFixed(3)}`);
});

test('9.1.1 passing bad-year cover yields empty fixes', () => {
  const A = pinA();
  // Force a short, high-equity loan so bad-year cover clears.
  const V = investmentCase({
    ...A.basisInputs,
    debtSharePct: 20,
    loanYears: 15,
    manualOverrides: { ...A.basisInputs.manualOverrides, debtSharePct: true, loanYears: true },
  });
  assert.ok(V.ok);
  if (V.badYearDebtCover >= 1.0) {
    assert.deepEqual(V.fixes, []);
    assert.deepEqual(V.bankability.fixes, []);
  } else {
    // If still failing, fixes must still be well-formed.
    assert.ok(V.fixes.length >= 1);
  }
});
