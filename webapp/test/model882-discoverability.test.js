/**
 * Model 8.8.2 discoverability: grass tiles = land accounting, Pin A best-size binding limit,
 * fold depth ≤2 under Site "Everything we checked".
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { buildScenarioRows } from '../src/scenario-workbench.js';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { analysisViewModel, SUPPLY_COVER_DEFINITION } from '../src/ui/view-model.js';
import { moneyHTML, siteHTML, workingsHTML, bestSizeHTML, shellTopBarHTML } from '../src/ui/screens.js';
import { MODEL_85_VERSION, DEFAULT_SCORING_MODEL, normaliseScoringModel } from '../src/config/scoring-mode.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { legacyNapierScoreHTML, procurementHTML } from '../src/procurement-ui.js';
import { industryHTML } from '../src/industry-ui.js';

const css = readFileSync(new URL('../src/ui/model88.css', import.meta.url), 'utf8');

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
  assert.equal(MODEL_85_VERSION, '9.1.1');
  assert.equal(DEFAULT_SCORING_MODEL, '9.1.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.1.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.1.1');
  assert.equal(normaliseScoringModel('8.8.1'), '9.1.1');
});

test('8.8.2 grass card facts match land accounting', () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  const grass = vm.site.grass;
  const land = A.estimate.procurement.landAccounting;
  const book = A.estimate.procurement.selected;
  assert.equal(grass.facts.length, 8); // Model 8.9 adds liquid-manure + competition tiles
  assert.match(grass.facts.map(f => f.value).join(' '), /Liquid manure|Other plants could claim/i);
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
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
  const rows = await buildScenarioRows({ tpd: 15, scoringModel: '9.0', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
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

test('8.8.2 best-size loading wrapper is replaceable when workbench rows arrive', async () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
  const loadingVm = analysisViewModel(A, { place: live.place, workbenchRows: null });
  assert.equal(loadingVm.money.sizes, null);
  const loading = bestSizeHTML(loadingVm);
  assert.match(loading, /id="m88-money-best-size"/);
  assert.match(loading, /Comparing plant sizes for this route/);

  // Same path feasibility.js uses: find #m88-money-best-size and replace outerHTML.
  const host = { innerHTML: `<div>${loading}<div data-m88-sizes></div></div>` };
  const rows = await buildScenarioRows({ tpd: 15, scoringModel: '9.0', pinLandClass: 40, deliveryMode: 'trunk' }, live, an, null, {});
  const readyVm = analysisViewModel(A, { place: live.place, workbenchRows: rows });
  const found = /id="m88-money-best-size"/.test(host.innerHTML);
  assert.equal(found, true);
  host.innerHTML = host.innerHTML.replace(
    /<section id="m88-money-best-size"[\s\S]*?<\/section>/,
    bestSizeHTML(readyVm),
  );
  assert.match(host.innerHTML, /Best size for this site/);
  assert.match(host.innerHTML, /\d[\d,]*(?:\.\d+)?\s*t\/day/);
  assert.match(host.innerHTML, /Grass limits you to 20 t\/day/);
});

test('8.8.2 top bar: title above controls; buttons/labels nowrap (900 and 1280)', () => {
  assert.match(css, /\.m88-topbar-id\s*\{[^}]*flex:\s*1\s+1\s+100%/);
  assert.match(css, /\.m88-topbar \.m88-btn[\s\S]*?white-space:\s*nowrap/);
  assert.match(css, /\.m88-topbar \.m88-size[\s\S]*?white-space:\s*nowrap/);
  assert.match(css, /\.m88-actions, \.m88-heading, \.m88-topbar/);
  assert.doesNotMatch(css, /@container m88-shell \(min-width: 900px\)\s*\{[\s\S]*?\.m88-topbar[\s\S]*?flex-wrap:\s*nowrap/);

  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  const bar = shellTopBarHTML(vm, { pt: an.pt });
  assert.match(bar, /m88-topbar-id[\s\S]*m88-actions/);

  // Layout proof at 900 and 1280 when Chrome is available.
  if (!process.env.CHROME_BIN) return;
  const tmp = mkdtempSync(join(tmpdir(), 'atlas-topbar-'));
  try {
    const body = [1280, 900].map(width =>
      `<div style="width:${width}px"><div class="m88-shell" data-width="${width}">${bar}</div></div>`).join('');
    const file = join(tmp, 'topbar.html');
    writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>body{margin:0}${css.replace(/^@import[^\n]+/, '')}</style>${body}
      <script>
        const failures = [];
        for (const root of document.querySelectorAll('.m88-shell')) {
          const width = Number(root.dataset.width);
          const place = root.querySelector('.m88-place');
          const actions = root.querySelector('.m88-topbar .m88-actions');
          if (!place || !actions) { failures.push(width + ': missing place/actions'); continue; }
          const pr = place.getBoundingClientRect(), ar = actions.getBoundingClientRect();
          if (pr.bottom > ar.top + 1) failures.push(width + ': title not above controls');
          for (const el of actions.querySelectorAll('.m88-btn, .m88-size, .m88-export-menu > summary')) {
            const cs = getComputedStyle(el);
            if (cs.whiteSpace !== 'nowrap') failures.push(width + ': missing nowrap on ' + el.className);
            if (el.scrollWidth > el.clientWidth + 1) failures.push(width + ': text clipped/wrapped in ' + (el.textContent || '').trim().slice(0, 40));
          }
        }
        document.body.textContent = 'TOPBAR_RESULT:' + JSON.stringify(failures);
      </script>`);
    const run = spawnSync(process.env.CHROME_BIN, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--disable-background-networking', '--no-first-run', `--user-data-dir=${join(tmp, 'profile')}`, '--window-size=1440,900', '--dump-dom', pathToFileURL(file).href],
    { encoding: 'utf8', timeout: 45000 });
    const result = run.stdout?.match(/<body>TOPBAR_RESULT:(.*?)<\/body>/s)?.[1];
    assert.equal(result, '[]', result || run.stderr?.slice(-500) || run.error?.message);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('8.8.2 fold depth under Site Everything we checked is ≤2', () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  // Simulate feasibility bags: outer m88-more + one subfold, bodies already flattened.
  const bag = `<details class="sec m88-subfold" id="m88-detail-feed" data-sec="feed"><summary><span class="sec-t">Napier procurement and land</span></summary><div class="sec-b"><div class="m88-unpacked"><h4 class="m88-unpacked-title">Zones</h4><p>flat</p></div></div></details>`;
  const html = siteHTML(vm, A, { gas: bag, grass: bag, water: bag, power: bag, plot: bag });
  assert.ok(maxDetailsDepth(html) <= 2, `fold depth ${maxDetailsDepth(html)} > 2`);
});

test('8.8.2 legacy Napier score only in Workings', () => {
  const live = pinALive(), an = pinAAnalysis();
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, live, an, null, {});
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
