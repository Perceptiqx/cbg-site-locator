#!/usr/bin/env node
/** Add recorded api-replay payloads to fixture base one at a time; print score + parts after each. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadFixture } from '../test/golden/load-fixture.js';
import { evaluateSite } from '../src/assessment.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData, gwCategoryAt } from '../src/gw-category.js';
import { setCropMixData } from '../src/crop-mix.js';
import { partScores100, snapshotAssessment } from '../test/helpers/golden-parity-expect.js';
import { resolveCropMixDistrict } from '../src/lib/crop-mix-district.js';
import { readManifestFromWebRoot } from './lib/crop-mix-district-node.js';
import { GET as osmGET } from '../api/osm.js';
import { gwFromSnapshot, setGwWellsSnapshot } from '../src/lib/gw-wells-snapshot.js';
import { normalizeGwWellsPack } from '../src/lib/gw-snapshot-normalize.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const ROOT = path.resolve(WEB, '..');
const REPLAY = path.join(WEB, 'test/golden/fixtures/api-replay');

const [, , id = 'A'] = process.argv;
const SNAP_FILE = path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json');
const gwPack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(SNAP_FILE, 'utf8')));
setGwWellsSnapshot(gwPack);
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

const layers = {
  routes: () => {
    const r = body('POST /api/routes');
    if (r?.routes?.length) return { routes: r };
    return {};
  },
  rain: () => {
    const r = body('kind=rain');
    return r ? { rain: r, weather: r } : {};
  },
  soil: () => {
    const s = body('/api/soil');
    return s ? { soil: s } : {};
  },
  industries: () => {
    const ind = body('industries?district=');
    return ind ? { industries: ind } : {};
  },
  utilities: () => {
    const u = body('kind=utilities');
    return u ? { utilities: u } : {};
  },
};

async function evalLive(liveGolden) {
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
    return origFetch(input);
  };
  const tiles = await import(pathToFileURL(path.join(WEB, 'src/open-buildings-tiles.js')).href);
  await tiles.loadBuildingsIndex();
  const b = await tiles.loadOpenBuildingsNear(pt, { padTiles: 1 });
  globalThis.fetch = origFetch;
  const liveOsm = liveGolden.osm || await osmGET(new Request(`http://local/api/osm?lat=${fix.lat}&lon=${fix.lon}`)).then((r) => r.json());
  const gwSnap = gwFromSnapshot(pt, gwPack);
  const liveBag = {
    ...liveGolden,
    osm: liveOsm,
    buildings: { settled: true, ready: !b.pending, setback: b.setback, openBuildings: b.buildings },
    openBuildings: b.buildings,
    gwWellsSnap: gwSnap,
    gw: { ...(liveGolden.gw || {}), stations: gwSnap.stations, fromSnapshot: true, snapshotAsOf: gwSnap.snapshotAsOf },
  };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: liveGolden.landcoverAtPin?.class },
    liveBag,
    fix.analysis,
    null,
    {},
  );
  return snapshotAssessment(A);
}

let live = { ...fix.live };
const gwApi = body('/api/groundwater');
if (gwApi) live.gw = { ...gwApi, category: gwApi.category || live.gw?.category };

console.log(JSON.stringify({ id, step: 'fixture+OB+crop', cropKey: key, cropMissing: missing, ...(await evalLive(live)) }, null, 0));

const order = ['routes', 'rain', 'soil', 'industries', 'utilities'];
for (const name of order) {
  Object.assign(live, layers[name]());
  const snap = await evalLive(live);
  console.log(JSON.stringify({ id, step: `+${name}`, ...snap, parts100: snap.parts100 }, null, 0));
}