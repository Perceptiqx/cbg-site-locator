#!/usr/bin/env node
/** After a shard completes, verify five truth buildings have non-zero count in that shard dir. */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCountsFromDir } from './lib/open-buildings-stream.mjs';
import { tileId } from './lib/aptg-coverage.mjs';
import { gridShapeForBounds } from '../shared/open-buildings-density.js';
import { bitmapTileBounds } from '../shared/open-buildings-bitmap.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const STREAM = path.join(HERE, '../.open-buildings-counts-stream');
const IDS = ['S202', 'S890', 'S910', 'S1002', 'S1365'];
const token = process.argv[2];
if (!token) {
  console.error('Usage: check-five-in-shard.mjs <3a3|3a5|3bb|3bd>');
  process.exit(1);
}

const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const rows = truth.rows.filter((r) => IDS.includes(r.id));
const py = spawnSync('python3', ['-c', `
import json, sys, s2sphere
rows = json.load(sys.stdin)
for r in rows:
  ll = s2sphere.LatLng.from_degrees(r['lat'], r['lon'])
  r['s2'] = s2sphere.CellId.from_lat_lng(ll).parent(4).to_token()
json.dump(rows, sys.stdout)
`], {
  input: JSON.stringify(rows.map((r) => ({ id: r.id, lat: r.building.lat, lon: r.building.lon }))),
  encoding: 'utf8',
});
const mapped = JSON.parse(py.stdout);
const shardDir = path.join(STREAM, token);
const report = [];
for (const r of mapped) {
  if (r.s2 !== token) {
    report.push({ id: r.id, skip: true, s2: r.s2 });
    continue;
  }
  const lon = r.lon; const lat = r.lat;
  const id = tileId(lon, lat);
  const { nx, ny } = gridShapeForBounds(bitmapTileBounds(id));
  const arr = loadCountsFromDir(shardDir, id, nx, ny);
  let cell = 0;
  if (arr) {
    const b = bitmapTileBounds(id);
    const ix = Math.min(nx - 1, Math.floor(((lon - b.west) / (b.east - b.west)) * nx));
    const iy = Math.min(ny - 1, Math.floor(((lat - b.south) / (b.north - b.south)) * ny));
    cell = arr[iy * nx + ix];
  }
  report.push({ id: r.id, tile: id, cell, ok: cell > 0 });
}
console.log(JSON.stringify({ token, shardDir, report }, null, 2));
if (report.some((r) => r.s2 === token && !r.ok)) process.exit(2);