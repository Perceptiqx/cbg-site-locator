/**
 * Empty bitmap tiles whose centre is within 5 km of a mandal polygon centroid.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tileBounds } from './lib/aptg-coverage.mjs';
import { km as haversineKm } from '../src/lib/geo.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const REPO = path.resolve(WEB, '..');

function ringCentroid(ring) {
  let x = 0; let y = 0; let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[j];
    const f = x0 * y1 - x1 * y0;
    a += f;
    x += (x0 + x1) * f;
    y += (y0 + y1) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-12) {
    const lon = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    return [lon, lat];
  }
  return [x / (6 * a), y / (6 * a)];
}

function mandalCentroids() {
  const mand = JSON.parse(fs.readFileSync(path.join(REPO, 'data/mandals_ap_tg.geojson'), 'utf8'));
  return mand.features
    .filter((f) => ['Andhra Pradesh', 'Telangana'].includes(f.properties?.state))
    .map((f) => {
      const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
      const [lon, lat] = ringCentroid(ring);
      return { name: f.properties.name, state: f.properties.state, lon, lat };
    });
}

const indexPath = path.join(WEB, 'public/data/grids/buildings/index.json');
if (!fs.existsSync(indexPath)) {
  console.error('No index.json — run finalize first');
  process.exit(1);
}
const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const empty = index.tiles.filter((t) => t.status === 'empty');
const towns = mandalCentroids();
const hits = [];
for (const t of empty) {
  const b = tileBounds(t.id);
  const tc = [(b.west + b.east) / 2, (b.south + b.north) / 2];
  let best = null;
  for (const m of towns) {
    const d = haversineKm(tc, [m.lon, m.lat]);
    if (d <= 5 && (!best || d < best.km)) best = { ...m, km: d };
  }
  if (best) hits.push({ tileId: t.id, tileCenter: tc, nearestMandal: best.name, state: best.state, km: +best.km.toFixed(2) });
}
hits.sort((a, b) => a.km - b.km);
console.log(JSON.stringify({
  emptyTiles: empty.length,
  within5kmOfMandalCentroid: hits.length,
  sample: hits.slice(0, 40),
}, null, 2));