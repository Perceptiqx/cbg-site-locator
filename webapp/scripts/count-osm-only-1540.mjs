/**
 * OSM building-only fail count for 1,540 sample (sequential, low memory).
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { GET as osmGET } from '../api/osm.js';
import { habitationDistance, setbackGate, gateFromOsmBuildingsOnly } from '../src/habitation.js';
import { HABITATION_SETBACK } from '../src/config/model-config.js';

const HERE = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const TRUTH = path.join(HERE, 'test/data/setback-sample-1540-truth.json');

async function main() {
  const tiles = await import(pathToFileURL(path.join(HERE, 'src/open-buildings-tiles.js')).href);
  const { resetOpenBuildingsTileCache, loadOpenBuildingsNear, loadBuildingsIndex } = tiles;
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
  await loadBuildingsIndex();
  const rows = JSON.parse(fs.readFileSync(TRUTH, 'utf8')).rows;
  let osmOnly = 0;
  let idx = 0;
  for (const row of rows) {
    resetOpenBuildingsTileCache();
    const pt = [row.lon, row.lat];
    const b = await loadOpenBuildingsNear(pt, { maxKm: 2 });
    const liveOb = { buildings: { setback: b.setback } };
    const osm = await osmGET(new Request(`http://local/api/osm?lat=${row.lat}&lon=${row.lon}`)).then((r) => r.json());
    if (gateFromOsmBuildingsOnly({ osm }, HABITATION_SETBACK)) {
      const H = habitationDistance(pt, { ...liveOb, osm });
      const w = setbackGate(H, HABITATION_SETBACK, null, { ...liveOb, osm }).status;
      const wo = setbackGate(H, HABITATION_SETBACK, null, liveOb).status;
      if (w === 'fail' && wo !== 'fail') osmOnly++;
    }
    idx++;
    if (idx % 50 === 0) console.error(`… ${idx}/${rows.length} osmOnly=${osmOnly}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  globalThis.fetch = origFetch;
  const out = { builtAt: new Date().toISOString(), sample1540: rows.length, osmBuildingOnlyFail: osmOnly };
  console.log(JSON.stringify(out));
}

main().catch((e) => { console.error(e); process.exit(1); });