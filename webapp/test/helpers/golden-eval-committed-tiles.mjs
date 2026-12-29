/**
 * Node evaluateSite using fixture /api payloads + committed Open Buildings tiles (same as browser loaders).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadFixture } from '../golden/load-fixture.js';
import { evaluateSite } from '../../src/assessment.js';
import { gwCategoryAt } from '../../src/gw-category.js';
import { setGwCategoryData } from '../../src/gw-category.js';
import { setSubstationsCatalog } from '../../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../../src/estimation.js';
import { GET as osmGET } from '../../api/osm.js';
import { snapshotAssessment } from './golden-parity-expect.js';
import { setCropMixData } from '../../src/crop-mix.js';
import { resolveCropMixDistrict } from '../../src/lib/crop-mix-district.js';
import { readManifestFromWebRoot } from '../../scripts/lib/crop-mix-district-node.js';
import { normalizeGwWellsPack } from '../../src/lib/gw-snapshot-normalize.js';
import { gwFromSnapshot } from '../../src/lib/gw-wells-snapshot.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '../..');
const GW_SNAP_PATH = path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json');
let gwSnapPack = null;
function gwSnapAtPt(pt) {
  if (!gwSnapPack) {
    gwSnapPack = normalizeGwWellsPack(JSON.parse(fs.readFileSync(GW_SNAP_PATH, 'utf8')));
  }
  return gwFromSnapshot(pt, gwSnapPack);
}
const ROOT = path.resolve(WEB, '..');
const CROP_CORE = path.join(WEB, 'public/data/crop_mix/core.json');

function loadCropMixForPlace(place) {
  if (!place?.district) return;
  const core = JSON.parse(fs.readFileSync(CROP_CORE, 'utf8'));
  const manifest = readManifestFromWebRoot(WEB);
  const { key, entry, missing } = resolveCropMixDistrict(place.state, place.district, manifest);
  let rows = [];
  if (!missing && entry?.file) {
    const districtPath = path.join(WEB, 'public/data/crop_mix', entry.file);
    if (fs.existsSync(districtPath)) rows = JSON.parse(fs.readFileSync(districtPath, 'utf8')).rows || [];
  }
  setCropMixData({ ...core, rows, _district: key, _missingDistrictFile: missing });
}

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
}

export async function evaluateGoldenWithCommittedTiles(id) {
  initCatalogs();
  const fix = loadFixture(id);
  loadCropMixForPlace(fix.live?.place);
  const pt = [fix.lon, fix.lat];
  const liveGolden = { ...fix.live };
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

  const liveOsm = fix.live.osm || await osmGET(new Request(`http://local/api/osm?lat=${fix.lat}&lon=${fix.lon}`)).then((r) => r.json());
  const gwWellsSnap = gwSnapAtPt(pt);
  const liveBag = {
    ...liveGolden,
    osm: liveOsm,
    buildings: {
      settled: true,
      ready: !b.pending,
      setback: b.setback,
      openBuildings: b.buildings,
    },
    openBuildings: b.buildings,
    gwWellsSnap: {
      ...gwWellsSnap,
      fromSnapshot: true,
      asOf: gwSnapPack?.asOf || null,
      snapshotStale: gwSnapPack?._snapshotStale === true,
      snapshotAgeDays: gwSnapPack?._snapshotAgeDays ?? null,
    },
  };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: liveGolden.landcoverAtPin?.class },
    liveBag,
    fix.analysis,
    null,
    {},
  );
  return { A, snapshot: snapshotAssessment(A), loaderSetback: b.setback };
}