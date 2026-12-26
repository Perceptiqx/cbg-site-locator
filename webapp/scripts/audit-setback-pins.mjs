/**
 * Report Open Buildings density setback distance/result for golden, holdout and city pins.
 * Usage: node scripts/audit-setback-pins.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOpenBuildingsNear, resetOpenBuildingsTileCache } from '../src/open-buildings-tiles.js';
import { openBuildingsSetbackStatus } from '../shared/open-buildings-bitmap.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const PINS = JSON.parse(fs.readFileSync(path.join(WEB, 'tests/golden/pins.json'), 'utf8'));

const CITIES = [
  { id: 'Vijayawada_centre', lat: 16.5062, lon: 80.6480 },
  { id: 'Guntur_centre', lat: 16.3067, lon: 80.4365 },
  { id: 'Warangal_centre', lat: 17.9784, lon: 79.5941 },
  { id: 'Tirupati_centre', lat: 13.6288, lon: 79.4192 },
];

// Holdouts ≥40 km from golden towns (T1.1) — fixed set; verify distance in audit output.
const HOLDOUTS = [
  { id: 'H01', lat: 15.912, lon: 79.620 },
  { id: 'H02', lat: 14.200, lon: 77.350 },
  { id: 'H03', lat: 18.950, lon: 78.100 },
  { id: 'H04', lat: 17.550, lon: 81.200 },
  { id: 'H05', lat: 16.100, lon: 77.900 },
  { id: 'H06', lat: 19.200, lon: 79.800 },
  { id: 'H07', lat: 13.100, lon: 78.600 },
  { id: 'H08', lat: 18.400, lon: 80.900 },
  { id: 'H09', lat: 15.400, lon: 80.100 },
  { id: 'H10', lat: 17.000, lon: 77.200 },
];

async function row(id, lat, lon) {
  resetOpenBuildingsTileCache();
  const b = await loadOpenBuildingsNear([lon, lat], { padTiles: 1 });
  const km = b.setback?.km ?? b.buildings?.[0]?.km ?? null;
  const result = b.setback?.status ?? 'pending';
  return {
    id, lat, lon, km, result, pending: b.pending, coverageComplete: b.setback?.coverageComplete, bytes: b.bytesLoaded,
  };
}

async function main() {
  const golden = (PINS.pins || PINS).map(p => ({ id: p.id, lat: p.lat, lon: p.lon }));
  const all = [...golden, ...CITIES, ...HOLDOUTS];
  const rows = [];
  for (const p of all) rows.push(await row(p.id, p.lat, p.lon));
  console.log(JSON.stringify(rows, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });