import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import fs from 'node:fs/promises';
import zlib from 'node:zlib';
import { refreshSources } from '../api/refresh.js';

let ui;
const data = new Map();
const events = [];

function setup() {
  data.clear();
  events.length = 0;
  globalThis.localStorage = {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
  const listeners = new Map();
  globalThis.document = {
    activeElement: null,
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener(t, fn) { listeners.set(t, (listeners.get(t) || []).filter(f => f !== fn)); },
    dispatchEvent(ev) { events.push(ev.type); for (const fn of listeners.get(ev.type) || []) fn(ev); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  globalThis.CustomEvent = class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  ui.app.map = { getSource() { return { setData() {} }; }, getLayer() { return false; } };
  ui.app.states = [];
  ui.app.ga = {};
  ui.app.raw = {};
  ui.app.cfg = {};
  ui.app.facets = {};
  ui.app.range = {};
  ui.app.manifest = null;
  for (const id of ['plants', 'ipsv', 'cng', 'mother', 'cgs', 'sites']) {
    ui.app.raw[id] = { type: 'FeatureCollection', features: [] };
    ui.app.cfg[id] = { render: 'circle' };
  }
  ui.resetScoringModelOverride();
  ui.clearSnapshotCache();
  globalThis.fetch = async () => new Response('Not found', { status: 404 });
}

before(async () => {
  await build({
    logLevel: 'silent',
    build: { ssr: 'test/harness.js', outDir: 'test/.runtime81a', emptyOutDir: true },
    ssr: { noExternal: true },
  });
  ui = await import('./.runtime81a/harness.js');
});

after(async () => {
  await fs.rm(new URL('./.runtime81a', import.meta.url), { recursive: true, force: true });
});

test('scoring model defaults to 8.3, toggles safely to 7.3l, and flags saved version mismatches', () => {
  setup();
  assert.equal(ui.getScoringModel(), '8.3');
  assert.equal(ui.activeModelVersion(), '8.3');

  const r83 = ui.evaluateSite({ lat: 16.912, lon: 80.401 }, {}, { score: 80 });
  assert.equal(r83.score.modelVersion, '8.3');
  assert.equal(r83.estimate.version, '8.3');

  ui.setScoringModel('7.3l');
  assert.equal(ui.getScoringModel(), '7.3l');
  assert.equal(ui.activeModelVersion(), 'screening-7.3l');
  assert.ok(events.includes('scoring-model-changed'));
  // Legacy '8.1' / '8.2' store / radio values normalise to 8.3
  assert.equal(ui.normaliseScoringModel('8.1'), '8.3');
  assert.equal(ui.normaliseScoringModel('8.2'), '8.3');
  assert.equal(ui.normaliseScoringModel('7.3k'), '7.3l');

  ui.setScoringModel('8.3');
  const r81 = ui.evaluateSite({ lat: 16.912, lon: 80.401 }, {}, { score: 80 });
  assert.equal(r81.score.modelVersion, '8.3');
  assert.equal(r81.estimate.version, '8.3');

  // Saved under 7.3l while 8.3 is active -> flagged for reassessment
  ui.setScoringModel('7.3l');
  const r73 = ui.evaluateSite({ lat: 16.912, lon: 80.401, scoringModel: '7.3l' }, {}, { score: 80 });
  assert.equal(r73.score.modelVersion, 'screening-7.3l');
  ui.setScoringModel('8.3');
  const nowIso = new Date().toISOString();
  const legacySaved = ui.savedAssessment({
    inputs: { tpd: 15 },
    snapshot: { assessedAt: nowIso, score: r73.score.score, modelVersion: 'screening-7.3l', inputs: r73.inputs, economics: r73.economics, estimation: r73.estimate },
  });
  assert.equal(legacySaved.current, false);
  assert.equal(legacySaved.status, 'Older model — reassess');

  // Saved under 8.3 while 8.3 is active -> current
  const fresh81 = ui.savedAssessment({
    inputs: { tpd: 15 },
    snapshot: { assessedAt: nowIso, score: r81.score.score, modelVersion: '8.3', inputs: r81.inputs, economics: r81.economics, estimation: r81.estimate },
  });
  assert.equal(fresh81.current, true);
});

test('Settings modal renders Scoring model toggle & Data & sources manifest badges', () => {
  setup();
  const now = Date.parse('2026-11-30T12:00:00Z');
  ui.app.manifest = {
    datasets: {
      gobardhan: { dataset: 'gobardhan', cadence: 'weekly', fetchedAt: '2026-11-30T08:00:00Z', records: 1602, checksum: 'abcdef123456', status: 'ok', sourceUrl: 'https://gobardhan.gov.in/', licence: 'Public' },
      buildings: { dataset: 'buildings', cadence: 'quarterly', fetchedAt: '2025-01-01T00:00:00Z', records: 0, tiles: 0, checksum: '11223344', status: 'partial', sourceUrl: 'https://sites.research.google/open-buildings/', licence: 'CC BY-4.0' },
    },
  };
  const tableHtml = ui.renderDataSourcesHTML(ui.app.manifest, now);
  assert.match(tableHtml, /gobardhan/);
  assert.match(tableHtml, /1,602 records/);
  assert.match(tableHtml, /ok · 4h ago/);
  assert.match(tableHtml, /Missing · defaults/);
  assert.match(tableHtml, /Live \+ per-site snapshot/);

  const stub = () => ({ innerHTML: '', textContent: '', value: '', disabled: false, classList: { add() {}, remove() {} } });
  const els = {
    '#modal': stub(),
    '#modal-body': stub(),
    '#datagov-check': stub(),
    '#research-provider': stub(),
    '#save-research-pass': stub(),
    '#refresh-data': stub(),
    '#refresh-site-data': stub(),
    '#portal-import': stub(),
    '#route-weights-reset': stub(),
    '#route-weight-shares': stub(),
    '#toast': stub(),
  };
  const radio73 = { value: '7.3l', onchange: null };
  const radio82 = { value: '8.3', onchange: null };
  const weightInputs = ['trunk', 'cgd', 'cascade'].map(m => ({ dataset: { routeWeight: m }, value: '1', onchange: null }));
  document.querySelector = sel => els[sel] || null;
  document.querySelectorAll = sel => sel === 'input[name="scoring-model"]' ? [radio73, radio82] : sel === '[data-route-weight]' ? weightInputs : [];

  ui.showSettings();
  const modalBody = els['#modal-body'].innerHTML;
  assert.match(modalBody, /Scoring model/);
  assert.match(modalBody, /name="scoring-model" value="8\.3" checked/);
  assert.match(modalBody, /name="scoring-model" value="7\.3l"/);
  assert.match(modalBody, /Data &amp; sources/);
  assert.match(modalBody, /Refresh GOBARdhan \/ network data/);
  assert.match(modalBody, /Route weights \(8\.3\)/);
  assert.match(modalBody, /data-route-weight="trunk"/);
  assert.match(modalBody, /Trunk injection 33% · CGD DC unit 33% · Cascade to a station 33%/);
  weightInputs[0].value = '2'; weightInputs[0].onchange();
  assert.match(els['#route-weight-shares'].textContent, /Trunk injection 50%/);
  els['#route-weights-reset'].onclick();
  assert.match(els['#route-weight-shares'].textContent, /Trunk injection 33%/);

  // Simulate user flipping the Scoring model radio to 8.3
  radio82.onchange({ target: { value: '8.3' } });
  assert.equal(ui.getScoringModel(), '8.3');
});

test('per-saved-site liveSnapshots persist, import cleanly and hydrate offline without throwing', async () => {
  setup();
  globalThis.fetch = async () => { throw new Error('Fixture offline'); };
  const sampleLive = {
    flood: { occurrencePct: 5, hand: 8, partial: false, asOf: '2026-11-30' },
    gw: { stations: [{ id: 'W1', name: 'Well 1', d: 1.2, lat: 16.89, lon: 80.25, latest: { depth: 8.4, t: '2026-11-30' } }], category: 'Safe', checkedAt: '2026-11-30' },
    soil: { texture: 'Clay loam', phh2o: 7.4, checked_at: '2026-11-30' },
    rain: { mean: 910, min: 700, max: 1100, et0: 1400, years: '2016–2025', monthly: Array(12).fill(75), mean_annual_mm: 910, through: '2026-11-30' },
    routes: { routes: [{ id: 'gas-cng', roadKm: 4.8 }], checked_at: '2026-11-30' },
  };
  const extracted = ui.extractSiteLiveSnapshots(sampleLive);
  assert.deepEqual(Object.keys(extracted).sort(), ['flood', 'groundwater', 'routes', 'soil', 'weather']);

  // Persist into site record
  data.set('cbg-atlas:userSites', JSON.stringify([{ id: 's1', name: 'Site B', lat: 16.887, lon: 80.243, inputs: { tpd: 15 } }]));
  assert.equal(ui.persistScenario('s1', { tpd: 15 }, { score: 78 }, extracted), true);
  const saved = JSON.parse(data.get('cbg-atlas:userSites'))[0];
  assert.equal(saved.liveSnapshots.groundwater.data.stations[0].latest.depth, 8.4);

  // Import preserves liveSnapshots
  const imported = ui.importSiteRecords({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [80.3, 16.9] }, properties: { name: 'Imported', liveSnapshots: extracted } }],
  });
  assert.equal(imported.sites[0].liveSnapshots.soil.data.texture, 'Clay loam');

  // Offline hydration on mountFeasibility
  const el = { isConnected: true, innerHTML: '', addEventListener() {}, querySelector() { return null; } };
  ui.mountFeasibility(el, [80.243, 16.887], { siteId: 's1', analysis: { score: 80 } });
  await new Promise(r => setTimeout(r, 20));
  assert.match(el.innerHTML, /Automatic estimate/);
  el._dispose();
  await new Promise(r => setTimeout(r, 20));

  // Direct hydrate helper marks offline saved snapshots as stale + fromSnapshot
  const freshLive = {};
  assert.equal(ui.hydrateLiveFromSnapshots(freshLive, extracted), true);
  assert.equal(freshLive.gw.stale, true);
  assert.equal(freshLive.gw.fromSnapshot, true);
  assert.equal(freshLive.rain.mean_annual_mm, 910);
});

