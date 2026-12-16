import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { moneyWhatIf } from '../src/ui/what-if.js';
import {
  decisionHTML, moneyHTML, siteHTML, todoHTML, workingsHTML,
  shellTopBarHTML, tabsHTML,
} from '../src/ui/screens.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BANNED = /\b(p10|p90|calibration|TPD band|competingSupplyPct|ham\/yr|never pass|Model 8\.\d)\b/i;
const MAIN_TABS = ['decision', 'money', 'site', 'checks'];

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
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, live, an, null, { withSensitivity: true });
  const vm = analysisViewModel(A, { place: live.place, progress: { settled: 11, total: 11, gaps: 0, tasks: [] } });
  return { A, vm, live };
}

function stripTags(html) {
  return String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

function renderAll(vm, A, width) {
  const bags = { gas: '<div data-feature="site-gas-detail">gas</div>', grass: '<div>grass</div>', water: '<div>water</div>', power: '<div data-feature="power-load-table">power</div>', plot: '<div>plot</div>' };
  return `<div class="m88-shell" style="width:${width}px">${shellTopBarHTML(vm, { pt: A.scoreInputs?.analysis?.pt })}
    ${tabsHTML('decision', vm.todo.openCount)}
    ${decisionHTML(vm, A)}${moneyHTML(vm, A, moneyWhatIf(A))}${siteHTML(vm, A, bags)}${todoHTML(vm, A)}
    ${workingsHTML(vm, A, { assumptions: '<div data-feature="workings-assumptions">a</div>', strategy: '<div data-feature="workings-strategy">s</div>', pricing: '<div data-feature="workings-pricing">p</div>', confirmations: '<div>c</div>', ai: '<div data-feature="workings-ai">ai</div>', sources: '<div data-feature="workings-sources">src</div>' })}</div>`;
}

test('8.8 UI: Pin A screens render at 1280 and 400 with FeatureMap data-feature ids', () => {
  const { A, vm } = pinA();
  for (const width of [1280, 400]) {
    const html = renderAll(vm, A, width);
    assert.match(html, /data-feature="decision-score-ring"/);
    assert.match(html, /data-feature="money-price-to-profit"/);
    assert.match(html, /data-feature="site-gas"/);
    assert.match(html, /data-feature="todo-table"/);
    assert.match(html, /data-feature="workings-score-build"/);
    assert.match(html, /data-feature="shell-top-bar"/);
    assert.match(html, /tonnes gas \/ day/);
    assert.match(html, /Show workings \(analysts\)/);
    assert.match(html, /m88-shell/);
    assert.ok(html.length > 2000, `expected substantial DOM at ${width}px`);
  }
});

test('8.8 UI: no banned internal terms on Decision/Money/Site/To-do', () => {
  const { A, vm } = pinA();
  const parts = {
    decision: decisionHTML(vm, A),
    money: moneyHTML(vm, A, moneyWhatIf(A)),
    site: siteHTML(vm, A, {}),
    checks: todoHTML(vm, A), // To-do content now lives under Checks
  };
  for (const tab of MAIN_TABS) {
    const text = stripTags(parts[tab]);
    assert.equal(BANNED.test(text), false, `banned term on ${tab}: ${text.match(BANNED)?.[0]}`);
    assert.doesNotMatch(text, /\bGA\s*\d+\.\d+\b/);
  }
});

test('8.8 UI: FeatureMap rows map to reachable data-feature ids', () => {
  const map = readFileSync(path.join(HERE, '../docs/design/8.8/FeatureMap.html'), 'utf8');
  const { A, vm } = pinA();
  const html = renderAll(vm, A, 1280);
  const required = [
    'shell-top-bar', 'shell-tabs', 'decision-score-ring', 'decision-key-numbers',
    'decision-score-parts', 'decision-why', 'decision-risks', 'todo-table',
    'site-gas', 'site-grass', 'site-water', 'site-power', 'site-plot',
    'workings-score-build', 'workings-source-progress', 'money-price-to-profit',
  ];
  for (const id of required) {
    assert.match(html, new RegExp(`data-feature="${id}"`), `missing data-feature ${id}`);
  }
  assert.match(map, /Nothing removed/);
});

test('8.8 what-if: Bad year = engine badYear; Back to base = base margin', () => {
  const { A } = pinA();
  const C = A.basisEconomics || A.economics;
  const base = moneyWhatIf(A).result.marginKg;
  assert.ok(Math.abs(base - C.marginKg) < 0.05);
  const bad = moneyWhatIf(A, { badYear: true });
  assert.equal(bad.result.marginKg, C.downside.badYear.marginKg);
  const reset = moneyWhatIf(A, {});
  assert.ok(Math.abs(reset.result.marginKg - C.marginKg) < 0.05);
});
