import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { decisionHTML, shellTopBarHTML, workingsHTML } from '../src/ui/screens.js';
import { parseLatLon } from '../src/lib/geo.js';
import { ANALYSIS_TASKS } from '../src/analysis-progress.js';
import { MODEL_85_VERSION, normaliseScoringModel } from '../src/config/scoring-mode.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(HERE, '../src/ui/model88.css'), 'utf8');
const searchSrc = readFileSync(path.join(HERE, '../src/search.js'), 'utf8');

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
  const A = evaluateSite({
    tpd: 15, scoringModel: '9.0', pinLandClass: 40,
    habitation: { km: 2.1, basis: 'building' }, habitationKm: 2.1, habitationBasis: 'building', villageKm: 2.1,
  }, live, an, null, {});
  return { A, live, an };
}

function progressWithLoading(nLoading = 4, nUnavailable = 0) {
  const tasks = ANALYSIS_TASKS.map(([id, label], i) => {
    let state = 'ready';
    if (i < nLoading) state = 'loading';
    else if (i < nLoading + nUnavailable) state = 'unavailable';
    return { id, label, state, message: state === 'unavailable' ? 'timeout' : '' };
  });
  const settled = tasks.filter(t => ['ready', 'partial', 'unavailable', 'skipped'].includes(t.state)).length;
  return {
    tasks, settled, total: tasks.length, gaps: nUnavailable, skipped: 0,
    complete: settled === tasks.length, calculating: false, active: nLoading > 0,
  };
}

test('8.8.1 version labels', () => {
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.3.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.3.1');
  assert.equal(normaliseScoringModel('8.8'), '9.3.1');
});

test('8.8.1 title: place once; fallback Pinned site · coords; never double coords', () => {
  const { A, live } = pinA();
  const withPlace = analysisViewModel(A, { place: live.place });
  assert.match(shellTopBarHTML(withPlace, { pt: [80.249547, 16.883371] }), /Subbayagudem · 16\.8834, 80\.2495/);
  assert.doesNotMatch(shellTopBarHTML(withPlace, { pt: [80.249547, 16.883371] }), /16\.8834, 80\.2495.*16\.883/);

  const noPlace = analysisViewModel(A, { place: {} });
  const fallback = shellTopBarHTML(noPlace, { pt: [80.249547, 16.883371] });
  assert.match(fallback, /Pinned site · 16\.8834, 80\.2495/);
  assert.equal((fallback.match(/16\.8834, 80\.2495/g) || []).length, 1);

  // Coord-looking opts.title must not duplicate coordinates in the title line
  const dup = shellTopBarHTML(noPlace, { pt: [80.249547, 16.883371], title: '16.883371, 80.249547' });
  const placeLine = dup.match(/m88-place">([^<]+)/)?.[1] || '';
  assert.equal(placeLine, 'Pinned site · 16.8834, 80.2495');
  assert.doesNotMatch(placeLine, /16\.883371/);
});

test('8.8.1 search: lat, lon with or without space; Enter and Search button open pin', () => {
  assert.deepEqual(parseLatLon('16.883371, 80.249547'), [80.249547, 16.883371]);
  assert.deepEqual(parseLatLon('16.883371,80.249547'), [80.249547, 16.883371]);
  assert.match(searchSrc, /export async function submitSearch/);
  assert.match(searchSrc, /parseLatLon\(value\)/);
  assert.match(searchSrc, /e\.key==='Enter'[\s\S]*submitSearch/);
  assert.match(searchSrc, /\$\('#btn-search'\)\.onclick[\s\S]*submitSearch/);
  assert.match(searchSrc, /if\(r\.type==='coord'\)[\s\S]*showPoint\(r\.pt,null\)/);
});

test('8.8.1 workings factors: plain first line, grey scale second; wrap in cell', () => {
  const { A, live } = pinA();
  const vm = analysisViewModel(A, { place: live.place });
  const html = workingsHTML(vm, A);
  assert.match(html, /m88-factor-plain/);
  assert.match(html, /m88-scale/);
  assert.match(html, /<span class="m88-factor-plain">[\s\S]*?<\/span><span class="m88-scale">/);
  assert.match(css, /\.m88-factor-list li\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.m88-factor-list \.m88-scale\s*\{[^}]*display:\s*block/);
  assert.match(css, /\.m88-build td:last-child\s*\{[^}]*overflow-wrap:\s*anywhere/);
});

test('Model 9.0: loading hides score/verdict and shows Checking live sources', () => {
  const { A, live } = pinA();
  const progress = progressWithLoading(4, 0);
  progress.complete = false;
  const vm = analysisViewModel(A, { place: live.place, progress });
  assert.match(vm.decision.headline, /Checking sources/);
  assert.equal(vm.decision.score, null);
  assert.equal(vm.decision.outcome, null);
  assert.ok(vm.shell.sourcesLoading >= 4);
  const html = decisionHTML(vm, A);
  // Decision UI copy must not present source-check n/N as Evidence (proofs/11 only).
  assert.match(html, /Checking live sources/);
  assert.doesNotMatch(html, /data-feature="decision-gauge-evidence"/);
  assert.doesNotMatch(html, /out of 100/);
});

test('Model 9.0: settled sources (including unavailable) show band verdict', () => {
  const { A, live } = pinA();
  const progress = progressWithLoading(0, 1);
  progress.complete = true; // settled including unavailable
  const vm = analysisViewModel(A, { place: live.place, progress });
  // Before (e7dbc6c, no habitationKm on evaluateSite): vmScore null, headline "Not yet verified: setback".
  // After: pinA() passes habitationKm 2.1 (setback pass) → score 77, "Feasible with conditions".
  assert.equal(A.score.score, 77);
  assert.equal(vm.decision.score, 77);
  assert.equal(vm.decision.outcome, 'Feasible with conditions');
  assert.equal(vm.decision.headline, 'Feasible with conditions');
  assert.doesNotMatch(vm.decision.headline, /Checking sources/);
});
