import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import {
  analysisViewModel,
  priceToProfitReconciles,
  priceToProfitRows,
  todoItems,
} from '../src/ui/view-model.js';

function pinALive() {
  const wells = Array.from({ length: 8 }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
    latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
  }));
  return {
    place: { name: 'Penuganchiprolu', state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])), grid: null },
    gw: { stations: wells, category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: { roads: [{ d: 0.4, class: 'primary' }], lines: [], substations: [{ d: 2, name: 'SS', voltages_kv: [33] }] },
    soil: {},
  };
}

function pinAAnalysis() {
  return {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4, mother: { d: 15 },
    ga: { code: '5.06', residual_tpd: 27 }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
}

test('price-to-profit rows sum to margin within ₹0.01 for Pin A', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.7.1', pinLandClass: 40 }, pinALive(), pinAAnalysis(), null, {});
  const C = A.basisEconomics || A.economics;
  assert.ok(Number.isFinite(C.marginKg), 'expected finite margin');
  const check = priceToProfitReconciles(C, 0.01);
  assert.equal(check.ok, true, `sum ${check.sumKg} vs margin ${check.marginKg} (Δ ${check.delta})`);
  const { rows } = priceToProfitRows(C);
  assert.ok(rows.some(r => r.id === 'gasPrice'));
  assert.ok(rows.some(r => r.kind === 'cost'));
});

test('analysisViewModel exposes Decision/Money/Site/To-do/Workings fields without HTML', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.7.1', pinLandClass: 40 }, pinALive(), pinAAnalysis(), null, {});
  const vm = analysisViewModel(A, { place: pinALive().place });
  assert.equal(vm.shell.plantSizeLabel, 'tonnes gas / day');
  assert.equal(vm.shell.tpd, 15);
  assert.ok(vm.decision.band?.id);
  assert.ok(vm.money.band?.id);
  assert.ok(Array.isArray(vm.money.priceToProfit.rows));
  assert.ok(vm.site.parts.length === 5);
  assert.ok(Array.isArray(vm.todo.items));
  assert.ok(vm.workings.scoreBuild.length === 5);
  assert.equal(typeof vm.decision.headline, 'string');
  // No HTML leaked into view-model strings that look like tags
  const blob = JSON.stringify(vm);
  assert.equal(/<\/?[a-z][\s\S]*>/i.test(blob), false);
});

test('todoItems only include unresolved verify rows', () => {
  const items = todoItems({
    decision: {
      verify: [
        { k: 'tapoff', bad: true, text: 'Confirm commercial terms with GAIL.' },
        { k: 'water', bad: false, text: 'Water ok' },
      ],
    },
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'verify:tapoff');
});
