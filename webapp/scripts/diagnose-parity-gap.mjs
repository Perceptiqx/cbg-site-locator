#!/usr/bin/env node
/** Compare Node paths: fixture.live vs api-replay bag (browser parity). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadFixture } from '../test/golden/load-fixture.js';
import { evaluateSite } from '../src/assessment.js';
import { gwCategoryAt, setGwCategoryData } from '../src/gw-category.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { partScores100, snapshotAssessment } from '../test/helpers/golden-parity-expect.js';
import { GET as osmGET } from '../api/osm.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const ROOT = path.resolve(WEB, '..');
const REPLAY = path.join(WEB, 'test/golden/fixtures/api-replay');

function loadReplayBag(id) {
  const data = JSON.parse(fs.readFileSync(path.join(REPLAY, `${id}.json`), 'utf8'));
  const map = new Map(data.entries.map((e) => [e.k, e.body]));
  const k = (p) => [...map.keys()].find((x) => x.includes(p));
  const body = (p) => map.get(k(p)) ?? null;
  const fix = loadFixture(id);
  const { lat, lon } = fix;
  const place = body(`/api/place?lat=${lat}`) || fix.live.place;
  const gwApi = body(`/api/groundwater?lat=${lat}`) || {};
  const routes = body('POST /api/routes') || { routes: [] };
  const industries = body('industries?lat=') || {};
  const utilities = body('kind=utilities') || {};
  return {
    place,
    gw: { ...gwApi, category: gwApi.category || fix.live.gw?.category },
    land: body(`/api/landcover?lat=${lat}&lon=${lon}`) || fix.live.land,
    flood: body('kind=flood') || fix.live.flood,
    rain: body('kind=rain') || fix.live.rain || fix.live.weather,
    osm: body(`/api/osm?lat=${lat}&lon=${lon}`) || fix.live.osm,
    soil: body('/api/soil') || fix.live.soil,
    industries,
    utilities,
    routes: routes.routes?.length ? routes : fix.live.routes,
    livestock: fix.live.livestock,
    analysis: fix.analysis,
    replayDefaults: {
      routesEmpty: !(body('POST /api/routes')?.routes?.length),
      industriesEmpty: !(body('industries?lat=')?.records?.length),
      rainEmpty: !Object.keys(body('kind=rain') || {}).length,
      utilitiesEmpty: !(body('kind=utilities')?.substations?.length),
    },
  };
}

async function evalWithLiveBag(id, liveGolden) {
  const fix = loadFixture(id);
  const pt = [fix.lon, fix.lat];
  const cat = gwCategoryAt(fix.lon, fix.lat, { live: liveGolden.gw?.category || null });
  if (cat) liveGolden.gw = { ...(liveGolden.gw || {}), category: cat };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('/data/grids/buildings/')) {
      const rel = url.split('/data/grids/buildings/')[1].split('?')[0];
      const file = path.join(WEB, 'public/data/grids/buildings', rel);
      if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('gw_wells_ap_tg.json')) {
      return new Response(fs.readFileSync(path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json')));
    }
    return origFetch(input);
  };
  const tiles = await import(pathToFileURL(path.join(WEB, 'src/open-buildings-tiles.js')).href);
  await tiles.loadBuildingsIndex();
  const b = await tiles.loadOpenBuildingsNear(pt, { padTiles: 1 });
  globalThis.fetch = origFetch;

  const liveOsm = liveGolden.osm || await osmGET(new Request(`http://local/api/osm?lat=${fix.lat}&lon=${fix.lon}`)).then((r) => r.json());
  const liveBag = {
    ...liveGolden,
    place: liveGolden.place || fix.live.place,
    osm: liveOsm,
    buildings: { settled: true, ready: !b.pending, setback: b.setback, openBuildings: b.buildings },
    openBuildings: b.buildings,
  };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: liveGolden.landcoverAtPin?.class || fix.live.landcoverAtPin?.class },
    liveBag,
    liveGolden.analysis || fix.analysis,
    null,
    {},
  );
  return { A, snapshot: snapshotAssessment(A), parts100: partScores100(A.score?.parts), buildings: b.setback };
}

function init() {
  setSubstationsCatalog(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
  setSS(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
  setGwCategoryData(
    JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
    JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
  );
}

function diffParts(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  const d = {};
  for (const k of keys) if (a[k] !== b[k]) d[k] = { fixture: a[k], replay: b[k] };
  return d;
}

async function pin(id) {
  const fix = loadFixture(id);
  const bag = loadReplayBag(id);
  const fixtureLive = { ...fix.live, routes: fix.live.routes };
  const replayLive = {
    place: bag.place,
    gw: bag.gw,
    land: bag.land,
    flood: bag.flood,
    rain: bag.rain,
    weather: bag.rain,
    osm: bag.osm,
    soil: bag.soil,
    industries: bag.industries,
    utilities: bag.utilities,
    routes: bag.routes,
    livestock: bag.livestock,
  };
  const nodeFixture = await evalWithLiveBag(id, fixtureLive);
  const nodeReplay = await evalWithLiveBag(id, replayLive);
  return {
    id,
    fixtureScore: nodeFixture.snapshot.score,
    replayScore: nodeReplay.snapshot.score,
    partDiff: diffParts(nodeFixture.parts100, nodeReplay.parts100),
    replayDefaults: bag.replayDefaults,
    fixtureRoutesN: fix.live.routes?.routes?.length ?? 0,
    replayRoutesN: bag.routes?.routes?.length ?? 0,
    estimates: {
      fixtureGwN: nodeFixture.A.estimates?.groundwater?.n,
      replayGwN: nodeReplay.A.estimates?.groundwater?.n,
      fixtureMargin: nodeFixture.snapshot.marginKg,
      replayMargin: nodeReplay.snapshot.marginKg,
    },
  };
}

init();
for (const id of ['A', 'Kondapalli', 'Guntur_centre']) {
  const r = await pin(id);
  console.log(JSON.stringify(r, null, 2));
}