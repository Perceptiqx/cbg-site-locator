/**
 * Prompt C — guarantee card, farmer economics, field CSV, 10 km sign-up scoring weights.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { feedstockNeed, analyseNapierGrid, signUpBand } from '../src/napier-grid.js';
import { buildGuarantee, summariseFieldPlots } from '../src/feedstock-guarantee.js';
import {
  farmerEconomicsScore, breakEvenFarmGate, breakEvenYieldTAcre, mainCropForDistrict,
  napierNetPerAcre, farmerCultivationCost,
} from '../src/farmer-economics.js';
import { normaliseInputs } from '../src/engine.js';
import { parseFieldDataCSV, fieldPlotsGeoJSON } from '../src/field-data.js';
import { feedstockFactors85 } from '../src/sitescore.js';
import { SITE_SCORE_WEIGHTS } from '../src/config/model-config.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('Prompt C feedstock weights: sign-up 15 / farmer 25 / others 15', () => {
  const W = SITE_SCORE_WEIGHTS.feedstock_factors;
  assert.equal(W.signUpShare, 15);
  assert.equal(W.farmerEconomics, 25);
  assert.equal(W.haulKm, 15);
  assert.equal(W.waterAssured, 15);
  assert.equal(W.competition, 15);
  assert.equal(W.liquidManure, 15);
  const sum = W.signUpShare + W.farmerEconomics + W.haulKm + W.waterAssured + W.competition + W.liquidManure;
  assert.equal(sum, 100);
});

test('farmer economics score anchors 1.3 / 1.0 / 0.8', () => {
  assert.equal(farmerEconomicsScore(1.3), 1);
  assert.equal(farmerEconomicsScore(1.0), 0.5);
  assert.equal(farmerEconomicsScore(0.8), 0);
  assert.ok(farmerEconomicsScore(1.15) > 0.5 && farmerEconomicsScore(1.15) < 1);
});

test('guarantee card: contracted = need × 1.25; silage buffer tonnes', () => {
  const I = { tpd: 15, days: 330, napierShare: 100, napierRatio: 28.6, napierLossPct: 10, silageBufferDays: 75, silageDensityKgM3: 650 };
  const need = feedstockNeed(I);
  const G = buildGuarantee(I, { napierGrid: { need, zone: { cells: [], suitableAcres: 0 }, villages: [] }, procurement: null }, {});
  assert.ok(Math.abs(G.contractedArea.targetAcres - need.acresNeeded * 1.25) < 1e-6);
  assert.ok(G.silageBuffer.tonnes > 0);
  assert.ok(G.silageBuffer.pitM3 > 0);
  assert.equal(G.statuses.contractedArea, 'not_started');
  assert.equal(G.plantingTimeline.plantStart.length, 10);
});

test('field CSV import merges cuts and GeoJSON', () => {
  const csv = `farmer,village,lat,lon,acres,signed_date,planting_date,cut_date,tonnes
Ram,Dendukuru,16.91,80.40,5,2025-01-10,2025-02-01,2025-04-01,40
Ram,Dendukuru,16.91,80.40,5,,,2025-06-01,38
Ram,Dendukuru,16.91,80.40,5,,,2025-08-01,42
`;
  const { plots, summary } = parseFieldDataCSV(csv);
  assert.equal(plots.length, 1);
  assert.equal(plots[0].cuts.length, 3);
  assert.equal(summary.signedAcres, 5);
  assert.equal(summary.plotsWith3Cuts, 1);
  assert.ok(summary.medianYieldTAcreYr > 0);
  const gj = fieldPlotsGeoJSON(plots);
  assert.equal(gj.features.length, 1);
});

test('analyseNapierGrid scoreInputs use 10 km sign-up', () => {
  const parents = ['85619a27fffffff', '85619a23fffffff', '85619a2ffffffff'];
  const cells = [];
  for (const p of parents) {
    try {
      cells.push(...(JSON.parse(readFileSync(path.join(HERE, `../public/data/napier/${p}.json`), 'utf8')).cells || []));
    } catch { /* optional */ }
  }
  if (cells.length < 5) return; // skip quietly if AOI tiles absent
  const pt = [80.40102, 16.912078];
  const G = analyseNapierGrid(pt, { tpd: 15, days: 330, napierLossPct: 10, radius: 25 }, cells, { pt });
  assert.ok(Number.isFinite(G.scoreInputs.signUpShare10));
  assert.ok(Number.isFinite(G.scoreInputs.signUpShare25));
  assert.equal(G.scoreInputs.signUpShare, G.scoreInputs.signUpShare10);
  assert.equal(G.scoreInputs.signUpBand, signUpBand(G.scoreInputs.signUpShare10));
});

