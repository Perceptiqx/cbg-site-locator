/**
 * UI 9.2 PR3 — Napier supply, Insights, Checks & evidence, Compare.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './load-crop-mix.js';
import { evaluateSite } from '../src/assessment.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { tabsHTML } from '../src/ui/screens.js';
import { supplyHTML, insightsHTML, checksHTML, compareHTML, siteBriefHTML } from '../src/ui/screens-pr3.js';
import { buildEvidenceChecks, confidenceAfterConfirm, withConfirmedFactors } from '../src/evidence-checks.js';
import { buildScoreLedger } from '../src/score-ledger.js';
import { marginTornado, buildAndFund } from '../src/margin-tornado.js';
import { savedAssessment } from '../src/saved-assessments.js';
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

function pinA(extra = {}) {
  const fix = loadFixture('A');
  return evaluateSite(
    { tpd: 15, scoringModel: '9.1.1', pinLandClass: fix.live.landcoverAtPin?.class, ...extra },
    fix.live,
    fix.analysis,
    null,
    {},
  );
}

const progress = { settled: 11, total: 11, complete: true, tasks: [], gaps: 0 };

test('PR2 polish: equity at close vs peak; gas yield tornado; route label', () => {
  const A = pinA();
  const f = buildAndFund(A);
  assert.ok(Number.isFinite(f.peakEquityCr) && f.peakEquityCr > 0);
  assert.ok(Number.isFinite(f.fundingEquityCr));
  const t = marginTornado(A);
  const byId = Object.fromEntries(t.rows.map(r => [r.id, r]));
  assert.ok(byId.gasYield, 'gas yield lever present');
  assert.equal(byId.gasPerTonne, undefined);
  assert.match(byId.gasYield.label, /Gas yield/i);
  const fix = loadFixture('A');
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  assert.match(vm.site.headlines.routeLabel || '', /\S/);
  assert.ok(Number.isFinite(vm.money.equityAtCloseCr) || vm.money.equityAtCloseCr == null);
});

test('tabs include Supply, Insights, Checks, Compare', () => {
  const html = tabsHTML('supply', 0);
  assert.match(html, /data-m88-tab="supply"/);
  assert.match(html, /data-m88-tab="insights"/);
  assert.match(html, /data-m88-tab="checks"/);
  assert.match(html, /data-m88-tab="compare"/);
});

test('Napier supply HTML: headlines, rings, farmer, villages, guarantee', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  const html = supplyHTML(vm, A);
  assert.match(html, /data-feature="supply-headlines"/);
  assert.match(html, /data-feature="supply-map"|Napier map/);
  assert.match(html, /data-feature="supply-rings"|Suitable land by ring/);
  assert.match(html, /Farmer economics|supply-farmer/);
  assert.match(html, /Supply guarantee|supply-guarantee/);
});

test('Insights HTML mounts crop insights', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  const html = insightsHTML(vm, A);
  assert.match(html, /data-feature="crop-insights"|Crop insights|Crop mix/);
});

test('confirming a check raises dataConfidence by exactly that factor\'s earned points', () => {
  const A = pinA();
  const ledger = buildScoreLedger(A.score, A.basisInputs || A.inputs);
  const factor = ledger.factors.find(f => f.id === 'offtake:Offtake certainty');
  assert.ok(factor && factor.earned > 0);
  const { before, after, deltaConfirmedPoints } = confidenceAfterConfirm(
    A.score,
    A.basisInputs || A.inputs,
    factor.id,
  );
  assert.equal(before.points.confirmed, 0);
  assert.ok(Math.abs(deltaConfirmedPoints - factor.earned) < 0.02, `delta ${deltaConfirmedPoints} vs earned ${factor.earned}`);
  assert.ok(Math.abs(after.points.confirmed - factor.earned) < 0.02);
  // Full evaluateSite path also elevates status
  const A2 = pinA(withConfirmedFactors(A.inputs, {
    [factor.id]: { proofId: 'p', proofName: 'x.pdf', status: 'Confirmed', addedAt: '2026-12-12T00:00:00Z' },
  }));
  const row = A2.score.ledger.factors.find(f => f.id === factor.id);
  assert.equal(row.status, 'Confirmed');
  assert.ok(Math.abs(A2.score.dataConfidence.points.confirmed - factor.earned) < 0.05);
});

test('Checks HTML: 11 checks + confidence chart + brief export', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  const { checks } = buildEvidenceChecks(A.score, A.basisInputs || A.inputs);
  assert.equal(checks.length, 11);
  assert.ok(checks[0].available >= checks[1].available);
  const html = checksHTML(vm, A);
  assert.match(html, /data-feature="checks-confidence-chart"/);
  assert.match(html, /data-feature="checks-evidence"/);
  assert.match(html, /0\/11|Evidence/);
  assert.match(html, /data-m88-check-proof=/);
  assert.match(html, /export-site-brief|Site brief/);
  const brief = siteBriefHTML(vm, A);
  assert.match(brief, /Site brief|CBG site brief/);
  assert.match(brief, /Estimate/);
});

test('Compare rows match each site\'s own assessment', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const site = {
    id: 'pin-a',
    name: 'Pin A',
    lon: fix.analysis.pt[0],
    lat: fix.analysis.pt[1],
    inputs: A.inputs,
    snapshot: {
      version: 4,
      score: A.score.score,
      assessedAt: new Date().toISOString(),
      modelVersion: A.score.modelVersion,
      estimation: { version: A.estimate?.version },
      economics: A.basisEconomics,
      parts: A.score.parts,
      gates: A.score.gates,
      strategy: A.score.strategy,
      investment: A.investment,
      basisRoute: A.basisRoute,
      decision: A.decision?.title,
    },
  };
  const assessed = savedAssessment(site);
  assert.ok(Math.abs(assessed.score - A.score.score) < 0.6);
  assert.ok(Math.abs(assessed.marginKg - A.basisEconomics.marginKg) < 0.05);
  const fixPlace = fix.live.place;
  const vm = analysisViewModel(A, { place: fixPlace, progress });
  const html = compareHTML(vm, A, { sites: [site] });
  assert.match(html, /Pin A/);
  assert.match(html, /data-feature="compare-insights"/);
  assert.match(html, new RegExp(String(Math.round(A.score.score))));
});
