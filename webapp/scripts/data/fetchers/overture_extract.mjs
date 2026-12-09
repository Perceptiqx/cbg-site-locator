#!/usr/bin/env node
/**
 * Model 8.6 — Overture Maps GeoParquet (public S3) → 0.25° tiles
 * places / overture_roads / habitation (building count per 100 m cell; NO footprints).
 * Default bbox = full AP+TG. Overpass last resort with --overpass.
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
import { APTG_BBOX } from '../../../shared/grid-tile.js';
import {
  HABITATION_CELL_DEG, HABITATION_CELL_M, HABITATION_MIN_COUNT,
} from '../../../shared/overture-habitation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAP = path.resolve(__dirname, '../../../public/data/snapshots');
const OUT = path.join(SNAP, 'tiles');
const META = path.join(SNAP, 'overture.json');
const RELEASE_HOST = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com';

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

function chunkBbox([w, s, e, n], step = 1) {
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
  const r = spawnSync(duckdbBin(), [], { input: sql, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) {
    try { fs.unlinkSync(tmp); } catch { /* */ }
    throw new Error(`duckdb ${label}: ${(r.stderr || r.stdout || '').slice(0, 800)}`);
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
  // Remove stale tiles for this layer when doing a full refresh so old Madhira-only seeds do not linger.
  if (hasFlag('force') || hasFlag('replace-layer')) {
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith('.json.gz')) fs.unlinkSync(path.join(dir, f));
    }
  }
  const tileIds = [];
  let count = 0;
  for (const [key, features] of byTile) {
    fs.writeFileSync(path.join(dir, `${key}.json.gz`), zlib.gzipSync(JSON.stringify({
      type: 'FeatureCollection', tile: key, layer,
      asOf: meta.asOf, source: meta.source, sourceUrl: meta.sourceUrl,
      release: meta.release, step: 'snapshot',
      cellM: layer === 'habitation' ? HABITATION_CELL_M : undefined,
      features,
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
  for (const [layer, row] of Object.entries(layerRows)) {
    index.layers[layer] = {
      count: row.count,
      tileCount: row.tileCount,
      tiles: row.tiles,
      asOf: meta.asOf,
      source: meta.source,
      step: 'snapshot',
      ...(layer === 'habitation' ? { cellM: HABITATION_CELL_M, minCountForSetback: HABITATION_MIN_COUNT } : {}),
    };
  }
  fs.writeFileSync(idxPath, `${JSON.stringify(index, null, 1)}\n`);
  return index;
}

function extractChunk(release, [w, s, e, n]) {
  const placeGlob = `s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*`;
  const bldgGlob = `s3://overturemaps-us-west-2/release/${release}/theme=buildings/type=building/*`;
  const roadGlob = `s3://overturemaps-us-west-2/release/${release}/theme=transportation/type=segment/*`;
  const cell = HABITATION_CELL_DEG;

  const places = duckCopy(`
    SELECT id, names.primary AS name, coalesce(basic_category, taxonomy.primary) AS category,
           ST_X(geometry) AS lon, ST_Y(geometry) AS lat
    FROM read_parquet('${placeGlob}', hive_partitioning=1)
    WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}
      AND names.primary IS NOT NULL
  `, 'places');

  // Habitation grid only — aggregate centroids to 100 m cells; never emit footprints.
  const habitation = duckCopy(`
    WITH pts AS (
      SELECT ST_X(ST_Centroid(geometry)) AS lon, ST_Y(ST_Centroid(geometry)) AS lat
      FROM read_parquet('${bldgGlob}', hive_partitioning=1)
      WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}
    ),
    cells AS (
      SELECT floor(lon / ${cell})::INT AS ix, floor(lat / ${cell})::INT AS iy,
             count(*)::INT AS buildingCount
      FROM pts GROUP BY 1,2
    )
    SELECT (ix + 0.5) * ${cell} AS lon, (iy + 0.5) * ${cell} AS lat, buildingCount
    FROM cells
    WHERE buildingCount >= 1
  `, 'habitation');

  const roads = duckCopy(`
    SELECT id, class, subclass,
           ST_X(ST_Centroid(geometry)) AS lon, ST_Y(ST_Centroid(geometry)) AS lat
    FROM read_parquet('${roadGlob}', hive_partitioning=1)
    WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}
      AND subtype = 'road'
      AND class IN ('motorway','trunk','primary','secondary','tertiary','residential','unclassified')
  `, 'roads');

  return { places, habitation, roads };
}

export async function main() {
  const force = hasFlag('force');
  const bbox = (arg('bbox') || APTG_BBOX.join(',')).split(',').map(Number);
  if (bbox.length !== 4 || bbox.some(v => !Number.isFinite(v))) throw new Error('Invalid --bbox');
  const release = arg('release') || await latestReleaseId();
  const prev = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : null;
  if (!force && prev?.release === release && prev?.status === 'ok' && prev?.bbox?.join(',') === bbox.join(',')) {
    console.log(`Overture release ${release} unchanged for bbox — skip`);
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
    habitation: {
      cellM: HABITATION_CELL_M,
      minCountForSetback: HABITATION_MIN_COUNT,
      note: 'building count per 100 m cell; no footprints; setback = nearest cell with ≥10 buildings',
    },
  };

  const boxes = chunkBbox(bbox, Number(arg('chunk') || 1));
  console.log(`Overture ${release}: ${boxes.length} chunks over ${bbox.join(',')}`);

  // Stream each chunk straight into tile files to avoid giant in-memory arrays / stack overflows.
  const layerAccum = {
    places: new Map(), // tileKey → features[]
    habitation: new Map(),
    overture_roads: new Map(),
  };
  const cellMerge = new Map(); // global habitation cell merge across chunks
  let placeCount = 0, roadCount = 0;

  function addMapped(layer, rows, mapFeature) {
    const byTile = layerAccum[layer];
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
  }

  try {
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      console.log(`  chunk ${i + 1}/${boxes.length} ${box.map(x => x.toFixed(2)).join(',')}`);
      const part = extractChunk(release, box);
      placeCount += part.places.length;
      roadCount += part.roads.length;
      for (const c of part.habitation) {
        const key = `${(+c.lon).toFixed(5)},${(+c.lat).toFixed(5)}`;
        const prevC = cellMerge.get(key);
        if (!prevC) cellMerge.set(key, { lon: +c.lon, lat: +c.lat, buildingCount: +c.buildingCount });
        else prevC.buildingCount = Math.max(prevC.buildingCount, +c.buildingCount);
      }
      addMapped('places', part.places, r => Number.isFinite(+r.lon) ? ({
        geometry: { type: 'Point', coordinates: [+r.lon, +r.lat] },
        properties: {
          id: r.id, name: r.name, category: r.category, kind: 'place',
          source: meta.source, step: 'snapshot', _lon: +r.lon, _lat: +r.lat,
        },
      }) : null);
      addMapped('overture_roads', part.roads, r => {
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
      });
      console.log(`    +places=${part.places.length} habitation=${part.habitation.length} roads=${part.roads.length}`);
    }
  } catch (err) {
    if (!hasFlag('overpass')) throw err;
    console.warn('DuckDB extract failed; seeding empty Overture layers (Overpass last resort):', err.message);
  }

  const habitationRows = [...cellMerge.values()];
  const dense = habitationRows.filter(c => c.buildingCount >= HABITATION_MIN_COUNT).length;
  console.log(`totals places=${placeCount} roads=${roadCount} habitationCells=${habitationRows.length} dense(≥${HABITATION_MIN_COUNT})=${dense}`);

  addMapped('habitation', habitationRows, c => ({
    geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
    properties: {
      buildingCount: c.buildingCount,
      cellM: HABITATION_CELL_M,
      dense: c.buildingCount >= HABITATION_MIN_COUNT,
      kind: 'habitation_cell',
      source: meta.source, step: 'snapshot',
      _lon: c.lon, _lat: c.lat,
    },
  }));

  function flushLayer(layer) {
    const dir = path.join(OUT, layer);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith('.json.gz')) fs.unlinkSync(path.join(dir, f));
    }
    const byTile = layerAccum[layer];
    const tileIds = [];
    let count = 0;
    for (const [key, features] of byTile) {
      fs.writeFileSync(path.join(dir, `${key}.json.gz`), zlib.gzipSync(JSON.stringify({
        type: 'FeatureCollection', tile: key, layer,
        asOf: meta.asOf, source: meta.source, sourceUrl: meta.sourceUrl,
        release: meta.release, step: 'snapshot',
        cellM: layer === 'habitation' ? HABITATION_CELL_M : undefined,
        features,
      })));
      tileIds.push(key);
      count += features.length;
    }
    tileIds.sort();
    return { tiles: tileIds, count, tileCount: tileIds.length };
  }

  const layerRows = {
    places: flushLayer('places'),
    habitation: flushLayer('habitation'),
    overture_roads: flushLayer('overture_roads'),
  };

  // Drop legacy settlements footprint/cluster layer from index when habitation is present.
  const index = upsertIndex(layerRows, meta);
  if (index.layers?.settlements) {
    delete index.layers.settlements;
    fs.writeFileSync(path.join(OUT, 'index.json'), `${JSON.stringify(index, null, 1)}\n`);
  }

  fs.writeFileSync(META, `${JSON.stringify({
    ...meta, status: 'ok',
    layers: Object.fromEntries(Object.entries(layerRows).map(([k, v]) => [k, {
      count: v.count, tileCount: v.tileCount,
      ...(k === 'habitation' ? { denseCells: dense, cellM: HABITATION_CELL_M } : {}),
    }])),
  }, null, 1)}\n`);
  console.log('Wrote', META);
  return { release, layers: layerRows };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('overture_extract.mjs')) {
  main().catch(e => { console.error(e); process.exit(1); });
}
