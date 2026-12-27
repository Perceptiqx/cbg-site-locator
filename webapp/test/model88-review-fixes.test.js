import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { decisionHTML, moneyHTML, todoHTML, workingsHTML, shellTopBarHTML } from '../src/ui/screens.js';
import { parseLatLon } from '../src/lib/geo.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(HERE, '../src/ui/model88.css'), 'utf8');

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
  latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
  monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
}));

function pinA() {
  const live = {
    place: { state: 'Andhra Pradesh', district: 'NTR', village: 'Subbayagudem' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])), grid: null },
    gw: { stations: wells, category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: { roads: [{ d: 0.4, class: 'primary' }], lines: [], substations: [{ d: 2, name: 'SS', voltages_kv: [33] }] },
    landcoverAtPin: { class: 40, label: 'cropland' },
  };
  const an = {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4, mother: { d: 15 },
    ga: { code: '5.06', residual_tpd: 27, name: 'Krishna District (EAAA)' }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  return { A, vm, live };
}

function kadiri() {
  const live = {
    place: { state: 'Andhra Pradesh', district: 'Anantapur', village: 'Kadiri' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.12, 80: 0.2 }])), grid: null },
    gw: { stations: wells, category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 12, drainDistanceKm: 2 },
    osm: { roads: [{ d: 0.6, class: 'primary' }], lines: [], substations: [] },
    landcoverAtPin: { class: 80, label: 'water' },
  };
  const an = {
    pt: [78.1722, 14.1716],
    tapoff: { d: 120 }, cgs: { d: 350 }, cng: { d: 80 }, cng50: 0,
    ga: { code: '4.xx', residual_tpd: 5 }, cascadeOutlets: [],
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 80 }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  return { A, vm };
}

test('review F4: Pin A Decision and Money Base both show 4.2 yr cash payback', () => {
  const { A, vm } = pinA();
  const base = A.investment.scenarios.base.paybackYears;
  assert.ok(Number.isFinite(base));
  assert.equal(+base.toFixed(1), 4.2);
  assert.equal(vm.money.paybackYears, base);
  assert.equal(vm.decision.keyNumbers.paybackYears, base);
  const decision = decisionHTML(vm, A);
  const money = moneyHTML(vm, A);
  assert.match(decision, /cash back in 4\.2 years/);
  assert.match(money, /4\.2 yrs/);
});

test('review counts: Decision chip matches To-do open count; paperwork singular', () => {
  const { A, vm } = pinA();
  const n = vm.todo.openCount;
  assert.ok(n >= 1);
  const html = decisionHTML(vm, A);
  assert.match(html, new RegExp(`${n} things? to close`, 'i'));
  // Chip must track open todos, not only plot-gate opens.
  assert.equal(n, vm.todo.openCount);
  const paper = vm.todo.items.find(x => x.type === 'PAPER') || { ...vm.todo.items[0], type: 'PAPER', done: false, what: 'Agree GAIL terms' };
  const vmPaper = {
    ...vm,
    todo: {
      openCount: 1,
      counts: { MONEY: 0, SITE: 0, PAPER: 1 },
      items: [{ ...paper, done: false, type: 'PAPER' }],
      bankable: vm.todo.bankable,
      bankDecision: vm.todo.bankDecision,
    },
  };
  assert.match(decisionHTML(vmPaper, A), /1 is paperwork/);
});

test('review gate fail: Kadiri NOT FEASIBLE chip, red ring, muted money tiles', () => {
  const { A, vm } = kadiri();
  assert.equal(vm.decision.outcome, 'Not feasible');
  assert.equal(vm.decision.gateFail, true);
  assert.equal(vm.decision.score, null);
  const html = decisionHTML(vm, A);
  assert.match(html, /Not feasible|NOT FEASIBLE/);
  assert.match(html, /m88-tile-muted/);
  assert.match(html, /Not relevant until the site issue is fixed/);
  assert.match(html, /decision-gauge-score[\s\S]*<strong class="m88-num">—<\/strong>/);
  assert.match(html, /decision-gauge-score[\s\S]*--m88-score:0%/);
});

test('review header: place name once, no Site actions, export menu present', () => {
  const { vm } = pinA();
  const html = shellTopBarHTML(vm, {
    pt: [80.249547, 16.883371],
    exportMenuHTML: '<button type="button" class="m88-menu-item" data-export-brief>Feasibility brief</button>',
  });
  assert.match(html, /Subbayagudem · 16\.8834, 80\.2495/);
  assert.doesNotMatch(html, /Subbayagudem site/);
  assert.doesNotMatch(html, /Site actions/);
  assert.match(html, /m88-export-menu/);
  assert.match(html, /Feasibility brief/);
  assert.match(css, /\.m88-topbar-id\s*\{[^}]*flex:\s*1\s+1\s+100%/);
  assert.match(css, /\.m88-topbar \.m88-btn[\s\S]*white-space:\s*nowrap/);
  assert.doesNotMatch(css, /\.m88-topbar\s*\{[^}]*max-height:\s*120px/);
});

test('review to-do / workings layout CSS and factor bullets', () => {
  const { A, vm } = pinA();
  assert.match(css, /\.m88-todos\s*\{[^}]*min-width:\s*860px/);
  assert.match(css, /\.m88-todos \.m88-tag\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.m88-build\s*\{[^}]*min-width:\s*900px/);
  assert.match(css, /m88-todo-cards/);
  const todo = todoHTML(vm, A);
  assert.match(todo, /m88-todo-cards/);
  assert.match(todo, /m88-todo-card/);
  const workings = workingsHTML(vm, A);
  assert.match(workings, /m88-factor-list/);
  assert.match(workings, /m88-scale/);
});

test('review running-cost reason uses Delivery/GAIL + electricity cheapest copy', () => {
  const { vm } = pinA();
  const reason = vm.decision.parts.find(p => p.id === 'economics').reason;
  assert.match(reason, /among the cheapest in the area/);
  assert.match(reason, /electricity ₹[\d.]+\/kg|electricity ₹[\d,.]+\/kg/);
  assert.ok(/GAIL payments cover delivery|Delivery ₹/.test(reason), reason);
});

test('review search: "lat, lon" with space parses as coordinates', () => {
  assert.deepEqual(parseLatLon('16.883371, 80.249547'), [80.249547, 16.883371]);
  assert.deepEqual(parseLatLon('16.883371,80.249547'), [80.249547, 16.883371]);
  // submitSearch prefers coords — covered by parseLatLon + Search wiring in search.js
  const src = readFileSync(path.join(HERE, '../src/search.js'), 'utf8');
  assert.match(src, /export async function submitSearch/);
  assert.match(src, /parseLatLon\(value\)/);
  assert.match(src, /\$\('#btn-search'\)\.onclick/);
});
