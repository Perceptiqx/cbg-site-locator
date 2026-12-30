/**
 * Pin A: golden fixture evaluateSite (87) vs live-loader + live /api/osm path.
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { loadFixture } from '../test/golden/load-fixture.js';
import { evaluateSite } from '../src/assessment.js';
import { partScores100, GOLDEN_PARITY } from '../test/helpers/golden-parity-expect.js';
import { gwCategoryAt } from '../src/gw-category.js';
import { setGwCategoryData } from '../src/gw-category.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { GET as osmGET } from '../api/osm.js';

const HERE = path.resolve('.');
const ROOT = path.resolve(HERE, '..');
setSubstationsCatalog(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
setSS(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
setGwCategoryData(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
);

const pt = [80.222448, 16.875506];
const fix = loadFixture('A');
const liveGolden = { ...fix.live };
const cat = gwCategoryAt(fix.lon, fix.lat, { live: liveGolden.gw?.category || null });
if (cat) liveGolden.gw = { ...(liveGolden.gw || {}), category: cat };

const golden = evaluateSite(
  { tpd: 15, scoringModel: '9.3.1', pinLandClass: liveGolden.landcoverAtPin?.class },
  liveGolden,
  fix.analysis,
  null,
  {},
);

const origFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input.url;
  if (url.includes('/data/grids/buildings/')) {
    const rel = url.split('/data/grids/buildings/')[1].split('?')[0];
    const file = path.join(HERE, 'public/data/grids/buildings', rel);
    if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
  }
  return origFetch(input);
};
const tiles = await import(pathToFileURL(path.join(HERE, 'src/open-buildings-tiles.js')).href);
await tiles.loadBuildingsIndex();
const b = await tiles.loadOpenBuildingsNear(pt, { padTiles: 1 });
const liveOsm = await osmGET(new Request('http://local/api/osm?lat=16.875506&lon=80.222448')).then((r) => r.json());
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
};
const browserish = evaluateSite(
  { tpd: 15, scoringModel: '9.3.1', pinLandClass: liveGolden.landcoverAtPin?.class },
  liveBag,
  fix.analysis,
  null,
  {},
);

const gParts = partScores100(golden.score.parts);
const lParts = partScores100(browserish.score.parts);
const partDiff = {};
for (const k of Object.keys(gParts)) {
  if (gParts[k] !== lParts[k]) partDiff[k] = { golden: gParts[k], live: lParts[k] };
}

const inputKeys = ['osm', 'buildings', 'gw', 'napierGrid', 'routes', 'power', 'land'];
const inputDiff = {};
for (const k of inputKeys) {
  inputDiff[k] = {
    goldenHas: liveGolden[k] != null,
    liveHas: liveBag[k] != null,
    goldenSetbackKm: liveGolden.buildings?.setback?.km ?? liveGolden.setbackKm,
    liveSetbackKm: b.setback?.km,
    liveOsmBuildings: liveOsm?.buildings?.length,
    goldenOsmBuildings: liveGolden.osm?.buildings?.length,
  };
}

console.log(JSON.stringify({
  expectedFromGOLDEN_PARITY: GOLDEN_PARITY.A,
  goldenScore: golden.score.score,
  liveLoaderScore: browserish.score.score,
  partDiff,
  goldenParts: gParts,
  liveParts: lParts,
  goldenGates: golden.score.gates.map((g) => ({ kind: g.kind, status: g.status, ok: g.ok })),
  liveGates: browserish.score.gates.map((g) => ({ kind: g.kind, status: g.status, ok: g.ok })),
  loaderSetback: b.setback,
  inputSnapshot: inputDiff,
}, null, 2));