test('feedstockFactors85 includes Farmer economics when provided', () => {
  const rows = feedstockFactors85(
    { mix: { napier: 100 } },
    { coverage: 2, averageRoadKm: 12, averageWater: 0.8 },
    { napierFraction: 1 },
    {
      napierGrid: { scoreInputs: { gridLoaded: true, signUpShare: 0.08, signUpShare10: 0.08, averageHaulKm: 11, waterAssured: 0.9, competitionShare: 0.1 } },
      farmerEconomics: { score: 0.7, zoneRatio: 1.12, unverified: true, scoreLow: 0.55, scoreHigh: 0.85, mainCrop: { crop: 'paddy' } },
      lfom: { score: 0.7, surplusM3Yr: 1000, landNeededAcres: 50, share25: 0.05 },
      competition: { registryLoaded: true },
      inputs: { competingByFeed: { napier: 10 } },
    },
  );
  assert.equal(rows.find(r => r.label === 'Sign-up share').weight, 15);
  const fe = rows.find(r => r.label === 'Farmer economics');
  assert.ok(fe);
  assert.equal(fe.weight, 25);
  assert.equal(fe.value, 0.7);
  assert.ok(fe.low != null && fe.high != null);
});

test('main crop table and break-even farm-gate', () => {
  const m = mainCropForDistrict('Khammam');
  assert.equal(m.crop, 'cotton');
  assert.ok(m.netInrPerAcre > 0);
  const be = breakEvenFarmGate(30000, 150, 45000);
  assert.ok(Math.abs(be - (30000 + 45000) / 150) < 1e-9);
});

test('Pin A farmer economics: no lease, 150 t/ac, ₹800/t, paddy ₹32k', () => {
  const I = normaliseInputs({ tpd: 15, napierYield: 150 });
  const gate = 800;
  const y = 150;
  const main = 32000;
  // Default owned-land path (irrigation prior applies when not overridden).
  const nap = napierNetPerAcre(I, { yieldTAcre: y, farmGatePerT: gate });
  const c = nap.costLines;
  const fixed = c.inputsPerAcre + c.plantingAmortPerAcre + c.irrigationPerAcre;
  const beY = breakEvenYieldTAcre(main, gate, fixed, c.harvestPerT);
  const ratio = nap.netPerAcre / main;
  // Print cost lines for the PR (item 5).
  console.log('PIN_A_FARMER_ECON\t' + JSON.stringify({
    yieldTAcre: y,
    farmGatePerT: gate,
    mainCropNet: main,
    inputsPerAcre: c.inputsPerAcre,
    plantingAmortPerAcre: c.plantingAmortPerAcre,
    irrigationPerAcre: c.irrigationPerAcre,
    harvestPerT: c.harvestPerT,
    harvestPerAcre: c.harvestPerAcre,
    leasePerAcre: c.leasePerAcre,
    cultivationTotal: nap.cultivationPerAcre,
    napierNetPerAcre: nap.netPerAcre,
    ratio,
    breakEvenYieldTAcre: beY,
    breakEvenFarmGate: breakEvenFarmGate(main, y, nap.cultivationPerAcre),
  }));
  assert.equal(c.leasePerAcre, 0, 'farmer cost must exclude lease');
  assert.ok(nap.netPerAcre >= 55000 && nap.netPerAcre <= 60000, `net ${nap.netPerAcre}`);
  assert.ok(ratio >= 1.7 && ratio <= 1.9, `ratio ${ratio}`);
  // Algebraic BE ≈107 t/ac ≈ 65–70% of planning 150 t/ac.
  assert.ok(beY >= 65 && beY <= 110, `break-even yield ${beY}`);
  assert.ok(costLinesOk(c), 'cost lines present');
  assert.ok(c.harvestPerAcre > 0, 'farm gate excludes harvest → harvest in farmer cost');
});

function costLinesOk(c) {
  return c && Number.isFinite(c.inputsPerAcre) && Number.isFinite(c.plantingAmortPerAcre)
    && Number.isFinite(c.irrigationPerAcre) && Number.isFinite(c.harvestPerAcre);
}

test('summariseFieldPlots median after 3 cuts', () => {
  const S = summariseFieldPlots([
    { acres: 2, signedDate: '2025-01-01', cuts: [{ tonnes: 100 }, { tonnes: 100 }, { tonnes: 100 }] },
    { acres: 4, signedDate: '2025-01-01', cuts: [{ tonnes: 200 }, { tonnes: 200 }, { tonnes: 200 }] },
  ]);
  assert.equal(S.signedAcres, 6);
  assert.equal(S.plotsWith3Cuts, 2);
  assert.equal(S.medianYieldTAcreYr, 150);
});
