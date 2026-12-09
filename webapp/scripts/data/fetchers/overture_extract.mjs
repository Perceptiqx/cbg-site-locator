#!/usr/bin/env node
/**
 * Model 8.6 §2 — Overture Maps GeoParquet (S3) → 0.25° tiles
 * places / overture_roads / settlements (building clusters ≥10 in ~150 m cells)
 * buildings sample optional. Overpass last resort with --overpass.
 *
 * Requires DuckDB CLI (DUCKDB_PATH or /tmp/duckdb or PATH).
 * Skips when release id unchanged unless --force.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tileXY } from '../../../api/_lib/tiles.js';
import { clusterHabitation } from '../../../shared/overture-habitation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAP = path.resolve(__dirname, '../../../public/data/snapshots');
const OUT = path.join(SNAP, 'tiles');
const META = path.join(SNAP, 'overture.json');
const RELEASE_HOST = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com';
const DOD_BBOX = [79.4, 16.4, 81.4, 17.5];
const CELL_DEG = 0.00135; // ~150 m

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const hasFlag = name => process.argv.includes(`--${name}`);
const duckdbBin = () => process.env.DUCKDB_PATH || (fs.existsSync('/tmp/duckdb') ? '/tmp/duckdb' : 'duckdb');

async function latestReleaseId() {
  const xml = await fetch(`${RELEASE_HOST}/?list-type=2&prefix=release/&delimiter=/`).then(r => r.text());
  const ids = [...xml.matchAll(/<Prefix>release\/([^/<]+)\//g)].map(m => m[1]).sort();
  if (!ids.length) throw new Error('No Overture releases listed on S3');
  return ids.at(-1);
}

function chunkBbox([w, s, e, n], step = 0.5) {
  const boxes = [];
  for (let lat = s; lat < n - 1e-9; lat = +(lat + step).toFixed(4)) {
    for (let lon = w; lon < e - 1e-9; lon = +(lon + step).toFixed(4)) {
      boxes.push([lon, lat, Math.min(e, +(lon + step).toFixed(4)), Math.min(n, +(lat + step).toFixed(4))]);
    }
  }
  return boxes;
}

function duckCopy(sqlBody, label) {
  const tmp = path.join(os.tmpdir(), `ov-${label}-${process.pid}-${Date.now()}.json`);
  const sql = `
INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;
SET s3_region='us-west-2';
COPY (${sqlBody}) TO '${tmp.replace(/\\/g, '/')}' (FORMAT JSON, ARRAY true);
`;
  const r = spawnSync(duckdbBin(), [], { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    try { fs.unlinkSync(tmp); } catch { /* */ }
    throw new Error(`duckdb ${label}: ${(r.stderr || r.stdout || '').slice(0, 600)}`);
  }
  try {
    const text = fs.readFileSync(tmp, 'utf8').trim();
    return text ? JSON.parse(text) : [];
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* */ }
  }
}

function writeLayerTiles(layer, rows, meta, mapFeature) {
  const byTile = new Map();
  for (const row of rows) {
    const f = mapFeature(row);
    if (!f) continue;
    const lon = f.properties._lon, lat = f.properties._lat;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const key = tileXY(lon, lat).join('_');
    if (!byTile.has(key)) byTile.set(key, []);
    const { _lon, _lat, ...props } = f.properties;
    byTile.get(key).push({ type: 'Feature', geometry: f.geometry, properties: props });
  }
  const dir = path.join(OUT, layer);
  fs.mkdirSync(dir, { recursive: true });
  const tileIds = [];
  let count = 0;
  for (const [key, features] of byTile) {
    fs.writeFileSync(path.join(dir, `${key}.json.gz`), zlib.gzipSync(JSON.stringify({
      type: 'FeatureCollection', tile: key, layer,
      asOf: meta.asOf, source: meta.source, sourceUrl: meta.sourceUrl,
      release: meta.release, step: 'snapshot', features,
    })));
    tileIds.push(key);
    count += features.length;
  }
  tileIds.sort();
  return { tiles: tileIds, count, tileCount: tileIds.length };
}

function upsertIndex(layerRows, meta) {
  const idxPath = path.join(OUT, 'index.json');
  let index = { tileDeg: 0.25, layers: {}, builtAt: new Date().toISOString() };
  if (fs.existsSync(idxPath)) {
    try { index = { ...JSON.parse(fs.readFileSync(idxPath, 'utf8')), builtAt: new Date().toISOString() }; } catch { /* */ }
  }
  index.overtureRelease = meta.release;
  index.overtureAsOf = meta.asOf;
  index.step = index.step || 'snapshot';
  for (const [layer, row] of Object.entries(layerRows)) index.layers[layer] = row;
  fs.writeFileSync(idxPath, `${JSON.stringify(index, null, 1)}\n`);
  return index;
}