test('browser gzipped grid loader decodes .json.gz tiles cleanly and falls back when 404', async () => {
  setup();
  const payload = { tile: 'N1675_E08025', cells: [{ i: 1, j: 2, count: 44 }] };
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload)));
  globalThis.fetch = async url => {
    if (String(url).includes('N1675_E08025.json.gz')) {
      return new Response(gz, { status: 200, headers: { 'content-type': 'application/gzip' } });
    }
    return new Response('Missing', { status: 404 });
  };
  const hit = await ui.loadGridTile('buildings', 80.401, 16.912, { force: true });
  assert.equal(hit.tileId, 'N1675_E08025');
  assert.equal(hit.data.cells[0].count, 44);
  const miss = await ui.loadGridTile('buildings', 79.1, 15.1, { force: true });
  assert.equal(miss, null);
});

test('api/refresh stays within 12 Vercel Hobby functions and returns normalized snapshots & manifestUpdates', async () => {
  const apiFiles = (await fs.readdir(new URL('../api', import.meta.url))).filter(f => f.endsWith('.js'));
  assert.ok(apiFiles.length <= 12, `Expected <= 12 top-level Vercel API files, got ${apiFiles.length}: ${apiFiles.join(', ')}`);

  const prevFetch = globalThis.fetch;
  const raw = JSON.parse(await fs.readFile(new URL('../../data/gobardhan/gobardhan_locator_raw.json', import.meta.url), 'utf8'));
  globalThis.fetch = async url => {
    const s = String(url);
    if (s.includes('/public/locator')) return Response.json(raw);
    if (s.includes('MeghaGas')) {
      return Response.json({ features: [{ attributes: { ro_name: 'Kodad CNG', ga_name: 'cgd_nalgonda', latitude: 16.99, longitude: 79.96, status: 'OPERATIONAL' } }] });
    }
    return new Response('<html></html>', { status: 200 });
  };
  try {
    const res = await refreshSources();
    assert.ok(res.snapshots.gobardhan);
    assert.ok(res.snapshots.cgd_stations);
    assert.ok(res.snapshots.ga_station_absorption);
    assert.ok(res.manifestUpdates.some(m => m.dataset === 'gobardhan'));
    assert.ok(res.manifestUpdates.some(m => m.dataset === 'cgd_stations'));
    assert.ok(res.manifestUpdates.some(m => m.dataset === 'ga_station_absorption'));
  } finally {
    globalThis.fetch = prevFetch;
  }
});
