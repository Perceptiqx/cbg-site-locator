#!/usr/bin/env node
/**
 * Model 8.6 — Split Geofabrik osm_infra_{ap,tg}.geojson(.gz) into
 * public/data/snapshots/tiles/{power,water,roads}/{x}_{y}.json.gz + index.json
 *
 * Usage:
 *   node scripts/data/fetchers/tile_osm_infra.mjs
 *   node scripts/data/fetchers/tile_osm_infra.mjs --from-gz
 *   node scripts/data/fetchers/osm_infra_geofabrik.mjs && node scripts/data/fetchers/tile_osm_infra.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAP = path.resolve(__dirname, '../../../public/data/snapshots');
const OUT = path.join(SNAP, 'tiles');
const TILE_DEG = 0.25;

function centreOf(geom) {
  if (!geom) return null;
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'LineString' && geom.coordinates?.length) {
    return geom.coordinates[Math.floor(geom.coordinates.length / 2)];
  }
  if (geom.type === 'Polygon' && geom.coordinates?.[0]?.length) {
    const ring = geom.coordinates[0];
    let x = 0, y = 0, n = 0;
    for (const c of ring) { x += c[0]; y += c[1]; n += 1; }
    return n ? [x / n, y / n] : null;
  }
  if (geom.type === 'MultiLineString') {
    const line = geom.coordinates?.[0];
    return line?.length ? line[Math.floor(line.length / 2)] : null;
  }
  return null;
}

function readFc(state) {
  const gz = path.join(SNAP, `osm_infra_${state}.geojson.gz`);
  const plain = path.join(SNAP, `osm_infra_${state}.geojson`);
  if (fs.existsSync(gz)) {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(gz)).toString('utf8'));
  }
  if (fs.existsSync(plain)) return JSON.parse(fs.readFileSync(plain, 'utf8'));
  return null;
}

function main() {
  const layers = { power: new Map(), water: new Map(), roads: new Map() };
  const seen = { power: new Set(), water: new Set(), roads: new Set() };
  const meta = {};

  for (const state of ['ap', 'tg']) {
    const j = readFc(state);
    if (!j?.features) {
      console.warn(`No osm_infra_${state} source — skip`);
      continue;
    }
    meta.asOf = meta.asOf || j.asOf;
    meta.source = meta.source || j.source;
    meta.sourceUrl = meta.sourceUrl || j.sourceUrl;
    meta.snapshotDate = meta.snapshotDate || j.snapshotDate;
    for (const f of j.features) {
      const layer = f.properties?.layer;
      if (!layers[layer]) continue;
      const id = f.properties?.osm_id || `${f.geometry?.type}:${JSON.stringify(f.geometry?.coordinates?.[0])}`;
      if (seen[layer].has(id)) continue;
      seen[layer].add(id);
      const c = centreOf(f.geometry);
      if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
      const key = `${Math.floor(c[0] / TILE_DEG)}_${Math.floor(c[1] / TILE_DEG)}`;
      if (!layers[layer].has(key)) layers[layer].set(key, []);
      layers[layer].get(key).push(f);
    }
  }

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const index = {
    tileDeg: TILE_DEG,
    asOf: meta.asOf || new Date().toISOString(),
    snapshotDate: meta.snapshotDate || new Date().toISOString().slice(0, 10),
    source: meta.source || 'Geofabrik southern-zone OSM extract (tiled 0.25°)',
    sourceUrl: meta.sourceUrl || 'https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf',
    step: 'snapshot',
    layers: {},
    builtAt: new Date().toISOString(),
  };

  for (const [layer, map] of Object.entries(layers)) {
    const dir = path.join(OUT, layer);
    fs.mkdirSync(dir, { recursive: true });
    const tileIds = [];
    let featCount = 0;
    for (const [key, features] of map) {
      const payload = JSON.stringify({
        type: 'FeatureCollection', tile: key, layer,
        asOf: index.asOf, source: index.source, sourceUrl: index.sourceUrl, step: 'snapshot',
        features,
      });
      fs.writeFileSync(path.join(dir, `${key}.json.gz`), zlib.gzipSync(payload));
      tileIds.push(key);
      featCount += features.length;
    }
    tileIds.sort();
    index.layers[layer] = { tiles: tileIds, count: featCount, tileCount: tileIds.length };
    console.log(`${layer}: ${tileIds.length} tiles, ${featCount} features`);
  }

  fs.writeFileSync(path.join(OUT, 'index.json'), `${JSON.stringify(index, null, 1)}\n`);
  // Sidecar meta for health / Settings (replaces osm_infra_{ap,tg}.json).
  fs.writeFileSync(path.join(SNAP, 'osm_tiles.json'), `${JSON.stringify({
    asOf: index.asOf,
    snapshotDate: index.snapshotDate,
    source: index.source,
    sourceUrl: index.sourceUrl,
    step: 'snapshot',
    path: 'tiles/index.json',
    layers: Object.fromEntries(Object.entries(index.layers).map(([k, v]) => [k, { count: v.count, tileCount: v.tileCount }])),
  }, null, 1)}\n`);
  console.log(`Wrote ${path.join(OUT, 'index.json')}`);
}

main();
