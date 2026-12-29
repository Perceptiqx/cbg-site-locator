/**
 * P1 — site analysis speed: queue, static bypass, cache keys, partial responses, provisional label.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteJob, siteFetch, isStaticSiteUrl, SITE_JOB_LIMIT } from '../src/lib/request-queue.js';
import { scoreInputsReady, moneyInputsFinal, stillLoadingLabels, provisionalLabel } from '../src/lib/verdict-ready.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { decisionHTML } from '../src/ui/screens.js';
import { json, fail, coordCacheKey, roundCoord, isPartialResponse, CACHE_7D, CACHE_1D } from '../api/_lib/util.js';
import { cacheCoordParams, round01 } from '../src/lib/cache-coords.js';
import { defaultLoanStructure, evaluateLoanStructure } from '../src/loan-structure.js';
import { GET as placeGET } from '../api/place.js';
import { _test as mandalTest } from '../api/_lib/mandal-lookup.js';
import { gwCategoryAt, setGwCategoryData } from '../src/gw-category.js';
import { evaluateSite } from '../src/assessment.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { loadFixture } from './golden/load-fixture.js';
import LIBRARY from '../public/data/feedstock_library.json' with { type: 'json' };
import { GAIL_OFFTAKE, SNAPSHOT_STALE_DAYS, COMPRESSION_PAY, OFFTAKE_COSTING_81, APTG_GRID_BBOX, APTG_TILE_DEG, GRID_CELL_M } from '../src/config/boot-constants.js';
import { GAIL_OFFTAKE as GAIL_FROM_MODEL } from '../src/config/model-config.js';
import { app } from '../src/app.js';
import { autoFrameSite, enterSiteMode, exitSiteMode, siteCameraMovedSinceFrame } from '../src/map-modes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const PINS = JSON.parse(fs.readFileSync(path.join(HERE, '../tests/golden/pins.json'), 'utf8')).pins;
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

test('boot constants match feedstock_library.json and share the model object', () => {
  assert.deepEqual(GAIL_OFFTAKE, LIBRARY.globals.gail_offtake.value);
  assert.deepEqual(SNAPSHOT_STALE_DAYS, LIBRARY.globals.snapshot_stale_days.value);
  assert.deepEqual(COMPRESSION_PAY, LIBRARY.globals.compression_pay_inr_per_kg.value);
  assert.deepEqual(OFFTAKE_COSTING_81, LIBRARY.globals.offtake_costing_81.value);
  assert.deepEqual(APTG_GRID_BBOX, LIBRARY.globals.aptg_grid_bbox.value);
  assert.equal(APTG_TILE_DEG, LIBRARY.globals.aptg_tile_deg.value);
  assert.deepEqual(GRID_CELL_M, LIBRARY.globals.grid_cell_m.value);
  assert.equal(GAIL_FROM_MODEL, GAIL_OFFTAKE);
});

test('siteJob limit is 10 concurrent live jobs', async () => {
  assert.equal(SITE_JOB_LIMIT, 10);
  let active = 0, max = 0;
  await Promise.all(Array.from({ length: 12 }, () => siteJob(async () => {
    active++; max = Math.max(max, active);
    await new Promise(r => setTimeout(r, 5));
    active--;
  })));
  assert.equal(max, 10);
});

test('static files bypass siteJob', async () => {
  assert.equal(isStaticSiteUrl('/data/napier/index.json'), true);
  assert.equal(isStaticSiteUrl('data/gw_category_ap_tg.json'), true);
  assert.equal(isStaticSiteUrl('/data/snapshots/gobardhan.json'), true);
  assert.equal(isStaticSiteUrl('/api/soil?lat=16.88&lon=80.25'), false);
  let queued = 0;
  const blockers = Array.from({ length: 6 }, () => siteJob(() => new Promise(r => setTimeout(r, 40))));
  const t0 = Date.now();
  await siteFetch('/data/napier/index.json', async () => { queued++; return 1; });
  assert.equal(queued, 1);
  assert.ok(Date.now() - t0 < 30, 'static fetch must not wait for the live queue');
  await Promise.all(blockers);
});

test('cache key rounds coordinates to 0.01°', () => {
  assert.equal(roundCoord(16.883371), 16.88);
  assert.equal(roundCoord(80.249547), 80.25);
  assert.equal(coordCacheKey([80.249547, 16.883371]), '80.25,16.88');
  assert.equal(coordCacheKey([80.254, 16.884]), coordCacheKey([80.249547, 16.883371]));
  assert.equal(round01(16.883371), 16.88);
  assert.deepEqual(cacheCoordParams([80.249547, 16.883371]), { lat: '16.88', lon: '80.25' });
});

test('json does not cache errors, timeouts or partial responses', async () => {
  const ok = json({ ph: 6.5, partial: false }, { cache: CACHE_7D, swr: CACHE_7D });
  assert.match(ok.headers.get('cache-control'), /s-maxage=604800/);
  assert.match(ok.headers.get('cache-control'), /stale-while-revalidate=604800/);
  const partial = json({ stations: [], partial: true, errors: ['India-WRIS timed out'] }, { cache: CACHE_7D });
  assert.equal(partial.headers.get('cache-control'), 'no-store');
  const err = fail('timed out', 502);
  assert.equal(err.headers.get('cache-control'), 'no-store');
  assert.equal(isPartialResponse({ partial: true }), true);
  assert.equal(isPartialResponse({ errors: ['x'] }), true);
  assert.equal(isPartialResponse({ stale: true }), true);
  const day = json({ routes: [] }, { cache: CACHE_1D, swr: CACHE_1D });
  assert.match(day.headers.get('cache-control'), /s-maxage=86400/);
});

test('provisional label appears then disappears when money inputs are final', () => {
  const pinA = PINS.find(p => p.id === 'A');
  const fix = loadFixture(pinA.id);
  const live = { ...fix.live };
  const A = evaluateSite({ tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class }, live, fix.analysis, null, {});
  const loading = {
    tasks: [{ id: 'soil', label: 'Soil', state: 'loading' }, { id: 'gw', label: 'Groundwater', state: 'loading' }],
    settled: 8, total: 11, complete: false,
  };
  const provisional = analysisViewModel(A, {
    progress: loading, scoreReady: true, moneyFinal: false, stillLoading: ['Soil', 'Flood screen'],
  });
  assert.doesNotMatch(provisional.decision.headline, /Provisional|loading/i);
  assert.match(provisional.decision.reason, /Still checking: Soil, Flood screen/);
  assert.ok(provisional.decision.score != null);
  assert.equal(provisional.decision.moneyFinal, false);
  const html = decisionHTML(provisional, A);
  assert.match(html, /Still checking: Soil, Flood screen/);
  assert.match(html, /bank-pack-disabled|disabled/);
  const done = analysisViewModel(A, {
    progress: { ...loading, complete: true, tasks: loading.tasks.map(t => ({ ...t, state: 'ready' })) },
    scoreReady: true, moneyFinal: true, stillLoading: [],
  });
  assert.doesNotMatch(done.decision.headline, /Provisional/);
  assert.equal(done.decision.moneyFinal, true);
  const scoreLive = {
    gw: { category: { category: 'Safe' } },
    gwWellsSnap: { fromSnapshot: true, stations: [] },
    buildings: { ready: true, openBuildings: [] },
    napierGrid: {}, land: {}, osm: {}, place: {}, rain: {}, soil: {}, flood: {}, utilities: {}, industries: { origin: 'live' },
  };
  assert.ok(scoreInputsReady({ live: scoreLive }));
  assert.equal(moneyInputsFinal({ live: scoreLive }), false);
  assert.match(provisionalLabel(2, ['Soil', 'Flood screen']), /Provisional — 2 sources still loading: Soil, Flood screen/);
  assert.ok(stillLoadingLabels(loading, { land: {}, osm: {}, place: {}, napierGrid: {} }).includes('Soil'));
});

function categoryOf(lon, lat) {
  const hit = gwCategoryAt(lon, lat);
  return hit ? `${hit.unit}|${hit.state}|${hit.category}` : null;
}

test('mandal API category matches original PIP for 16 golden pins and 200 random AP/TG points', async () => {
  for (const p of PINS) {
    const local = categoryOf(p.lon, p.lat);
    const r = await placeGET(new Request(`https://atlas.test/api/place?kind=mandal&lat=${p.lat}&lon=${p.lon}`));
    const body = await r.json();
    const api = body.category ? `${body.category.unit}|${body.category.state}|${body.category.category}` : null;
    assert.equal(api, local, `${p.id} category`);
  }
  let minx = 180, maxx = -180, miny = 90, maxy = -90;
  for (const f of MANDALS.features) {
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const poly of polys) for (const [x, y] of poly[0]) {
      minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
    }
  }
  let seed = 20261220;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  let n = 0, tries = 0;
  while (n < 200 && tries < 20000) {
    tries++;
    const lon = minx + rnd() * (maxx - minx);
    const lat = miny + rnd() * (maxy - miny);
    if (!mandalTest.mandalAt(lon, lat, MANDALS)) continue;
    const local = categoryOf(lon, lat);
    const r = await placeGET(new Request(`https://atlas.test/api/place?kind=mandal&lat=${lat}&lon=${lon}`));
    const body = await r.json();
    const api = body.category ? `${body.category.unit}|${body.category.state}|${body.category.category}` : null;
    assert.equal(api, local, `random ${lon.toFixed(5)},${lat.toFixed(5)}`);
    n++;
  }
  assert.equal(n, 200);
});

test('recorded-fixture water score part is unchanged for all 16 golden pins', () => {
  assert.equal(PINS.length, 16);
  for (const p of PINS) {
    const fix = loadFixture(p.id);
    const live = { ...fix.live };
    const cat = gwCategoryAt(p.lon, p.lat, { live: live.gw?.category || null });
    if (cat) live.gw = { ...(live.gw || {}), category: cat };
    const baseline = evaluateSite({ tpd: 15, scoringModel: '9.3.1', pinLandClass: fix.live.landcoverAtPin?.class }, fix.live, fix.analysis, null, {});
    const withWells = evaluateSite({ tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class }, live, fix.analysis, null, {});
    assert.ok(withWells.score?.parts?.water, `${p.id} water part`);
    assert.ok(Number.isFinite(withWells.score.parts.water.v), `${p.id} water value`);
    // Recorded fixtures keep today's water score when wells are present.
    assert.equal(withWells.score.parts.water.v, baseline.score.parts.water.v);
  }
  const pinA = PINS.find(p => p.id === 'A');
  const fix = loadFixture('A');
  const live = { ...fix.live };
  const cat = gwCategoryAt(pinA.lon, pinA.lat, { live: live.gw?.category || null });
  if (cat) live.gw = { ...(live.gw || {}), category: cat };
  const A = evaluateSite({ tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class }, live, fix.analysis, null, {});
  const chosen = (A.routes || []).find(r => r.chosen) || A.scoreInputs?.routePlan?.chosen;
  assert.equal(chosen?.id, 'blend-trunk-k9');
  assert.ok(Math.abs((chosen?.siteScore ?? A.score.score) - 86.8) <= 0.4, `Pin A score ${chosen?.siteScore ?? A.score.score}`);
  assert.ok(Math.abs((chosen?.margin ?? A.basisEconomics?.marginKg) - 25.38) <= 0.25, `Pin A margin ${chosen?.margin}`);
  const loan = evaluateLoanStructure(A.basisInputs || A.inputs, defaultLoanStructure(A.basisInputs || A.inputs));
  assert.ok(Math.abs(loan.badYearCover - 0.86) < 0.08, `Pin A cover ${loan.badYearCover}`);
});

test('livestock Overpass failure returns 200 partial instead of 502', async () => {
  const { GET: osm, _test: osmTest } = await import('../api/osm.js');
  const fetch = globalThis.fetch;
  osmTest.reset();
  osmTest.setForceOverpass(true);
  globalThis.fetch = async () => new Response('Busy', { status: 503 });
  try {
    const r = await osm(new Request('https://local/api/osm?lat=16.89&lon=80.24&parts=livestock&refresh=1&overpass=1'));
    const d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.partial, true);
    assert.equal(d.parts.livestock.ok, false);
    assert.equal(d.livestockCount, 0);
    assert.match(r.headers.get('cache-control') || '', /no-store/);
  } finally {
    globalThis.fetch = fetch;
    osmTest.reset();
  }
});

test('rain lookup is same-origin and summarises Open-Meteo daily series', async () => {
  const { GET: rainGET, _test: rainTest } = await import('../api/_lib/rain.js');
  const { GET: landcover } = await import('../api/landcover.js');
  rainTest.reset();
  const fetch = globalThis.fetch;
  const time = [], precipitation_sum = [], et0 = [];
  for (let y = 2016; y <= 2025; y++) {
    time.push(`${y}-01-15`, `${y}-07-15`);
    precipitation_sum.push(10, 90);
    et0.push(80, 120);
  }
  globalThis.fetch = async () => Response.json({ daily: { time, precipitation_sum, et0_fao_evapotranspiration: et0 } });
  try {
    const summarised = rainTest.summariseRain({ daily: { time, precipitation_sum, et0_fao_evapotranspiration: et0 } }, 2016, 2025);
    assert.equal(summarised.mean, 100);
    assert.equal(summarised.years, '2016-2025');
    const r = await landcover(new Request('https://local/api/landcover?kind=rain&lat=16.89&lon=80.24'));
    const d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.mean, 100);
    assert.equal(d.partial, undefined);
    const viaLib = await rainGET(new Request('https://local/api/landcover?kind=rain&lat=16.89&lon=80.24'));
    assert.equal((await viaLib.json()).mean, 100);
  } finally {
    globalThis.fetch = fetch;
    rainTest.reset();
  }
});

test('rain lookup failure is 200 partial and is not cached', async () => {
  const { GET: landcover } = await import('../api/landcover.js');
  const { _test: rainTest } = await import('../api/_lib/rain.js');
  rainTest.reset();
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('archive timeout'); };
  try {
    const r = await landcover(new Request('https://local/api/landcover?kind=rain&lat=16.88&lon=80.25'));
    const d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.partial, true);
    assert.equal(d.mean, null);
    assert.match(d.error, /Rainfall unavailable/);
    assert.match(r.headers.get('cache-control') || '', /no-store/);
  } finally {
    globalThis.fetch = fetch;
    rainTest.reset();
  }
});

test('checking shell keeps peek, tabs, Napier toggle, radius and URL sync', () => {
  const src = fs.readFileSync(path.join(HERE, '../src/feasibility.js'), 'utf8');
  const paint = src.slice(src.indexOf('const paintChecking'), src.indexOf('const render ='));
  assert.match(paint, /role="button"/);
  assert.match(paint, /tabsHTML\(selectedView\)/);
  assert.match(paint, /data-m88-action="toggle-napier-land"/);
  assert.match(paint, /data-m88-radius/);
  assert.match(paint, /\['compare', 'Compare'/);
  assert.match(paint, /data-analysis-view="\$\{id\}"/);
  assert.match(paint, /applyAnalysisView\(el, selectedView\)/);
  assert.match(paint, /syncAtlasState\(\{pin:pt,tab:selectedView/);
  assert.doesNotMatch(paint, /decision-gauge-score/);
});

test('same-site remount keeps layers chrome, camera and the painted analysis shell', () => {
  const panel = fs.readFileSync(path.join(HERE, '../src/panel.js'), 'utf8');
  const product = fs.readFileSync(path.join(HERE, '../src/product.js'), 'utf8');
  const main = fs.readFileSync(path.join(HERE, '../src/main.js'), 'utf8');
  assert.match(panel, /showPoint\(s\.point, null, \{ keepPin: true \}\)/);
  assert.match(panel, /keepFeas = keepShell && alreadyOpen && html === '<div id="feas"><\/div>'/);
  assert.match(panel, /open\('<div id="feas"><\/div>', \{ keepShell: sameSite \}\)/);
  assert.match(panel, /detail: \{ remount: alreadyOpen \}/);
  assert.match(panel, /if \(!keepShell\) \{/);
  assert.match(panel, /m88-shell/);
  assert.match(main, /waitForBasemapTiles\(8000, map\)/);
  assert.match(main, /refreshWhenReady/);
  assert.match(main, /Checking\|Provisional/);
  assert.doesNotMatch(main, /setTimeout\(refreshOnStart, 500\)/);
  assert.doesNotMatch(main, /waitForBasemapTiles\(8000, map\)\.finally\(\(\) => \{ refreshOnStart\(\); \}\)/);
  assert.match(product, /if \(!e\.detail\?\.remount\)/);
  assert.match(panel, /quick-layers'\)\?\.open/);
  assert.match(main, /const analysisWasActive = siteAnalysisActive\(\)/);
  assert.match(main, /!measure\.on && !analysisWasActive/);
  assert.match(main, /confirmLeaveAnalysis\(\{ nextPt: clickLngLat \}\)/);
  const feasibility = fs.readFileSync(path.join(HERE, '../src/feasibility.js'), 'utf8');
  const modes = fs.readFileSync(path.join(HERE, '../src/map-modes.js'), 'utf8');
  assert.match(modes, /export function siteCameraMovedSinceFrame/);
  assert.match(feasibility, /siteCameraMovedSinceFrame/);
  assert.match(feasibility, /if\(!fitDone\)\{if\(!keepMovedCamera\(\)\)autoFrameSite\(\);markFramed\(\);\}/);
  assert.match(feasibility, /const fit = !fitDone && !keepMovedCamera\(\)/);
});

test('a zoom after the site auto-frame is treated as a moved camera', () => {
  let zoom = 9.2;
  let center = { lng: 80.24327, lat: 16.88711 };
  app.map = {
    fitBounds() {},
    setPadding() {},
    resize() {},
    jumpTo({ center: next, zoom: z }) {
      center = { lng: next[0], lat: next[1] };
      zoom = z;
    },
    getZoom: () => zoom,
    getCenter: () => center,
    getSource: () => ({ setData() {} }),
    getLayer: () => null,
    setLayoutProperty() {},
    setPaintProperty() {},
    addSource() {},
    addLayer() {},
    on() {},
    getBounds: () => ({ contains: () => false }),
  };
  enterSiteMode([80.24327, 16.88711], { frame: true });
  autoFrameSite();
  assert.equal(siteCameraMovedSinceFrame(), false);
  zoom = 13.4;
  center = { lng: 80.366, lat: 16.918 };
  assert.equal(siteCameraMovedSinceFrame(), true);
  exitSiteMode();
  assert.equal(siteCameraMovedSinceFrame(), false);
});
