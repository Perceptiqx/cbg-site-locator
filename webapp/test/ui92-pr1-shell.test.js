/**
 * UI 9.2 PR1 — shell route selector, Decision gauges, Score ledger, factor ledger fields.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { buildScoreLedger, factorStatus } from '../src/score-ledger.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import {
  shellTopBarHTML, tabsHTML, decisionHTML, ledgerHTML, statusChipHTML,
} from '../src/ui/screens.js';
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

test('factorStatus maps to Confirmed / Mapped / Estimate', () => {
  assert.equal(factorStatus('confirmed'), 'Confirmed');
  assert.equal(factorStatus('mapped'), 'Mapped');
  assert.equal(factorStatus('live'), 'Mapped');
  assert.equal(factorStatus('modelled'), 'Estimate');
  assert.equal(factorStatus('estimate'), 'Estimate');
  assert.equal(factorStatus(null, { evidence: true }), 'Confirmed');
});

test('Pin A score ledger attaches dataConfidence and factor points without changing score', () => {
  const A = pinA();
  assert.equal(A.score.score, 87);
  assert.ok(A.score.dataConfidence);
  assert.ok(Math.abs((A.score.dataConfidence.confirmed + A.score.dataConfidence.mapped + A.score.dataConfidence.estimate) - 100) < 0.2);
  const ledger = A.score.ledger;
  assert.ok(ledger.factors.length >= 8);
  for (const f of ledger.factors) {
    assert.ok(['Confirmed', 'Mapped', 'Estimate'].includes(f.status), f.label);
    assert.ok(Number.isFinite(f.earned) && Number.isFinite(f.available) && Number.isFinite(f.lost));
    assert.ok(f.rule && f.sourceName);
    assert.ok(Math.abs(f.earned + f.lost - f.available) < 0.05, f.label);
  }
  assert.ok(ledger.topLost.length <= 3);
  // Rebuild from scoreInputs (has gwCat / estimates), not thin A.inputs.
  const rebuilt = buildScoreLedger(A.score, A.scoreInputs || A.inputs);
  assert.equal(rebuilt.factors.length, ledger.factors.length);
});

test('Pin A ledger measured values, statuses, earned-point confidence, and top-lost fixes', () => {
  const A = pinA();
  const by = Object.fromEntries(A.score.ledger.factors.map(f => [f.label, f]));
  const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

  // Measured = raw observation (not scaled score).
  assert.ok(near(by['Net all-in ₹/kg'].measured, 60.14, 0.05), `all-in ${by['Net all-in ₹/kg'].measured}`);
  assert.equal(by['Net all-in ₹/kg'].unit, '₹/kg');
  assert.ok(near(by['Offtake certainty'].measured, 0.87, 0.02));
  assert.match(by['Offtake certainty'].measuredText || '', /pipe.*cascade/i);
  assert.ok(near(by['Sign-up share'].measured, 3.8, 0.15));
  assert.equal(by['Sign-up share'].unit, '%');
  assert.ok(near(by['Liquid manure land'].measured, 17, 1));
  assert.equal(by['Liquid manure land'].unit, '%');
  assert.match(String(by['Liquid manure land'].measuredText || ''), /17% · .*acres/);
  assert.match(String(by['Extraction category'].measured), /Safe \(default - mandal not listed\)/i);
  assert.ok(near(by['Average haul road km'].measured, 3.8, 0.15));
  assert.equal(by['Average haul road km'].unit, 'km');
  assert.ok(near(by['Zone water assurance'].measured, 100, 0.5));
  assert.equal(by['Zone water assurance'].unit, '%');
  assert.ok(near(by['Competition overlap'].measured, 0, 0.5));
  assert.equal(by['Competition overlap'].unit, '%');
  assert.ok(near(by['Road km to ≥33 kV'].measured, 5.8, 0.15));
  assert.equal(by['Road km to ≥33 kV'].unit, 'km');

  // Status from each factor's own source (not the part).
  assert.equal(by['Net all-in ₹/kg'].status, 'Estimate');
  assert.equal(by['Offtake certainty'].status, 'Estimate');
  assert.equal(by['Sign-up share'].status, 'Mapped');
  assert.equal(by['Farmer economics'].status, 'Estimate');
  assert.equal(by['Average haul road km'].status, 'Mapped');
  assert.equal(by['Zone water assurance'].status, 'Mapped');
  assert.equal(by['Competition overlap'].status, 'Mapped');
  assert.equal(by['Liquid manure land'].status, 'Mapped');
  assert.equal(by['Extraction category'].status, 'Estimate');
  assert.equal(by['Road km to ≥33 kV'].status, 'Mapped');
  assert.equal(by['Voltage ≥33 kV'].status, 'Mapped');

  // dataConfidence = share of points EARNED (~86.8), ≈28% mapped / 72% estimate.
  const dc = A.score.dataConfidence;
  assert.ok(near(dc.points.total, 86.8, 0.5), `earned total ${dc.points.total}`);
  assert.ok(near(dc.mapped, 28, 3), `mapped% ${dc.mapped}`);
  assert.ok(near(dc.estimate, 72, 3), `estimate% ${dc.estimate}`);

  // Top-lost fix text names specific drivers.
  const fixes = A.score.ledger.topLost.map(t => t.fix).join(' | ');
  assert.match(fixes, /capital.*₹|EPC quote/i);
  assert.match(fixes, /power.*₹|power letter|DISCOM/i);
  assert.match(fixes, /uptake letters from the 9 cascade stations/i);
  assert.match(fixes, /dry-season bore test/i);
});

test('Pin A ≈ 86.8 / ₹25.38 on best route; route selector forces recalculation', () => {
  const A = pinA();
  const best = A.routes.find(r => r.chosen);
  assert.ok(best);
  assert.ok(Math.abs(best.siteScore - 86.8) <= 0.3, `score ${best.siteScore}`);
  assert.ok(Math.abs(best.margin - 25.38) <= 0.25, `margin ${best.margin}`);
  const cas = pinA({ route: 'cascade' });
  assert.equal(cas.selectedRouteId, 'cascade');
  assert.ok(Math.abs(cas.economics.marginKg - A.economics.marginKg) > 0.1);
});

test('Decision shell: route selector, two verdicts, 4 gauges, 8 headlines, route strip', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  const bar = shellTopBarHTML(vm, { pt: [80.249547, 16.883371] });
  assert.match(bar, /data-k="route"/);
  assert.match(bar, /Best ·/);
  assert.match(tabsHTML('decision', 0), /data-m88-tab="ledger"/);
  const html = decisionHTML(vm, A);
  assert.match(html, /Site ·/);
  assert.match(html, /Bankable ·/);
  assert.match(html, /data-feature="decision-gauges"/);
  assert.match(html, /data-feature="decision-gauge-score"/);
  assert.match(html, /data-feature="decision-gauge-bankable"/);
  assert.match(html, /data-feature="decision-gauge-confidence"/);
  assert.match(html, /data-feature="decision-gauge-evidence"/);
  assert.equal((html.match(/class="m88-card m88-tile"/g) || []).length, 8);
  assert.match(html, /data-feature="decision-how-score"/);
  assert.match(html, /data-feature="decision-top-lost"/);
  assert.match(html, /data-feature="decision-route-strip"/);
  assert.match(html, /data-feature="decision-gates"/);
  assert.match(html, /data-feature="decision-map"/);
  assert.match(html, /86\.8|87/);
  assert.match(html, /25\.38|₹25/);
  assert.match(statusChipHTML('Mapped'), /m88-status-mapped/);
});

test('Score ledger: sortable factors, gates, row detail', () => {
  const fix = loadFixture('A');
  const A = pinA();
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  const html = ledgerHTML(vm, A, { sort: 'lost' });
  assert.match(html, /data-feature="ledger-sort"/);
  assert.match(html, /data-m88-ledger-sort="lost"/);
  assert.ok((html.match(/data-m88-ledger-row=/g) || []).length >= 8);
  assert.match(html, /data-feature="ledger-gates"/);
  const detailed = ledgerHTML(vm, A, { sort: 'lost', detailId: vm.ledger.factors[0].id });
  assert.match(detailed, /data-feature="ledger-detail"/);
  assert.match(detailed, /Win points back/);
  assert.match(detailed, /Formula/);
});
