/**
 * Prompt B: Napier H3 grid — need, rings, zone, villages, competition, score inputs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  feedstockNeed, analyseNapierGrid, signUpBand, signUpScore, cellCompetitionShare,
  RING_KM, NAPIER_GRID_VERSION,
} from '../src/napier-grid.js';
import { feedstockFactors85 } from '../src/sitescore.js';
import { SITE_SCORE_WEIGHTS } from '../src/config/model-config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const cellsNearMadhira = () => {
  // AOI tiles around Madhira / Dendukuru (H3 res-5 parents from index)
  const parents = ['85619a27fffffff', '85619a23fffffff', '85619a2ffffffff', '85619a2bfffffff', '85619a37fffffff'];
  const cells = [];
  for (const p of parents) {
    try {
      const t = JSON.parse(readFileSync(path.join(HERE, `../public/data/napier/${p}.json`), 'utf8'));
      cells.push(...(t.cells || []));
    } catch { /* tile may be absent outside AOI */ }
  }
  return cells;
};

test('feedstock need uses 28.6 × tpd × days × (1+10% loss)', () => {
  const N = feedstockNeed({ tpd: 15, days: 330, napierShare: 100, napierRatio: 28.6, napierLossPct: 10 });
  assert.equal(N.lossPct, 10);
  assert.ok(Math.abs(N.tYr - 28.6 * 15 * 330 * 1.1) < 1e-6);
  assert.ok(Math.abs(N.acresNeeded - N.tYr / 150) < 1e-6);
  assert.equal(N.acresAt[100], N.tYr / 100);
  assert.equal(N.acresAt[60], N.tYr / 60);
});

test('sign-up band and score anchors', () => {
  assert.equal(signUpBand(0.05), 'green');
  assert.equal(signUpBand(0.10), 'amber');
  assert.equal(signUpBand(0.20), 'amber');
  assert.equal(signUpBand(0.26), 'red');
  assert.equal(signUpScore(0.05), 1);
  assert.equal(signUpScore(0.10), 1);
  assert.equal(signUpScore(0.25), 0);
  assert.ok(Math.abs(signUpScore(0.175) - 0.5) < 1e-9);
});

test('analyseNapierGrid builds rings, zone, villages', () => {
  const pt = [80.40102, 16.912078]; // Dendukuru
  const cells = cellsNearMadhira();
  assert.ok(cells.length > 10, `expected AOI cells, got ${cells.length}`);
  const G = analyseNapierGrid(pt, { tpd: 15, days: 330, napierLossPct: 10, signUpCapPct: 15, radius: 25 }, cells, {
    pt,
    cascadePlants: [
      { id: 'X', name: 'Rival', tpd: 10, status: 'operational', feedstock: 'Napier', lon: 80.5, lat: 16.95, d: 12 },
    ],
  });
  assert.equal(G.version, NAPIER_GRID_VERSION);
  assert.deepEqual(G.rings.map(r => r.radiusKm), RING_KM);
  for (const r of G.rings) {
    assert.ok(r.suitableAcres >= 0);
    if (r.suitableAcres > 0) {
      assert.ok(Number.isFinite(r.signUpShare));
      assert.ok(['green', 'amber', 'red'].includes(r.signUpBand));
    }
  }
  assert.ok(G.zone.cells.length > 0);
  assert.ok(G.villages.length >= 1);
  assert.ok(G.geojson.features.length > 0);
  assert.ok(G.scoreInputs.gridLoaded);
  assert.ok(Number.isFinite(G.scoreInputs.signUpShare));
});

test('competition share reduces effective acres on overlapping cells', () => {
  const cell = { lon: 80.4, lat: 16.91, class: 'green', cropland_acres: 100, suitability: 1, expected_t_per_acre: { 150: 150 } };
  const plants = [{ id: 'C1', lon: 80.41, lat: 16.92, status: 'operational', feedstock: 'Napier' }];
  const share = cellCompetitionShare(cell, plants, {});
  assert.ok(share > 0.5, `share ${share}`);
  const far = cellCompetitionShare(cell, [{ id: 'F', lon: 81.5, lat: 17.5, status: 'operational', feedstock: 'Napier' }], {});
  assert.equal(far, 0);
});

test('feedstock factor weights match Prompt C', () => {
  assert.equal(SITE_SCORE_WEIGHTS.feedstock_factors.signUpShare, 15);
  assert.equal(SITE_SCORE_WEIGHTS.feedstock_factors.farmerEconomics, 25);
  assert.equal(SITE_SCORE_WEIGHTS.feedstock_factors.haulKm, 15);
  assert.equal(SITE_SCORE_WEIGHTS.feedstock_factors.waterAssured, 15);
  assert.equal(SITE_SCORE_WEIGHTS.feedstock_factors.competition, 15);
  assert.equal(SITE_SCORE_WEIGHTS.feedstock_factors.liquidManure, 15);
  assert.equal(SITE_SCORE_WEIGHTS.feedstock_factors.coverage, undefined);

  const rows = feedstockFactors85(
    { mix: { napier: 100 } },
    { coverage: 2, averageRoadKm: 12, averageWater: 0.8, radius: 25 },
    { napierFraction: 1 },
    {
      napierGrid: { scoreInputs: { gridLoaded: true, signUpShare: 0.08, signUpShare10: 0.08, averageHaulKm: 11, waterAssured: 0.9, competitionShare: 0.1 } },
      farmerEconomics: { score: 0.8, zoneRatio: 1.2, unverified: false, mainCrop: { crop: 'paddy' } },
      lfom: { score: 0.7, surplusM3Yr: 1000, landNeededAcres: 50, share25: 0.05 },
      competition: { registryLoaded: true },
      inputs: { competingByFeed: { napier: 10 } },
    },
  );
  assert.equal(rows.find(r => r.label === 'Sign-up share').value, 1);
  assert.equal(rows.find(r => r.label === 'Farmer economics').value, 0.8);
  assert.ok(rows.find(r => r.label === 'Average haul road km').value > 0.7);
});
