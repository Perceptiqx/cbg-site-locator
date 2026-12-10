/**
 * Model 8.8.2 discoverability: grass tiles = land accounting, Pin A best-size binding limit,
 * fold depth ≤2 under Site "Everything we checked".
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { buildScenarioRows } from '../src/scenario-workbench.js';
import { analysisViewModel, SUPPLY_COVER_DEFINITION } from '../src/ui/view-model.js';
import { moneyHTML, siteHTML, workingsHTML } from '../src/ui/screens.js';
import { MODEL_85_VERSION, DEFAULT_SCORING_MODEL, normaliseScoringModel } from '../src/config/scoring-mode.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { legacyNapierScoreHTML, procurementHTML } from '../src/procurement-ui.js';
import { industryHTML } from '../src/industry-ui.js';

function pinALive() {
  const wells = Array.from({ length: 8 }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
    latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
  }));
  return {
    place: { name: 'Penuganchiprolu', state: 'Andhra Pradesh', district: 'NTR', village: 'Subbayagudem' },
    land: {
      byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, {
        40: Math.PI * r * r * 0.5,
        20: Math.PI * r * r * 0.05,
        30: Math.PI * r * r * 0.08,
        60: Math.PI * r * r * 0.02,
      }])),
      grid: null,
    },
    gw: {
      stations: wells,
      category: {
        category: 'safe', available_ham: 200, draft_ham: 80, unit: 'Penuganchiprolu',
        district: 'NTR', year: 2025, stage_pct: 40, source_url: '#',
      },
    },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: {
      roads: [{ d: 0.4, class: 'primary' }], lines: [],
      substations: [{ d: 2, name: 'SS', voltages_kv: [33], kind: 'substation' }],
    },
  };
}

function pinAAnalysis() {
  return {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4, mother: { d: 15 },
    ga: { code: '5.06', residual_tpd: 27, name: 'Krishna' }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({
      d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800,
    })),
  };
}

function maxDetailsDepth(html) {
  // Lightweight HTML fold-depth check: count nested <details> openings.
  let depth = 0, max = 0, i = 0;
  const lower = html.toLowerCase();
  while (i < lower.length) {
    const open = lower.indexOf('<details', i);
    const close = lower.indexOf('</details>', i);
    if (open < 0 && close < 0) break;
    if (open >= 0 && (close < 0 || open < close)) {
      depth += 1; max = Math.max(max, depth); i = open + 8;
    } else {
      depth = Math.max(0, depth - 1); i = close + 10;
    }
  }
  return max;
}

test('8.8.2 version labels', () => {
  assert.equal(MODEL_85_VERSION, '8.8.2');
  assert.equal(DEFAULT_SCORING_MODEL, '8.8.2');
  assert.equal(SCORE_MODEL_VERSION, 'screening-8.8.2');
  assert.equal(ESTIMATION_VERSION, 'screening-8.8.2');
  assert.equal(normaliseScoringModel('8.8.1'), '8.8.2');
});

test('8.8.2 grass card facts match land accounting', () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  const grass = vm.site.grass;
  const land = A.estimate.procurement.landAccounting;
  const book = A.estimate.procurement.selected;
  assert.equal(grass.facts.length, 6);
  assert.equal(grass.landNeededAcres, A.needs.acres);
  assert.equal(grass.cultivatedAcres.base, land.cultivatedAcres.base);
  assert.equal(grass.procurableAcres.base, land.interestedAcres.base);
  assert.ok(Number.isFinite(grass.openAcres));
  assert.equal(grass.supplyCover, book.coverage);
  assert.equal(grass.deliveredPerT, book.deliveredPerT);
  assert.match(grass.note, /cultivated land/);
  assert.doesNotMatch(grass.note, /farmland/);
  assert.equal(grass.coverDefinition, SUPPLY_COVER_DEFINITION);
  const html = siteHTML(vm, A, { grass: '<details id="m88-detail-feed" class="sec"><summary><span class="sec-t">Napier procurement and land</span></summary><div class="sec-b">land</div></details>' });
  assert.match(html, /m88-grass-facts/);
  assert.match(html, /Supply cover = usable grass supply after water and competing plants/);
  assert.match(html, /Land headroom/);
  assert.match(html, /m88-toc/);
  assert.match(html, /#m88-detail-feed/);
});

test('8.8.2 Pin A best size names binding limit', async () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
  const rows = await buildScenarioRows({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place, workbenchRows: rows });
  const best = vm.money.bestSize;
  assert.ok(best?.tpd, 'expected a recommended TPD');
  assert.equal(best.tpd, 20);
  assert.match(best.bindingLimit, /Grass limits you to 20 t\/day/);
  const money = moneyHTML(vm, A);
  assert.match(money, /Best size for this site/);
  assert.match(money, /Grass limits you to 20 t\/day/);
  assert.match(money, /Use this size \(20 t\/day\)|This is already your plant size/);
  assert.match(money, /Supply cover/);
  assert.doesNotMatch(money, />Grass cover</);
});

test('8.8.2 fold depth under Site Everything we checked is ≤2', () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  // Simulate feasibility bags: outer m88-more + one subfold, bodies already flattened.
  const bag = `<details class="sec m88-subfold" id="m88-detail-feed" data-sec="feed"><summary><span class="sec-t">Napier procurement and land</span></summary><div class="sec-b"><div class="m88-unpacked"><h4 class="m88-unpacked-title">Zones</h4><p>flat</p></div></div></details>`;
  const html = siteHTML(vm, A, { gas: bag, grass: bag, water: bag, power: bag, plot: bag });
  assert.ok(maxDetailsDepth(html) <= 2, `fold depth ${maxDetailsDepth(html)} > 2`);
});

test('8.8.2 legacy Napier score only in Workings', () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, live, an, null, {});
  const siteProc = procurementHTML(A.estimate, A.inputs);
  assert.doesNotMatch(siteProc, /Napier score scrutiny/);
  assert.doesNotMatch(siteProc, /Legacy Napier suitability \(not used in the score\)/);
  assert.doesNotMatch(siteProc, /<th>Napier score<\/th>|<th>Legacy score<\/th>/);
  const legacy = legacyNapierScoreHTML(A.estimate, A.inputs);
  assert.match(legacy, /Legacy Napier suitability \(not used in the score\)/);
  const vm = analysisViewModel(A, { place: live.place });
  const workings = workingsHTML(vm, A, { assumptions: legacy });
  assert.match(workings, /Legacy Napier suitability \(not used in the score\)/);
});

test('8.8.2 industries render as one sortable table', () => {
  const rows = [
    { id: 'a', name: 'Alpha Sugar', distanceKm: 3.2, profile: { category: 'sugar', label: 'Sugar processing', role: 'feedstock', residues: 'Press mud', caution: 'x' }, status: 'operating', activity: 'sugar', capacityText: '5000 TCD', capacityTpd: null, evidence: [{ sourceId: 'apiic', url: 'https://example.com' }], point: [80.25, 16.88] },
    { id: 'b', name: 'Beta Textiles', distanceKm: 1.1, profile: { category: 'thermal', label: 'Industrial thermal user', role: 'buyer', residues: 'none', caution: 'y' }, status: 'allotted', activity: 'textile', capacityText: null, capacityTpd: null, evidence: [], point: [80.26, 16.89] },
  ];
  const html = industryHTML({ sources: [], truncated: false }, rows, { sort: 'km', dir: 'asc' });
  assert.match(html, /industry-table/);
  assert.match(html, /data-industry-sort="name"/);
  assert.match(html, /data-industry-export/);
  assert.doesNotMatch(html, /<details class="source-card">/);
  assert.ok(html.indexOf('Beta Textiles') < html.indexOf('Alpha Sugar'));
});
