#!/usr/bin/env node
/**
 * Deep check on five raw wrong-pass buildings: states.geojson vs mandal, S2 L4 shard.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  loadAptgPolygon, loadAptgStateSimplified, pointInGeometry, tileId,
} from './lib/aptg-coverage.mjs';
import { loadCountsFromDir } from './lib/open-buildings-stream.mjs';
import { gridShapeForBounds } from '../shared/open-buildings-density.js';
import { bitmapTileBounds } from '../shared/open-buildings-bitmap.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const OUT = path.join(HERE, 'data/wrong-pass-5-investigation.json');
const STREAM = path.join(HERE, '../.open-buildings-counts-stream');
const ALLOWED = new Set(['3a3', '3a5', '3bb', '3bd']);
const IDS = ['S202', 'S890', 'S910', 'S1002', 'S1365'];

function s2L4Tokens(buildings) {
  const r = spawnSync('python3', ['-c', `
import json, sys, s2sphere
rows = json.load(sys.stdin)
for r in rows:
  ll = s2sphere.LatLng.from_degrees(r['lat'], r['lon'])
  r['s2L4'] = s2sphere.CellId.from_lat_lng(ll).parent(4).to_token()
json.dump(rows, sys.stdout)
`], { input: JSON.stringify(buildings), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}

const mandalCov = loadAptgPolygon(2);
const stateCov = loadAptgStateSimplified(2);
const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const rows = truth.rows.filter((r) => IDS.includes(r.id));
const forS2 = rows.map((r) => ({
  id: r.id,
  lat: r.building?.lat ?? r.lat,
  lon: r.building?.lon ?? r.lon,
}));
const shards = Object.fromEntries(s2L4Tokens(forS2).map((x) => [x.id, x.s2L4]));

const out = [];
for (const row of rows) {
  const b = row.building;
  const lon = b.lon; const lat = b.lat;
  const inMandal = mandalCov.geoms.some((g) => pointInGeometry(lon, lat, g));
  const inStates = stateCov.geoms.some((g) => pointInGeometry(lon, lat, g));
  const s2L4 = shards[row.id];
  const outsideAllowed = !ALLOWED.has(s2L4);
  const tid = tileId(lon, lat);
  const { nx, ny } = gridShapeForBounds(bitmapTileBounds(tid));
  const arr = loadCountsFromDir(path.join(STREAM, s2L4), tid, nx, ny);
  let cellAtBuilding = 0;
  if (arr) {
    const bounds = bitmapTileBounds(tid);
    const ix = Math.min(nx - 1, Math.floor(((lon - bounds.west) / (bounds.east - bounds.west)) * nx));
    const iy = Math.min(ny - 1, Math.floor(((lat - bounds.south) / (bounds.north - bounds.south)) * ny));
    cellAtBuilding = arr[iy * nx + ix];
  }
  out.push({
    id: row.id,
    rawM: row.rawM,
    building: { lon, lat, conf: b.conf },
    inMandalPolygon: inMandal,
    inStatesGeojsonSimplified: inStates,
    outsideStatesButInMandal: inMandal && !inStates,
    s2L4Token: s2L4,
    s2Csv: `${s2L4}_buildings.csv.gz`,
    outsideAllowedStreamSet: outsideAllowed,
    hypothesisStatesDrop: inMandal && !inStates
      ? 'Would be dropped if stream used states.geojson instead of mandals'
      : null,
    bitmapTile: tid,
    cellInShardDir: cellAtBuilding,
    cellNonZeroInCleanShard: cellAtBuilding > 0,
  });
}

const badShard = out.filter((r) => r.outsideAllowedStreamSet);
fs.writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), rows: out, badShard }, null, 2));
console.log(JSON.stringify({ out: OUT, rows: out, badShard }, null, 2));
if (badShard.length) process.exit(3);