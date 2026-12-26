#!/usr/bin/env node
/** Full fixture + OB + crop + GW snap + all api-replay layers — one assessment line. */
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
import { resolveCropMixDistrict } from '../src/lib/crop-mix-district.js';
import { readManifestFromWebRoot } from './lib/crop-mix-district-node.js';
import { GET as osmGET } from '../api/osm.js';
import { gwFromSnapshot, setGwWellsSnapshot } from '../src/lib/gw-wells-snapshot.js';
import { normalizeGwWellsPack } from '../src/lib/gw-snapshot-normalize.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const ROOT = path.resolve(WEB, '..');
const REPLAY = path.join(WEB, 'test/golden/fixtures/api-replay');

const noGwSnap = process.argv.includes('--no-gw-snap');
const positional = process.argv.slice(2).filter((a) => a !== '--no-gw-snap');
const [id = 'A', label = 'HEAD'] = positional;
const replay = JSON.parse(fs.readFileSync(path.join(REPLAY, `${id}.json`), 'utf8'));
const map = new Map(replay.entries.map((e) => [e.k, e.body]));
const body = (sub) => map.get([...map.keys()].find((k) => k.includes(sub))) ?? null;

const fix = loadFixture(id);
let gwPack = null;
if (!noGwSnap) {
  gwPack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json'), 'utf8')));
  setGwWellsSnapshot(gwPack);
}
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

let live = { ...fix.live };
const gwApi = body('/api/groundwater');
if (gwApi) live.gw = { ...gwApi, category: gwApi.category || live.gw?.category };
const r = body('POST /api/routes'); if (r?.routes?.length) live.routes = r;
const rain = body('kind=rain'); if (rain) { live.rain = rain; live.weather = rain; }
const soil = body('/api/soil'); if (soil) live.soil = soil;
const ind = body('industries?district='); if (ind) live.industries = ind;
const util = body('kind=utilities'); if (util) live.utilities = util;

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
live.osm = live.osm || await osmGET(new Request(`http://local/api/osm?lat=${fix.lat}&lon=${fix.lon}`)).then((res) => res.json());
live.buildings = { settled: true, ready: !b.pending, setback: b.setback, openBuildings: b.buildings };
live.openBuildings = b.buildings;
if (!noGwSnap && gwPack) {
  const gwSnap = gwFromSnapshot(pt, gwPack);
  live.gwWellsSnap = gwSnap;
  live.gw = { ...(live.gw || {}), stations: gwSnap.stations, fromSnapshot: true, snapshotAsOf: gwSnap.snapshotAsOf };
} else if (gwApi) {
  live.gw = { ...gwApi, category: gwApi.category || live.gw?.category };
}

const A = evaluateSite({ tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class }, live, fix.analysis, null, {});
const snap = snapshotAssessment(A);
console.log(JSON.stringify({ code: label, id, ...snap, verdict: A.decision?.feasibility?.outcome || snap.verdict }, null, 2));