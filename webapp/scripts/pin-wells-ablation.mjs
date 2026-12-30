#!/usr/bin/env node
/**
 * Hold fixture + api-replay fixed; vary GW wells snapshot file and scoring radius only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadFixture } from '../test/golden/load-fixture.js';
import { evaluateSite } from '../src/assessment.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData, gwCategoryAt } from '../src/gw-category.js';
import { setCropMixData } from '../src/crop-mix.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';
import { readManifestFromWebRoot, resolveCropMixDistrict } from '../src/lib/crop-mix-district.js';
import { setGwWellsSnapshot } from '../src/lib/gw-wells-snapshot.js';
import { km } from '../src/lib/geo.js';
import { GET as osmGET } from '../api/osm.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const ROOT = path.resolve(WEB, '..');
const REPLAY = path.join(WEB, 'test/golden/fixtures/api-replay');

const [, , id = 'A'] = process.argv;
const replay = JSON.parse(fs.readFileSync(path.join(REPLAY, `${id}.json`), 'utf8'));
const map = new Map(replay.entries.map((e) => [e.k, e.body]));
const find = (sub) => [...map.keys()].find((k) => k.includes(sub));
const body = (sub) => map.get(find(sub)) ?? null;

const fix = loadFixture(id);
setSubstationsCatalog(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
setSS(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
setGwCategoryData(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
);
const manifest = readManifestFromWebRoot(WEB);
const core = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/crop_mix/core.json'), 'utf8'));
const place = body('/api/place?lat=') || fix.live.place;
const { key, entry, missing } = resolveCropMixDistrict(place?.state, place?.district, manifest);
let rows = [];
if (!missing && entry?.file) {
  rows = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/crop_mix', entry.file), 'utf8')).rows || [];
}
setCropMixData({ ...core, rows, _district: key, _missingDistrictFile: missing });

function gwSnapFromFile(file, radiusKm) {
  const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  setGwWellsSnapshot(snapshot);
  const pt = [fix.lon, fix.lat];
  const stations = [];
  for (const s of snapshot.stations || []) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    const d = km(pt, [s.lon, s.lat]);
    if (d > radiusKm) continue;
    stations.push({ ...s, d });
  }
  stations.sort((a, b) => a.d - b.d);
  const near = stations.slice(0, 24);
  return {
    stations: near,
    radius_km: radiusKm,
    fromSnapshot: true,
    asOf: snapshot.asOf || null,
    stationCountInRadius: stations.length,
  };
}

async function buildLive() {
  let live = { ...fix.live };
  const gwApi = body('/api/groundwater');
  if (gwApi) live.gw = { ...gwApi, category: gwApi.category || live.gw?.category };
  const layers = {
    routes: body('POST /api/routes'),
    rain: body('kind=rain'),
    soil: body('/api/soil'),
    industries: body('industries?district='),
    utilities: body('kind=utilities'),
  };
  if (layers.routes?.routes?.length) live.routes = layers.routes;
  if (layers.rain) { live.rain = layers.rain; live.weather = layers.rain; }
  if (layers.soil) live.soil = layers.soil;
  if (layers.industries) live.industries = layers.industries;
  if (layers.utilities) live.utilities = layers.utilities;

  const pt = [fix.lon, fix.lat];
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
  live.osm = live.osm || await osmGET(new Request(`http://local/api/osm?lat=${fix.lat}&lon=${fix.lon}`)).then((r) => r.json());
  live.buildings = { settled: true, ready: !b.pending, setback: b.setback, openBuildings: b.buildings };
  live.openBuildings = b.buildings;
  return live;
}

async function evalWith(snapPath, radiusKm, tag) {
  const live = await buildLive();
  const snap = gwSnapFromFile(snapPath, radiusKm);
  live.gwWellsSnap = snap;
  live.gw = { ...(live.gw || {}), stations: snap.stations, fromSnapshot: true };
  const A = evaluateSite({ tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class }, live, fix.analysis, null, {});
  const out = snapshotAssessment(A);
  const napierYield = A.inputs?.napierYield;
  const gScore = A.scoreInputs?.groundwater?.score;
  console.log(JSON.stringify({
    id, tag, snapPath: path.basename(snapPath), radiusKm,
    wellsInRadius: snap.stationCountInRadius,
    gwScore: gScore,
    napierYield,
    ...out,
  }, null, 0));
}

const snapHead = path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json');
const snapOld = path.join(WEB, 'test-results/gw_wells_12e1edc0.json');
if (!fs.existsSync(snapOld)) {
  const { execSync } = await import('node:child_process');
  execSync(`git show 12e1edc0:webapp/public/data/snapshots/gw_wells_ap_tg.json > "${snapOld}"`, { cwd: ROOT });
}

const steps = [
  ['baseline-12e1edc0-snap-r50', snapOld, 50],
  ['baseline-12e1edc0-snap-r25', snapOld, 25],
  ['HEAD-snap-r50', snapHead, 50],
  ['HEAD-snap-r25', snapHead, 25],
  ['radius-only-old-snap-50v25', null, null],
];

for (const [tag, file, r] of steps) {
  if (tag === 'radius-only-old-snap-50v25') {
    await evalWith(snapOld, 50, 'old-snap-r50');
    await evalWith(snapOld, 25, 'old-snap-r25');
    continue;
  }
  await evalWith(file, r, tag);
}