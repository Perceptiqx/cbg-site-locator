/**
 * UI 9.2 PR2 — Money waterfall / build&fund / tornado; Delivery & site shell.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { marginTornado, moneyScenarios, buildAndFund } from '../src/margin-tornado.js';
import { analysisViewModel, priceToProfitRows } from '../src/ui/view-model.js';
import { moneyHTML, siteHTML, tabsHTML } from '../src/ui/screens.js';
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

test('Pin A waterfall rows sum to margin', () => {
  const A = pinA();
  const C = A.basisEconomics;
  const { rows, marginKg, sumKg } = priceToProfitRows(C, A.basisInputs || A.inputs);
  assert.ok(rows.length >= 8);
  assert.ok(Math.abs(sumKg - marginKg) < 0.02, `sum ${sumKg} vs margin ${marginKg}`);
  assert.ok(Math.abs(marginKg - 25.38) < 0.25);
});

test('Pin A build & fund EPC + works = total build', () => {
  const A = pinA();
  const f = buildAndFund(A);
  assert.ok(f.sumsToTotal, `epc ${f.epcCr} + works ${f.worksCr} ≠ ${f.totalBuild}`);
  assert.ok(Math.abs(f.epcCr + f.worksCr - f.totalBuild) < 0.05);
  assert.ok(f.loanCr > 0 && f.grantCr > 0 && f.peakEquityCr > 0);
});

test('Pin A tornado matches a direct re-run of the model', () => {
  const A = pinA();
  const t = marginTornado(A);
  assert.ok(t.rows.length >= 6);
  assert.ok(Math.abs(t.base - 25.38) < 0.25);
  // Sorted by swing descending
  for (let i = 1; i < t.rows.length; i++) {
    assert.ok(t.rows[i - 1].swing + 1e-9 >= t.rows[i].swing);
  }
  const byId = Object.fromEntries(t.rows.map(r => [r.id, r]));
  assert.ok(byId.gasPrice.swing > 10);
  assert.ok(byId.gailPayOff.swing > 1);
  assert.ok(byId.apIncentiveOff.swing > 1);
  // Re-run: AP off swing equals base − no-AP margin
  const scenarios = moneyScenarios(A);
  const noAp = scenarios.find(s => s.id === 'noAp');
  assert.ok(Math.abs(byId.apIncentiveOff.swing - (t.base - noAp.marginKg)) < 0.05);
});

test('Money page HTML: headlines, waterfall, loan, build, tornado, scenarios', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  const html = moneyHTML(vm, A, {});
  assert.match(html, /data-feature="money-headlines"/);
  assert.match(html, /data-feature="money-waterfall"/);
  assert.match(html, /data-feature="money-loan-cover"|money-loan-Base/);
  assert.match(html, /data-feature="money-build-fund"|Build &amp; fund|Build & fund/);
  assert.match(html, /data-feature="money-tornado"/);
  assert.match(html, /data-feature="money-scenarios"|Scenarios/);
  assert.match(html, /Gas after allowances|Napier|Capital recovery|AP incentive/);
});

test('Delivery & site tab: routes Show, compare, cascade, map', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  assert.match(tabsHTML('site', 0), /Delivery/);
  const html = siteHTML(vm, A, {});
  assert.match(html, /data-feature="delivery-headlines"/);
  assert.match(html, /data-feature="delivery-routes"|delivery-routes/);
  assert.match(html, /data-m88-route-show=/);
  assert.match(html, /data-feature="delivery-compare-picks"|Side-by-side/);
  assert.match(html, /Cascade fleet/);
  assert.match(html, /Power &amp; water|Power & water/);
  assert.match(html, /data-feature="delivery-map"|Site map/);
  assert.ok((vm.site.routes || []).length >= 2);
});

test('PR1 polish: liquid manure measured includes acres', () => {
  const A = pinA();
  const lfom = A.score.ledger.factors.find(f => /liquid manure/i.test(f.label));
  assert.ok(lfom);
  assert.match(String(lfom.measuredText || lfom.measured), /17%.*49,?525 acres|17% ·/);
});
