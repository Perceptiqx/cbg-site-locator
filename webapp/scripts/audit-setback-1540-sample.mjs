/**
 * Compare dual-layer setback vs raw truth; report wrong passes (pass with building <=300m).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  anyBitsFromCounts, clusterBitsFromCounts, packBitsArray, gridShapeForBounds,
} from '../shared/open-buildings-density.js';
import {
  nearestOccupiedCellKm, openBuildingsSetbackFromLayers, bitmapTileId, bitmapTileBounds,
} from '../shared/open-buildings-bitmap.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COUNTS = path.resolve(HERE, '../.open-buildings-counts');
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const SAMPLE = path.join(HERE, '../test/data/setback-sample-1540.json');

function loadCounts(id) {
  const p = path.join(COUNTS, `${id}.counts.gz`);
  if (!fs.existsSync(p)) return null;
  const { nx, ny } = gridShapeForBounds(bitmapTileBounds(id));
  const raw = zlib.gunzipSync(fs.readFileSync(p));
  const arr = new Uint16Array(nx * ny);
  for (let i = 0; i < Math.min(arr.length, raw.length / 2); i++) arr[i] = raw.readUInt16LE(i * 2);
  return arr;
}

function tilesNear(lon, lat, pad = 1) {
  const x = Math.floor((lon + 180) / 0.05);
  const y = Math.floor((lat + 90) / 0.05);
  const ids = [];
  for (let dx = -pad; dx <= pad; dx++) {
    for (let dy = -pad; dy <= pad; dy++) ids.push(`${x + dx}_${y + dy}`);
  }
  return ids;
}

function evaluatePin(lon, lat) {
  const ids = [...new Set(tilesNear(lon, lat, 1))];
  const cache = new Map();
  const load = (tid) => {
    if (!cache.has(tid)) cache.set(tid, loadCounts(tid)?.arr || null);
    return cache.get(tid);
  };
  const tiles = [];
  let coverageComplete = true;
  for (const id of ids) {
    const c = load(id);
    if (!c) { coverageComplete = false; continue; }
    const bounds = bitmapTileBounds(id);
    const { nx, ny } = gridShapeForBounds(bounds);
    const { bits: ba } = anyBitsFromCounts(id, load);
    const { bits: bc } = clusterBitsFromCounts(id, load);
    const anySet = ba.some(Boolean);
    const clSet = bc.some(Boolean);
    if (!anySet && !clSet) continue;
    tiles.push({
      id, bounds, nx, ny, status: 'present',
      bitsAny: packBitsArray(nx, ny, ba),
      bitsCluster: clSet ? packBitsArray(nx, ny, bc) : null,
    });
  }
  const pt = [lon, lat];
  const cluster = nearestOccupiedCellKm(pt, tiles, { layer: 'cluster', maxKm: 2.2 });
  const any = nearestOccupiedCellKm(pt, tiles, { layer: 'any', maxKm: 2.2 });
  const pending = cluster.pending || any.pending || !coverageComplete;
  const setback = openBuildingsSetbackFromLayers(cluster.km, any.km, { pending, coverageComplete });
  return { setback: setback.status, clusterKm: cluster.km, anyKm: any.km, coverageComplete };
}

async function main() {
  if (!fs.existsSync(TRUTH)) {
    console.error('Missing truth file — run build-setback-sample-truth.mjs first');
    process.exit(1);
  }
  const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
  let wrongPass = 0;
  let with300 = 0;
  const table = [];
  for (const row of truth.rows) {
    const ev = evaluatePin(row.lon, row.lat);
    const wrong = row.hasBuildingWithin300m && ev.setback === 'pass';
    if (row.hasBuildingWithin300m) with300++;
    if (wrong) wrongPass++;
    if (table.length < 20 || wrong) {
      table.push({
        id: row.id, rawM: row.rawM, has300: row.hasBuildingWithin300m,
        setback: ev.setback, clusterKm: ev.clusterKm, anyKm: ev.anyKm, wrong,
      });
    }
  }
  const summary = {
    label: truth.label,
    sampleN: truth.rows.length,
    rawWithin300m: with300,
    wrongPasses: wrongPass,
    tableSample: table.slice(0, 30),
  };
  console.log(JSON.stringify(summary, null, 2));
  if (wrongPass > 0) process.exit(2);
}

main();