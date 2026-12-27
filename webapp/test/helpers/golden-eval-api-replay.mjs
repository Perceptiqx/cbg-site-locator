/**
 * Node evaluateSite using api-replay /api bodies + committed OB tiles + GW snapshot (browser parity stack).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadFixture } from '../golden/load-fixture.js';
import { evaluateSite } from '../../src/assessment.js';
import { buildIndex, analyse, gaFromPlace } from '../../src/analysis.js';
import { setSubstationsCatalog } from '../../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../../src/estimation.js';
import { setGwCategoryData, gwCategoryAt } from '../../src/gw-category.js';
import { setCropMixData } from '../../src/crop-mix.js';
import { snapshotAssessment } from './golden-parity-expect.js';
import { resolveCropMixDistrict } from '../../src/lib/crop-mix-district.js';
import { readManifestFromWebRoot } from '../../scripts/lib/crop-mix-district-node.js';
import { osmAroundFromApiBody, livestockFromApiBody } from '../../src/live/osm-api-transform.js';
import { mergeUtilities } from '../../src/live/industries.js';
import { coverAt } from '../../src/land-intelligence.js';
import { gwFromSnapshot, setGwWellsSnapshot } from '../../src/lib/gw-wells-snapshot.js';
import { normalizeGwWellsPack } from '../../src/lib/gw-snapshot-normalize.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '../..');
const ROOT = path.resolve(WEB, '..');
const REPLAY = path.join(WEB, 'test/golden/fixtures/api-replay');

let inited = false;
function initCatalogs() {
  if (inited) return;
  inited = true;
  setSubstationsCatalog(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
  setSS(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
  setGwCategoryData(
    JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
    JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
  );
  const gwPack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json'), 'utf8')));
  setGwWellsSnapshot(gwPack);
}

function replayBody(replayMap, sub) {
  const k = [...replayMap.keys()].find((key) => key.includes(sub));
  return k ? replayMap.get(k) : null;
}

function loadLayer(id) {
  const p = path.join(WEB, 'public/data', `${id}.geojson`);
  if (!fs.existsSync(p)) return { type: 'FeatureCollection', features: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function loadApp() {
  const ga = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/ga.json'), 'utf8'));
  const states = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/states.geojson'), 'utf8')).features || [];
  return {
    raw: {
      ipsv: loadLayer('ipsv'),
      cng: loadLayer('cng'),
      cgs: loadLayer('cgs'),
      mother: loadLayer('mother'),
      plants: loadLayer('plants'),
    },
    states,
    ga,
  };
}

function replayOsmKeys(map) {
  return [...map.keys()].filter((k) => k.startsWith('GET /api/osm?'));
}

function mainOsmBody(map) {
  const keys = replayOsmKeys(map);
  const k = keys.find((key) => !key.includes('parts=livestock')) || keys[0];
  return k ? map.get(k) : null;
}

function livestockOsmBody(map) {
  const k = replayOsmKeys(map).find((key) => key.includes('parts=livestock'));
  return k ? map.get(k) : null;
}

/** Replay-backed `live` bag (browser-shaped OSM); optional overlay for bisection tests. */
export async function buildApiReplayLiveBag(id, overlay = {}) {
  initCatalogs();
  const fix = loadFixture(id);
  const replay = JSON.parse(fs.readFileSync(path.join(REPLAY, `${id}.json`), 'utf8'));
  const map = new Map(replay.entries.map((e) => [e.k, e.body]));

  const manifest = readManifestFromWebRoot(WEB);
  const core = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/crop_mix/core.json'), 'utf8'));
  const place = replayBody(map, '/api/place?lat=') || fix.live.place;
  const { key, entry, missing } = resolveCropMixDistrict(place?.state, place?.district, manifest);
  let rows = [];
  if (!missing && entry?.file) {
    rows = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/crop_mix', entry.file), 'utf8')).rows || [];
  }
  setCropMixData({ ...core, rows, _district: key, _missingDistrictFile: missing });

  let live = { ...fix.live };
  delete live.osm;
  delete live.livestock;
  const gwApi = replayBody(map, '/api/groundwater');
  if (gwApi) live.gw = { ...gwApi, category: gwApi.category || live.gw?.category };
  const r = replayBody(map, 'POST /api/routes');
  if (r?.routes?.length) live.routes = r;
  const rain = replayBody(map, 'kind=rain');
  if (rain) {
    live.rain = rain;
    live.weather = rain;
  }
  const soil = replayBody(map, '/api/soil');
  if (soil) live.soil = soil;
  const ind = replayBody(map, 'industries?district=');
  if (ind) live.industries = ind;
  const util = replayBody(map, 'kind=utilities');
  if (util) live.utilities = util;
  const pt = [fix.lon, fix.lat];
  const landSpatial = [...map.keys()].find((key) => key.includes('/api/landcover?') && key.includes('spatial=1'));
  if (landSpatial) {
    live.land = map.get(landSpatial);
    const atPin = coverAt(pt, live.land);
    if (atPin != null) live.landcoverAtPin = { class: atPin };
    else if (fix.live?.landcoverAtPin?.class != null) live.landcoverAtPin = { ...fix.live.landcoverAtPin };
    else delete live.landcoverAtPin;
  } else if (fix.live?.landcoverAtPin) {
    live.landcoverAtPin = { ...fix.live.landcoverAtPin };
  }
  const flood = replayBody(map, 'kind=flood');
  if (flood) live.flood = flood;
  buildIndex(loadApp());
  const ga = gaFromPlace(place, pt);
  const analysis = ga ? analyse(pt, ga.code, ga.how) : analyse(pt);
  const cat = gwCategoryAt(fix.lon, fix.lat, { live: live.gw?.category || null });
  if (cat) live.gw = { ...(live.gw || {}), category: cat };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('/data/grids/buildings/')) {
      const rel = url.split('/data/grids/buildings/')[1].split('?')[0];
      const file = path.join(WEB, 'public/data/grids/buildings', rel);
      if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(input);
  };
  const tiles = await import(pathToFileURL(path.join(WEB, 'src/open-buildings-tiles.js')).href);
  await tiles.loadBuildingsIndex();
  const b = await tiles.loadOpenBuildingsNear(pt, { padTiles: 1 });
  globalThis.fetch = origFetch;

  const osmRaw = mainOsmBody(map);
  if (!osmRaw) throw new Error(`Missing main /api/osm replay for ${id}`);
  let osm = osmAroundFromApiBody(osmRaw);
  if (util) osm = mergeUtilities(osm, util);
  live.osm = osm;
  const lsRaw = livestockOsmBody(map);
  if (lsRaw) live.livestock = livestockFromApiBody(lsRaw);

  live.buildings = { settled: true, ready: !b.pending, setback: b.setback, openBuildings: b.buildings };
  live.openBuildings = b.buildings;

  const gwPack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json'), 'utf8')));
  const gwSnap = gwFromSnapshot(pt, gwPack);
  live.gwWellsSnap = { ...gwSnap, fromSnapshot: true, asOf: gwPack.asOf || null };
  live.gw = { ...(live.gw || {}), stations: gwSnap.stations, fromSnapshot: true, snapshotAsOf: gwSnap.snapshotAsOf };

  return { fix, live: { ...live, ...overlay }, analysis, pt, map };
}

export async function evaluateGoldenWithApiReplay(id) {
  const { fix, live, analysis, pt } = await buildApiReplayLiveBag(id);
  const rawInputs = { tpd: 15, scoringModel: '9.3.1' };
  if (Number.isFinite(live.landcoverAtPin?.class)) rawInputs.pinLandClass = live.landcoverAtPin.class;
  const A = evaluateSite(rawInputs, live, analysis, null, {});
  return { A, snapshot: snapshotAssessment(A) };
}