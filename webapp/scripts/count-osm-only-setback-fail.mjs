/**
 * Count pins that would fail setback ONLY due to one OSM building=* under 300 m.
 * Uses golden fixture OSM snapshots where available; otherwise polite /api/osm (2 concurrent).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { GET as osmGET } from '../api/osm.js';
import { habitationDistance, setbackGate, gateFromOsmBuildingsOnly } from '../src/habitation.js';
import { HABITATION_SETBACK } from '../src/config/model-config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, 'data/osm-setback-audit-cache.json');

async function loadTilesFetch() {
  const tiles = await import(pathToFileURL(path.join(HERE, '../src/open-buildings-tiles.js')).href);
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('/data/grids/buildings/')) {
      const rel = url.split('/data/grids/buildings/')[1].split('?')[0];
      const file = path.join(HERE, '../public/data/grids/buildings', rel);
      if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(input);
  };
  return { tiles, origFetch };
}

async function osmFor(lat, lon, cache) {
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  if (cache[key]) return cache[key];
  const req = new Request(`http://local/api/osm?lat=${lat}&lon=${lon}`);
  const res = await osmGET(req);
  const data = await res.json();
  cache[key] = data;
  return data;
}

function osmOnlyFail(pt, liveWithOb, osm) {
  const osmGate = gateFromOsmBuildingsOnly({ osm }, HABITATION_SETBACK);
  if (!osmGate || osmGate.status !== 'fail') return false;
  const liveFull = { ...liveWithOb, osm };
  const H = habitationDistance(pt, liveFull);
  const withOsm = setbackGate(H, HABITATION_SETBACK, null, liveFull).status;
  const withoutOsm = setbackGate(H, HABITATION_SETBACK, null, liveWithOb).status;
  return withOsm === 'fail' && withoutOsm !== 'fail';
}

const ONLY = process.argv.includes('--pins-only');

async function main() {
  const { tiles, origFetch } = await loadTilesFetch();
  const { resetOpenBuildingsTileCache, loadOpenBuildingsNear, loadBuildingsIndex } = tiles;
  await loadBuildingsIndex();
  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

  const points = [];
  const pins = JSON.parse(fs.readFileSync(path.join(HERE, '../tests/golden/pins.json'), 'utf8')).pins;
  for (const p of pins) points.push({ id: p.id, lat: p.lat, lon: p.lon, group: 'golden' });

  const HOLDOUTS = JSON.parse(fs.readFileSync(path.join(HERE, 'data/holdout-pin-replacement-2026-12-26.json'), 'utf8'));
  const holdoutList = [
    { id: 'H01', lat: 15.912, lon: 79.62 }, { id: 'H02', lat: 14.2, lon: 77.35 },
    { id: 'H03', lat: 18.95, lon: 78.1 }, { id: 'H04', lat: 17.55, lon: 81.2 },
    { id: 'H05', lat: 16.1, lon: 77.9 }, { id: 'H06', lat: 19.2, lon: 79.8 },
    { id: 'H07', lat: 13.1, lon: 78.6 },
    ...HOLDOUTS.replacements.map((r) => ({ id: r.id, ...r.new })),
    { id: 'H09', lat: 15.4, lon: 80.1 },
  ];
  for (const p of holdoutList) points.push({ ...p, group: 'holdout' });

  const cities = [
    { id: 'Vijayawada_centre', lat: 16.5062, lon: 80.648 },
    { id: 'Guntur_centre', lat: 16.3067, lon: 80.4365 },
    { id: 'Warangal_centre', lat: 17.9784, lon: 79.5941 },
    { id: 'Tirupati_centre', lat: 13.6288, lon: 79.4192 },
  ];
  for (const p of cities) points.push({ ...p, group: 'city' });

  if (!ONLY) {
    const sample = JSON.parse(fs.readFileSync(path.join(HERE, '../test/data/setback-sample-1540.json'), 'utf8')).points;
    for (const p of sample) points.push({ id: p.id, lat: p.lat, lon: p.lon, group: 'sample1540' });
  }

  const fixtureDir = path.join(HERE, '../test/golden/fixtures');
  let osmOnly = 0;
  const hits = [];
  let idx = 0;

  async function work(p) {
    const pt = [p.lon, p.lat];
    resetOpenBuildingsTileCache();
    const b = await loadOpenBuildingsNear(pt, { maxKm: 2 });
    const liveWithOb = { buildings: { setback: b.setback } };
    let osm = null;
    const fx = path.join(fixtureDir, `${p.id}.json`);
    if (p.group === 'golden' && fs.existsSync(fx)) {
      osm = JSON.parse(fs.readFileSync(fx, 'utf8')).live?.osm;
    }
    if (!osm?.buildings) {
      osm = await osmFor(p.lat, p.lon, cache);
      await new Promise((r) => setTimeout(r, 350));
    }
    if (osmOnlyFail(pt, liveWithOb, osm)) {
      osmOnly++;
      if (hits.length < 20) hits.push(p.id);
    }
  }

  const CONC = 2;
  const queue = [...points];
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (queue.length) {
      const p = queue.shift();
      try { await work(p); } catch (e) { console.error(p.id, e.message); }
      idx++;
      if (idx % 100 === 0) {
        fs.writeFileSync(CACHE, JSON.stringify(cache));
        console.error(`… ${idx}/${points.length} osmOnly=${osmOnly}`);
      }
    }
  }));

  globalThis.fetch = origFetch;
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  const out = { builtAt: new Date().toISOString(), total: points.length, osmBuildingOnlyFail: osmOnly, examples: hits };
  fs.writeFileSync(path.join(HERE, 'data/osm-only-setback-fail-count.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
}

main().catch((e) => { console.error(e); process.exit(1); });