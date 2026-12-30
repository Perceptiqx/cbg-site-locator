import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import {
  shellTopBarHTML, tabsHTML, peekSummaryHTML, decisionHTML, moneyHTML, todoHTML, sizesHTML,
} from '../src/ui/screens.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(HERE, '../src/ui/model884-responsive.css'), 'utf8');

function pinA() {
  const wells = Array.from({ length: 8 }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
    latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
  }));
  const live = {
    place: { name: 'Penuganchiprolu', state: 'Andhra Pradesh', district: 'NTR', display: 'Penuganchiprolu' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])), grid: null },
    gw: { stations: wells, category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: { roads: [{ d: 0.4, class: 'primary' }], lines: [], substations: [{ d: 2, name: 'SS', voltages_kv: [33] }] },
  };
  const an = {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4, mother: { d: 15 },
    ga: { code: '5.06', residual_tpd: 27, name: 'Krishna' }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.1', pinLandClass: 40 }, live, an, null, { withSensitivity: true });
  const vm = analysisViewModel(A, { place: live.place, progress: { settled: 11, total: 11, gaps: 0, tasks: [] } });
  return { A, vm };
}

test('8.8.4 shell: peek, score chip, size stepper, More menu, short Workings label', () => {
  const { vm } = pinA();
  const bar = shellTopBarHTML(vm, { pt: [80.249547, 16.883371] });
  const tabs = tabsHTML('decision', vm.todo.openCount);
  const peek = peekSummaryHTML(vm);
  assert.match(peek, /data-feature="shell-peek"/);
  assert.match(peek, /m88-peek-verdict/);
  assert.match(peek, /\/kg/);
  assert.match(bar, /m88-top-score/);
  assert.match(bar, /data-m88-tpd-step="-1"/);
  assert.match(bar, /data-m88-tpd-step="1"/);
  assert.match(bar, /More ⋯/);
  assert.match(bar, /m88-export-menu/);
  assert.match(bar, /Export report/);
  assert.match(bar, /Directions/);
  assert.match(bar, /Street View/);
  assert.match(bar, /Copy link/);
  assert.doesNotMatch(bar, /<summary class="m88-btn">Export report<\/summary>/);
  assert.match(tabs, /Show workings \(analysts\)/);
  assert.match(tabs, /m88-tab-short">Workings</);
  assert.match(css, /--sheet-snap/);
  assert.match(css, /m88-table-cards/);
  assert.match(css, /112px/);
});

test('8.8.4 money/todo emit phone cards beside tables', () => {
  const { A, vm } = pinA();
  const money = moneyHTML(vm, A, {});
  assert.match(money, /m88-bank-cards/);
  assert.match(money, /m88-data-card/);
  assert.match(money, /m88-table-cards/);
  assert.match(money, /m88-result-sticky/);
  assert.match(money, /m88-slider-value/);
  const sizes = sizesHTML(vm);
  assert.match(sizes, /Comparing plant sizes|m88-table-cards/);
  const todo = todoHTML(vm, A);
  assert.match(todo, /m88-todo-cards/);
  const decision = decisionHTML(vm, A);
  assert.match(decision, /data-feature="decision-score-ring"/);
});
