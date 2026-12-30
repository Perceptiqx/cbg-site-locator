#!/usr/bin/env node
/**
 * Split mandals_ap_tg.geojson into ~0.25° tiles for local browser PIP (no /api/place?kind=mandal).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '../public/data/mandals_ap_tg.geojson');
const OUT = path.join(HERE, '../public/data/grids/mandals');
const TILE = 0.25;

function bbox(f) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (coords) => {
    if (typeof coords[0] === 'number') {
      const [x, y] = coords;
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
      return;
    }
    for (const c of coords) walk(c);
  };
  walk(f.geometry?.coordinates || []);
  return [w, s, e, n];
}

function tileId(lon, lat) {
  const ix = Math.floor(lon / TILE);
  const iy = Math.floor(lat / TILE);
  return `${ix}_${iy}`;
}

const geo = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const buckets = new Map();
let totalBytes = 0;
for (const f of geo.features || []) {
  const [w, s, e, n] = bbox(f);
  const i0 = Math.floor(w / TILE), i1 = Math.floor(e / TILE);
  const j0 = Math.floor(s / TILE), j1 = Math.floor(n / TILE);
  for (let ix = i0; ix <= i1; ix++) {
    for (let iy = j0; iy <= j1; iy++) {
      const id = `${ix}_${iy}`;
      if (!buckets.has(id)) buckets.set(id, []);
      buckets.get(id).push(f);
    }
  }
}
fs.mkdirSync(OUT, { recursive: true });
const tiles = [];
for (const [id, features] of buckets) {
  const body = { type: 'FeatureCollection', features };
  const file = `${id}.json`;
  const buf = JSON.stringify(body);
  fs.writeFileSync(path.join(OUT, file), buf);
  totalBytes += buf.length;
  const [ix, iy] = id.split('_').map(Number);
  tiles.push({
    id,
    file,
    west: ix * TILE,
    south: iy * TILE,
    east: (ix + 1) * TILE,
    north: (iy + 1) * TILE,
    bytes: buf.length,
    features: features.length,
  });
}
tiles.sort((a, b) => a.id.localeCompare(b.id));
const index = {
  version: 1,
  tileDeg: TILE,
  source: 'mandals_ap_tg.geojson',
  tileCount: tiles.length,
  totalBytes,
  tiles,
};
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2));
console.log(`Wrote ${tiles.length} tiles, ${(totalBytes / 1e6).toFixed(2)} MB total → ${OUT}`);