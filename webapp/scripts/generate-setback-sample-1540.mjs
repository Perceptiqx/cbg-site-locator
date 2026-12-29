/**
 * Seeded 1,540 AP+TG mandal sample points (T1.2). Not from PR comments — generated locally.
 * Usage: node scripts/generate-setback-sample-1540.mjs > test/data/setback-sample-1540.json
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { loadAptgMandals, pointInGeometry } from './lib/aptg-coverage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const SEED = 154040;

function mulberry32(a) {
  return () => {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cov = loadAptgMandals(2);
const mand = JSON.parse(fs.readFileSync(path.join(REPO, 'data/mandals_ap_tg.geojson'), 'utf8'));
const feats = mand.features.filter(f => ['Andhra Pradesh', 'Telangana'].includes(f.properties?.state));
const rng = mulberry32(SEED);
const points = [];
const [w, s, e, n] = cov.bbox;
while (points.length < 1540) {
  const lon = w + rng() * (e - w);
  const lat = s + rng() * (n - s);
  if (!cov.geoms.some(g => pointInGeometry(lon, lat, g))) continue;
  const st = feats.find(f => pointInGeometry(lon, lat, f.geometry))?.properties?.state || null;
  points.push({ id: `S${points.length + 1}`, lon, lat, state: st });
}
console.log(JSON.stringify({
  label: 'Harivi T1.2 seeded sample (not reviewer export)',
  seed: SEED,
  n: points.length,
  points,
}, null, 2));