function extractChunk(release, [w, s, e, n]) {
  const placeGlob = `s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*`;
  const bldgGlob = `s3://overturemaps-us-west-2/release/${release}/theme=buildings/type=building/*`;
  const roadGlob = `s3://overturemaps-us-west-2/release/${release}/theme=transportation/type=segment/*`;

  const places = duckCopy(`
    SELECT id, names.primary AS name, coalesce(basic_category, taxonomy.primary) AS category,
           ST_X(geometry) AS lon, ST_Y(geometry) AS lat
    FROM read_parquet('${placeGlob}', hive_partitioning=1)
    WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}
      AND names.primary IS NOT NULL
  `, 'places');

  const settlements = duckCopy(`
    WITH pts AS (
      SELECT ST_X(ST_Centroid(geometry)) AS lon, ST_Y(ST_Centroid(geometry)) AS lat
      FROM read_parquet('${bldgGlob}', hive_partitioning=1)
      WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}
    ),
    cells AS (
      SELECT floor(lon / ${CELL_DEG})::INT AS ix, floor(lat / ${CELL_DEG})::INT AS iy,
             avg(lon) AS lon, avg(lat) AS lat, count(*)::INT AS buildingCount
      FROM pts GROUP BY 1,2
    )
    SELECT lon, lat, buildingCount FROM cells WHERE buildingCount >= 10
  `, 'settlements');

  const roads = duckCopy(`
    SELECT id, class, subclass,
           ST_X(ST_Centroid(geometry)) AS lon, ST_Y(ST_Centroid(geometry)) AS lat
    FROM read_parquet('${roadGlob}', hive_partitioning=1)
    WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}
      AND subtype = 'road'
      AND class IN ('motorway','trunk','primary','secondary','tertiary','residential','unclassified')
  `, 'roads');

  return { places, settlements, roads };
}

export async function main() {
  const force = hasFlag('force');
  const bbox = (arg('bbox') || DOD_BBOX.join(',')).split(',').map(Number);
  if (bbox.length !== 4 || bbox.some(v => !Number.isFinite(v))) throw new Error('Invalid --bbox');
  const release = arg('release') || await latestReleaseId();
  const prev = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : null;
  if (!force && prev?.release === release && prev?.status === 'ok') {
    console.log(`Overture release ${release} unchanged — skip`);
    return { skipped: true, release };
  }

  const meta = {
    release,
    asOf: new Date().toISOString(),
    snapshotDate: new Date().toISOString().slice(0, 10),
    source: `Overture Maps ${release}`,
    sourceUrl: 'https://docs.overturemaps.org/',
    step: 'snapshot',
    bbox,
  };

  const boxes = chunkBbox(bbox, Number(arg('chunk') || 0.5));
  console.log(`Overture ${release}: ${boxes.length} chunks over ${bbox.join(',')}`);

  const places = [], settlements = [], roads = [];
  try {
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      console.log(`  chunk ${i + 1}/${boxes.length} ${box.map(x => x.toFixed(2)).join(',')}`);
      const part = extractChunk(release, box);
      places.push(...part.places);
      settlements.push(...part.settlements);
      roads.push(...part.roads);
    }
  } catch (err) {
    if (!hasFlag('overpass')) throw err;
    console.warn('DuckDB extract failed; seeding empty Overture layers (Overpass last resort):', err.message);
  }

  // Refine settlements through JS cluster merge (adjacent cells).
  const refined = clusterHabitation(
    settlements.flatMap(v => Array.from({ length: Math.min(v.buildingCount || 10, 40) }, () => ({ lon: +v.lon, lat: +v.lat }))),
    { minCount: 10, radiusM: 150 },
  );
  const villageRows = refined.length ? refined : settlements.map(v => ({
    id: `habitation:${(+v.lon).toFixed(5)},${(+v.lat).toFixed(5)}`,
    name: `Building cluster (${v.buildingCount})`,
    kind: 'village', place: 'village', basis: 'building_cluster',
    buildingCount: v.buildingCount, lon: +v.lon, lat: +v.lat,
    point: { type: 'Point', coordinates: [+v.lon, +v.lat] },
    geometry: { type: 'Point', coordinates: [+v.lon, +v.lat] },
    source: 'Overture buildings ≥10 within 150 m', step: 'snapshot',
  }));

  console.log(`totals places=${places.length} roads=${roads.length} settlements=${villageRows.length}`);

  const layerRows = {
    places: writeLayerTiles('places', places, meta, r => Number.isFinite(+r.lon) ? ({
      geometry: { type: 'Point', coordinates: [+r.lon, +r.lat] },
      properties: {
        id: r.id, name: r.name, category: r.category, kind: 'place',
        source: meta.source, step: 'snapshot', _lon: +r.lon, _lat: +r.lat,
      },
    }) : null),
    settlements: writeLayerTiles('settlements', villageRows, meta, v => ({
      geometry: v.point || { type: 'Point', coordinates: [v.lon, v.lat] },
      properties: {
        id: v.id, name: v.name, kind: v.kind || 'village', place: 'village',
        basis: 'building_cluster', buildingCount: v.buildingCount,
        source: v.source || meta.source, step: 'snapshot',
        _lon: v.lon, _lat: v.lat,
      },
    })),
    overture_roads: writeLayerTiles('overture_roads', roads, meta, r => {
      if (!Number.isFinite(+r.lon)) return null;
      const paved = /^(motorway|trunk|primary|secondary|tertiary)$/.test(r.class || '');
      return {
        geometry: { type: 'Point', coordinates: [+r.lon, +r.lat] },
        properties: {
          id: r.id, class: r.class, highway: r.class, subclass: r.subclass,
          surface: paved ? 'paved' : (r.subclass || 'unknown'),
          source: meta.source, step: 'snapshot', _lon: +r.lon, _lat: +r.lat,
        },
      };
    }),
  };

  upsertIndex(layerRows, meta);
  fs.writeFileSync(META, `${JSON.stringify({
    ...meta, status: 'ok',
    layers: Object.fromEntries(Object.entries(layerRows).map(([k, v]) => [k, { count: v.count, tileCount: v.tileCount }])),
  }, null, 1)}\n`);
  console.log('Wrote', META);
  return { release, layers: layerRows };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('overture_extract.mjs')) {
  main().catch(e => { console.error(e); process.exit(1); });
}
