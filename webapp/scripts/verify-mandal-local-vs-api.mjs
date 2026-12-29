#!/usr/bin/env node
/**
 * Compare tiled local mandal+category vs /api/place?kind=mandal (mandalGET).
 * Reports bytes/tile per pin; mismatches listed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { categoryForMandal, mandalAt } from '../api/_lib/mandal-lookup.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, '..');
const PIN_INDEX = JSON.parse(fs.readFileSync(path.join(WEB, 'tests/golden/pins.json'), 'utf8')).pins;

const HOLDOUTS = [
  { id: 'H01', lat: 15.912, lon: 79.62 }, { id: 'H03', lat: 18.95, lon: 78.1 },
  { id: 'H04', lat: 17.55, lon: 81.2 }, { id: 'H05', lat: 16.1, lon: 77.9 },
  { id: 'H06', lat: 19.2, lon: 79.8 }, { id: 'H07', lat: 13.1, lon: 78.6 },
  { id: 'H08', lat: 17.208, lon: 79.017 }, { id: 'H09', lat: 15.4, lon: 80.1 },
  { id: 'H10', lat: 14.224, lon: 79.37 }, { id: 'H11', lat: 17.90395, lon: 80.132822 },
];
const CITIES = [
  { id: 'guntur-centre', lat: 16.3067, lon: 80.4365 },
  { id: 'vijayawada-centre', lat: 16.5062, lon: 80.648 },
  { id: 'warangal-centre', lat: 17.9784, lon: 79.5941 },
  { id: 'tirupati-centre', lat: 13.6288, lon: 79.4192 },
];

function randomApTg(n, seed = 42) {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pts = [];
  for (let i = 0; i < n; i++) {
    const lat = 12.5 + rnd() * (19.5 - 12.5);
    const lon = 76.5 + rnd() * (84.5 - 76.5);
    pts.push({ id: `R${i}`, lat: +lat.toFixed(5), lon: +lon.toFixed(5) });
  }
  return pts;
}

import { pointInFeature } from '../src/lib/geo-poly.js';

const TILE_DEG = 0.25;
const TILE_DIR = path.join(WEB, 'public/data/grids/mandals');
const pack = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/gw_category_ap_tg.json'), 'utf8'));

function localMandalAt(pt) {
  const [lon, lat] = pt;
  const ix = Math.floor(lon / TILE_DEG), iy = Math.floor(lat / TILE_DEG);
  const features = [];
  let bytesLoaded = 0;
  const tileIds = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const id = `${ix + dx}_${iy + dy}`;
      const fp = path.join(TILE_DIR, `${id}.json`);
      if (!fs.existsSync(fp)) continue;
      const buf = fs.readFileSync(fp);
      bytesLoaded += buf.length;
      tileIds.push(id);
      const fc = JSON.parse(buf.toString());
      features.push(...(fc.features || []));
    }
  }
  const fc = { type: 'FeatureCollection', features };
  let feature = null;
  for (const f of features) {
    if (pointInFeature(lon, lat, f)) { feature = f; break; }
  }
  return { feature, mandals: fc, bytesLoaded, tileIds };
}

function gwCategoryAtLocal(lon, lat, mandals) {
  const f = mandals.features.find((x) => pointInFeature(lon, lat, x));
  if (f && pack.units) {
    const name = f.properties.name, state = f.properties.state;
    const row = pack.units.find((u) => u.mandal === name && u.state === state) || pack.units.find((u) => u.mandal === name);
    if (row) return { category: row.category, unit: row.mandal, state: row.state };
  }
  return null;
}

const mandals = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/mandals_ap_tg.geojson'), 'utf8'));

const pins = [...PIN_INDEX, ...CITIES, ...HOLDOUTS, ...randomApTg(200)];

const mismatches = [];
const rows = [];
for (const p of pins) {
  const pt = [p.lon, p.lat];
  const apiF = mandalAt(pt[0], pt[1], mandals);
  const apiCat = apiF ? categoryForMandal(apiF) : null;
  const local = localMandalAt(pt);
  const localCat = gwCategoryAtLocal(pt[0], pt[1], local.mandals);
  const sameMandal = (apiF?.properties?.name || null) === (local.feature?.properties?.name || null);
  const sameCat = (apiCat?.category || null) === (localCat?.category || null);
  rows.push({
    id: p.id,
    lat: p.lat,
    lon: p.lon,
    mandalTilesBytes: local.bytesLoaded,
    tileIds: local.tileIds.length,
    apiMandal: apiF?.properties?.name || null,
    localMandal: local.feature?.properties?.name || null,
    apiCategory: apiCat?.category || null,
    localCategory: localCat?.category || null,
    ok: sameMandal && sameCat,
  });
  if (!sameMandal || !sameCat) mismatches.push(rows[rows.length - 1]);
}

const bytes = rows.map((r) => r.mandalTilesBytes);
bytes.sort((a, b) => a - b);
const summary = {
  n: rows.length,
  mismatches: mismatches.length,
  bytesMin: bytes[0],
  bytesMax: bytes[bytes.length - 1],
  bytesP50: bytes[Math.floor(bytes.length / 2)],
  bytesP90: bytes[Math.floor(bytes.length * 0.9)],
};
const outPath = path.join(WEB, 'scripts/data/mandal-local-verify.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ summary, mismatches, rows }, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (mismatches.length) {
  console.error('First mismatches:', mismatches.slice(0, 5));
  process.exit(1);
}