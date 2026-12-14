#!/usr/bin/env node
/**
 * Model 8.6 — slim Overture extract for AP+TG only.
 * Layers: places (filtered industry + settlements) + habitation (100 m grid).
 * No overture_roads (OSM road tiles stay). Clip to AP+TG state polygons.
 * One DuckDB process per chunk; extensions installed once; memory_limit 4GB.
 * Commits tile progress every 10 chunks when --commit is set.
 *
 *   node scripts/data/fetchers/overture_extract.mjs [--force] [--commit]
 *     [--start-chunk N] [--release ID] [--bbox w,s,e,n]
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
const WEBAPP = path.resolve(__dirname, '../../..');
const SNAP = path.join(WEBAPP, 'public/data/snapshots');
const OUT = path.join(SNAP, 'tiles');
const META = path.join(SNAP, 'overture.json');
const PROGRESS = path.join(SNAP, 'overture_progress.json');
const STATES = path.join(WEBAPP, 'public/data/states.geojson');
const RELEASE_HOST = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com';
const DUCK_EXT_DB = path.join(os.tmpdir(), 'overture-ext.duckdb');
const COMMIT_EVERY = 10;

/** Places kept: feedstock / industry POIs + settlements. */
export const PLACE_CATEGORY_RE =
  'rice|oil|sugar|flour|mill|dair|poultry|food.?process|food_and_beverage|factory|warehouse|' +
  'cold.?stor|industrial|manufactur|plant|works|workshop|storage|grain|feed|' +
  'settlement|village|town|city|hamlet|locality|neighbourhood|neighborhood|populated';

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

/** Load AP + TG exterior rings from states.geojson. */
function loadAptgPolygons() {
  const geo = JSON.parse(fs.readFileSync(STATES, 'utf8'));
  const polys = []; // each: { ring:[[lon,lat],...], bbox:[w,s,e,n] }
  for (const f of geo.features || []) {
    const name = f.properties?.name || '';
    if (name !== 'Andhra Pradesh' && name !== 'Telangana') continue;
    const geom = f.geometry;
    const list = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
    for (const poly of list) {
      const ring = poly[0];
      let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
      for (const [lon, lat] of ring) {
        if (lon < w) w = lon; if (lon > e) e = lon;
        if (lat < s) s = lat; if (lat > n) n = lat;
      }
      polys.push({ ring, bbox: [w, s, e, n], name });
    }
  }
  if (!polys.length) throw new Error('AP+TG polygons missing from states.geojson');
  return polys;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi + 0) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInAptg(lon, lat, polys) {
  for (const p of polys) {
    const [w, s, e, n] = p.bbox;
    if (lon < w || lon > e || lat < s || lat > n) continue;
    if (pointInRing(lon, lat, p.ring)) return true;
  }
  return false;
}

/** Chunk bbox intersects AP+TG (bbox + corner/edge samples). */
function chunkIntersectsAptg(box, polys) {
  const [w, s, e, n] = box;
  for (const p of polys) {
    const [pw, ps, pe, pn] = p.bbox;
    if (e < pw || w > pe || n < ps || s > pn) continue;
    // sample a grid of points inside the chunk
    for (let lat = s; lat <= n; lat += 0.25) {
      for (let lon = w; lon <= e; lon += 0.25) {
        if (pointInAptg(lon, lat, polys)) return true;
      }
    }
    // also test polygon vertices inside chunk
    for (const [lon, lat] of p.ring) {
      if (lon >= w && lon <= e && lat >= s && lat <= n) return true;
    }
  }
  return false;
}

function aptgUnionBbox(polys) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of polys) {
    w = Math.min(w, p.bbox[0]); s = Math.min(s, p.bbox[1]);
    e = Math.max(e, p.bbox[2]); n = Math.max(n, p.bbox[3]);
  }
  // pad slightly so border chunks are included
  return [Math.floor(w * 4) / 4, Math.floor(s * 4) / 4, Math.ceil(e * 4) / 4, Math.ceil(n * 4) / 4];
}

function ensureDuckExtensions() {
  if (fs.existsSync(DUCK_EXT_DB) && fs.statSync(DUCK_EXT_DB).size > 0) return;
  const r = spawnSync(duckdbBin(), [DUCK_EXT_DB], {
    input: 'INSTALL httpfs; INSTALL spatial;\n',
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) {
    try { fs.unlinkSync(DUCK_EXT_DB); } catch { /* */ }
    throw new Error(`duckdb install: ${(r.stderr || r.stdout || '').slice(0, 800)}`);
  }
}

function readNdjson(p) {
  try {
    if (!fs.existsSync(p)) return [];
    const text = fs.readFileSync(p, 'utf8');
    if (!text.trim()) return [];
    const out = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) !== 10) continue;
      const line = text.slice(start, i).trim();
      start = i + 1;
      if (line) out.push(JSON.parse(line));
    }
    const last = text.slice(start).trim();
    if (last) out.push(JSON.parse(last));
    return out;
  } finally {
    try { fs.unlinkSync(p); } catch { /* */ }
  }
}

/** Places + habitation only. Category filter in SQL. */
function duckExtractChunk(release, [w, s, e, n], { wantPlaces = true, wantHabitation = true } = {}) {
  ensureDuckExtensions();
  const placeGlob = `s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*`;
  const bldgGlob = `s3://overturemaps-us-west-2/release/${release}/theme=buildings/type=building/*`;
  const cell = HABITATION_CELL_DEG;
  const stamp = `${process.pid}-${Date.now()}`;
  const placesTmp = path.join(os.tmpdir(), `ov-places-${stamp}.json`);
  const habitTmp = path.join(os.tmpdir(), `ov-habit-${stamp}.json`);
  const catRe = PLACE_CATEGORY_RE.replace(/\|/g, '|');
  const parts = [
    `LOAD httpfs; LOAD spatial;`,
    `SET s3_region='us-west-2';`,
    `SET memory_limit='4GB';`,
    `SET threads TO 4;`,
  ];
  if (wantPlaces) {
    parts.push(`COPY (
  SELECT id, names.primary AS name,
         coalesce(basic_category, taxonomy.primary, '') AS category,
         round(ST_X(geometry)::DOUBLE, 5) AS lon,
         round(ST_Y(geometry)::DOUBLE, 5) AS lat
  FROM read_parquet('${placeGlob}', hive_partitioning=1)
  WHERE bbox.xmin BETWEEN ${w} AND ${e} AND bbox.ymin BETWEEN ${s} AND ${n}
    AND names.primary IS NOT NULL
    AND (
      regexp_matches(lower(coalesce(basic_category, taxonomy.primary, '')), '${catRe}')
      OR regexp_matches(lower(names.primary), '${catRe}')
    )
) TO '${placesTmp.replace(/\\/g, '/')}' (FORMAT JSON);`);
  }
  if (wantHabitation) {
    parts.push(`COPY (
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
  SELECT round((ix + 0.5) * ${cell}, 5) AS lon,
         round((iy + 0.5) * ${cell}, 5) AS lat,
         buildingCount
  FROM cells WHERE buildingCount >= 1
) TO '${habitTmp.replace(/\\/g, '/')}' (FORMAT JSON);`);
  }
  const r = spawnSync(duckdbBin(), [DUCK_EXT_DB], {
    input: `${parts.join('\n')}\n`,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) {
    for (const p of [placesTmp, habitTmp]) try { fs.unlinkSync(p); } catch { /* */ }
    throw new Error(`duckdb chunk: ${(r.stderr || r.stdout || '').slice(0, 800)}`);
  }
  return {
    places: wantPlaces ? readNdjson(placesTmp) : [],
    habitation: wantHabitation ? readNdjson(habitTmp) : [],
  };
}

function writeTile(layer, key, features, meta) {
  const dir = path.join(OUT, layer);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${key}.json.gz`);
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({
    type: 'FeatureCollection',
    tile: key,
    layer,
    asOf: meta.asOf,
    source: meta.source,
    sourceUrl: meta.sourceUrl,
    release: meta.release,
    step: 'snapshot',
    ...(layer === 'habitation' ? { cellM: HABITATION_CELL_M } : {}),
    features,
  })));
  return features.length;
}

function mergeHabitationTile(key, incoming, meta) {
  const file = path.join(OUT, 'habitation', `${key}.json.gz`);
  const byCell = new Map();
  if (fs.existsSync(file)) {
    try {
      const prev = JSON.parse(zlib.gunzipSync(fs.readFileSync(file))).features || [];
      for (const f of prev) {
        const lon = f.geometry?.coordinates?.[0], lat = f.geometry?.coordinates?.[1];
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        byCell.set(`${lon},${lat}`, +f.properties?.buildingCount || 0);
      }
    } catch { /* */ }
  }
  for (const f of incoming) {
    const lon = f.geometry?.coordinates?.[0], lat = f.geometry?.coordinates?.[1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const k = `${lon},${lat}`;
    const n = +f.properties?.buildingCount || 0;
    byCell.set(k, Math.max(byCell.get(k) || 0, n));
  }
  const features = [...byCell.entries()].map(([k, n]) => {
    const [lon, lat] = k.split(',').map(Number);
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { n, buildingCount: n },
    };
  });
  return writeTile('habitation', key, features, meta);
}

function mergePlacesTile(key, incoming, meta) {
  const file = path.join(OUT, 'places', `${key}.json.gz`);
  const byId = new Map();
  if (fs.existsSync(file)) {
    try {
      for (const f of JSON.parse(zlib.gunzipSync(fs.readFileSync(file))).features || []) {
        const id = f.properties?.id;
        if (id) byId.set(id, f);
      }
    } catch { /* */ }
  }
  for (const f of incoming) {
    const id = f.properties?.id;
    if (id) byId.set(id, f);
    else byId.set(`anon:${byId.size}`, f);
  }
  return writeTile('places', key, [...byId.values()], meta);
}

function flushLayerRows(layer, rows, mapFeature, meta, polys) {
  const byTile = new Map();
  for (const row of rows) {
    const f = mapFeature(row);
    if (!f) continue;
    const lon = f.geometry.coordinates[0], lat = f.geometry.coordinates[1];
    if (!pointInAptg(lon, lat, polys)) continue;
    const key = tileXY(lon, lat).join('_');
    if (!byTile.has(key)) byTile.set(key, []);
    byTile.get(key).push(f);
  }
  let count = 0;
  for (const [key, features] of byTile) {
    count += layer === 'habitation'
      ? mergeHabitationTile(key, features, meta)
      : mergePlacesTile(key, features, meta);
  }
  return { tileCount: byTile.size, count };
}

function summarizeLayer(layer) {
  const dir = path.join(OUT, layer);
  if (!fs.existsSync(dir)) return { tiles: [], count: 0, tileCount: 0, bytes: 0 };
  const tiles = [];
  let count = 0, bytes = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json.gz')) continue;
    const fp = path.join(dir, f);
    bytes += fs.statSync(fp).size;
    tiles.push(f.replace(/\.json\.gz$/, ''));
    try {
      count += (JSON.parse(zlib.gunzipSync(fs.readFileSync(fp))).features || []).length;
    } catch { /* */ }
  }
  tiles.sort();
  return { tiles, count, tileCount: tiles.length, bytes };
}

function upsertIndex(layerRows, meta) {
  const idxPath = path.join(OUT, 'index.json');
  let index = { tileDeg: 0.25, layers: {}, builtAt: new Date().toISOString() };
  if (fs.existsSync(idxPath)) {
    try { index = { ...JSON.parse(fs.readFileSync(idxPath, 'utf8')), builtAt: new Date().toISOString() }; } catch { /* */ }
  }
  index.overtureRelease = meta.release;
  index.overtureAsOf = meta.asOf;
  index.step = 'snapshot';
  delete index.layers.overture_roads;
  delete index.layers.settlements;
  for (const [layer, row] of Object.entries(layerRows)) {
    index.layers[layer] = {
      count: row.count,
      tileCount: row.tileCount,
      tiles: row.tiles,
      bytes: row.bytes,
      asOf: meta.asOf,
      source: meta.source,
      step: 'snapshot',
      ...(layer === 'habitation' ? { cellM: HABITATION_CELL_M, minCountForSetback: HABITATION_MIN_COUNT } : {}),
    };
  }
  fs.writeFileSync(idxPath, `${JSON.stringify(index, null, 1)}\n`);
  return index;
}

function loadProgress() {
  if (!fs.existsSync(PROGRESS)) return { habitationChunks: [], placesChunks: [], skippedChunks: [] };
  try { return JSON.parse(fs.readFileSync(PROGRESS, 'utf8')); } catch { return { habitationChunks: [], placesChunks: [], skippedChunks: [] }; }
}

function saveProgress(p) {
  fs.writeFileSync(PROGRESS, `${JSON.stringify(p, null, 1)}\n`);
}

/** Convert existing habitation tiles to slim AP+TG format; drop outside features. */
function convertExistingHabitation(polys, meta) {
  const dir = path.join(OUT, 'habitation');
  if (!fs.existsSync(dir)) return { kept: 0, dropped: 0 };
  let kept = 0, dropped = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json.gz')) continue;
    const fp = path.join(dir, f);
    let j;
    try { j = JSON.parse(zlib.gunzipSync(fs.readFileSync(fp))); } catch { fs.unlinkSync(fp); dropped++; continue; }
    const byCell = new Map();
    for (const feat of j.features || []) {
      let lon = feat.geometry?.coordinates?.[0];
      let lat = feat.geometry?.coordinates?.[1];
      const n = +(feat.properties?.buildingCount ?? feat.properties?.n ?? 0);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || n < 1) continue;
      lon = +lon.toFixed(5); lat = +lat.toFixed(5);
      if (!pointInAptg(lon, lat, polys)) continue;
      const k = `${lon},${lat}`;
      byCell.set(k, Math.max(byCell.get(k) || 0, n));
    }
    if (!byCell.size) { fs.unlinkSync(fp); dropped++; continue; }
    const features = [...byCell.entries()].map(([k, n]) => {
      const [lon, lat] = k.split(',').map(Number);
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { n, buildingCount: n } };
    });
    writeTile('habitation', f.replace(/\.json\.gz$/, ''), features, meta);
    kept++;
  }
  return { kept, dropped };
}

function gitCommitProgress(label) {
  if (!hasFlag('commit')) return;
  const paths = [
    'webapp/public/data/snapshots/overture.json',
    'webapp/public/data/snapshots/overture_progress.json',
    'webapp/public/data/snapshots/tiles/places',
    'webapp/public/data/snapshots/tiles/habitation',
    'webapp/public/data/snapshots/tiles/index.json',
  ];
  const root = path.resolve(WEBAPP, '..');
  spawnSync('git', ['add', ...paths], { cwd: root, encoding: 'utf8' });
  // drop any leftover overture_roads
  spawnSync('git', ['rm', '-r', '--ignore-unmatch', 'webapp/public/data/snapshots/tiles/overture_roads'], { cwd: root, encoding: 'utf8' });
  const st = spawnSync('git', ['status', '--porcelain', '--', ...paths, 'webapp/public/data/snapshots/tiles/overture_roads'], { cwd: root, encoding: 'utf8' });
  if (!(st.stdout || '').trim()) {
    console.log(`  git: nothing to commit (${label})`);
    return;
  }
  const msg = `data: Overture AP+TG tiles (${label})`;
  const c = spawnSync('git', ['commit', '-m', msg], { cwd: root, encoding: 'utf8' });
  if (c.status === 0) console.log(`  git: committed ${label}`);
  else console.warn(`  git: commit skipped — ${(c.stderr || c.stdout || '').slice(0, 200)}`);
}

export async function main() {
  const force = hasFlag('force');
  const polys = loadAptgPolygons();
  const union = aptgUnionBbox(polys);
  const bbox = (arg('bbox') || union.join(',')).split(',').map(Number);
  if (bbox.length !== 4 || bbox.some(v => !Number.isFinite(v))) throw new Error('Invalid --bbox');
  const release = arg('release') || await latestReleaseId();
  const prev = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : null;
  if (!force && prev?.release === release && prev?.status === 'ok' && prev?.scope === 'aptg-polygon') {
    console.log(`Overture release ${release} unchanged for AP+TG polygon — skip`);
    return { skipped: true, release };
  }

  const meta = {
    release,
    asOf: new Date().toISOString(),
    snapshotDate: new Date().toISOString().slice(0, 10),
    source: `Overture Maps ${release}`,
    sourceUrl: 'https://docs.overturemaps.org/',
    step: 'snapshot',
    scope: 'aptg-polygon',
    bbox: union,
    placeFilter: PLACE_CATEGORY_RE,
    habitation: {
      cellM: HABITATION_CELL_M,
      minCountForSetback: HABITATION_MIN_COUNT,
      note: 'building count per 100 m cell; rounded coords; AP+TG only; no footprints',
    },
  };

  // Drop overture_roads permanently.
  const roadsDir = path.join(OUT, 'overture_roads');
  if (fs.existsSync(roadsDir)) fs.rmSync(roadsDir, { recursive: true, force: true });

  // Fresh places on force; habitation converted/reused.
  if (force) {
    const placesDir = path.join(OUT, 'places');
    if (fs.existsSync(placesDir)) {
      for (const f of fs.readdirSync(placesDir)) {
        if (f.endsWith('.json.gz')) fs.unlinkSync(path.join(placesDir, f));
      }
    }
  }

  const converted = convertExistingHabitation(polys, meta);
  console.log(`habitation convert: kept=${converted.kept} droppedOutside=${converted.dropped}`);

  const boxes = chunkBbox(bbox, Number(arg('chunk') || 1));
  const startChunk = Math.max(1, Number(arg('start-chunk') || 1));
  const progress = loadProgress();
  if (force && startChunk === 1) {
    // Keep habitationChunks that we can reuse from prior run (chunks already on disk).
    // Places always re-extracted after force wipe.
    progress.placesChunks = [];
    progress.skippedChunks = [];
    // If habitation tiles exist after convert, treat prior completed range as done when --reuse-habit
    if (hasFlag('reuse-habit') || converted.kept > 0) {
      const priorDone = Number(arg('habit-done-through') || progress.habitationDoneThrough || 0);
      if (priorDone > 0) {
        progress.habitationChunks = Array.from({ length: priorDone }, (_, i) => i + 1);
      }
    } else {
      progress.habitationChunks = [];
    }
  }
  progress.release = release;
  progress.bbox = bbox;
  saveProgress(progress);

  const habitDone = new Set(progress.habitationChunks || []);
  const placesDone = new Set(progress.placesChunks || []);
  let processed = 0, skipped = progress.skippedChunks?.length || 0;
  let placeCount = 0, habitCount = 0;

  console.log(`Overture ${release}: ${boxes.length} chunks over ${bbox.join(',')} (AP+TG clip; start ${startChunk})`);
  console.log(`  reuse habitation chunks: ${habitDone.size}; places done: ${placesDone.size}`);

  for (let i = startChunk - 1; i < boxes.length; i++) {
    const chunkNo = i + 1;
    const box = boxes[i];
    if (!chunkIntersectsAptg(box, polys)) {
      if (!(progress.skippedChunks || []).includes(chunkNo)) {
        progress.skippedChunks = [...(progress.skippedChunks || []), chunkNo];
        skipped++;
      }
      console.log(`  chunk ${chunkNo}/${boxes.length} SKIP (outside AP+TG) ${box.map(x => x.toFixed(2)).join(',')}`);
      saveProgress(progress);
      continue;
    }

    const wantHabitation = !habitDone.has(chunkNo);
    const wantPlaces = !placesDone.has(chunkNo);
    if (!wantHabitation && !wantPlaces) {
      console.log(`  chunk ${chunkNo}/${boxes.length} already done`);
      continue;
    }

    console.log(`  chunk ${chunkNo}/${boxes.length} ${box.map(x => x.toFixed(2)).join(',')} places=${wantPlaces} habit=${wantHabitation}`);
    const part = duckExtractChunk(release, box, { wantPlaces, wantHabitation });

    if (wantPlaces) {
      const r = flushLayerRows('places', part.places, row => {
        if (!Number.isFinite(+row.lon)) return null;
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [+row.lon, +row.lat] },
          properties: {
            id: row.id,
            name: row.name,
            category: row.category || '',
          },
        };
      }, meta, polys);
      placeCount += r.count;
      placesDone.add(chunkNo);
      progress.placesChunks = [...placesDone].sort((a, b) => a - b);
    }

    if (wantHabitation) {
      const r = flushLayerRows('habitation', part.habitation, row => {
        if (!Number.isFinite(+row.lon)) return null;
        const lon = +(+row.lon).toFixed(5), lat = +(+row.lat).toFixed(5);
        const n = +row.buildingCount || 0;
        if (n < 1) return null;
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: { n, buildingCount: n },
        };
      }, meta, polys);
      habitCount += r.count;
      habitDone.add(chunkNo);
      progress.habitationChunks = [...habitDone].sort((a, b) => a - b);
    }

    processed++;
    progress.habitationDoneThrough = Math.max(progress.habitationDoneThrough || 0, ...habitDone, 0);
    saveProgress(progress);
    console.log(`    +places=${part.places.length} habitation=${part.habitation.length}`);
    part.places.length = 0;
    part.habitation.length = 0;
    if (global.gc) global.gc();

    if (processed > 0 && processed % COMMIT_EVERY === 0) {
      const layerRows = {
        places: summarizeLayer('places'),
        habitation: summarizeLayer('habitation'),
      };
      upsertIndex(layerRows, meta);
      fs.writeFileSync(META, `${JSON.stringify({
        ...meta, status: 'partial',
        processed, skipped,
        layers: Object.fromEntries(Object.entries(layerRows).map(([k, v]) => [k, {
          count: v.count, tileCount: v.tileCount, bytes: v.bytes,
          ...(k === 'habitation' ? { cellM: HABITATION_CELL_M } : {}),
        }])),
      }, null, 1)}\n`);
      gitCommitProgress(`chunks~${chunkNo}; places=${layerRows.places.tileCount} habit=${layerRows.habitation.tileCount}`);
    }
  }

  const layerRows = {
    places: summarizeLayer('places'),
    habitation: summarizeLayer('habitation'),
  };
  upsertIndex(layerRows, meta);
  const totalBytes = (layerRows.places.bytes || 0) + (layerRows.habitation.bytes || 0);
  fs.writeFileSync(META, `${JSON.stringify({
    ...meta, status: 'ok',
    processed, skipped,
    layers: Object.fromEntries(Object.entries(layerRows).map(([k, v]) => [k, {
      count: v.count, tileCount: v.tileCount, bytes: v.bytes,
      ...(k === 'habitation' ? { cellM: HABITATION_CELL_M } : {}),
    }])),
    totalOvertureBytes: totalBytes,
  }, null, 1)}\n`);
  progress.status = 'ok';
  saveProgress(progress);
  gitCommitProgress(`complete places=${layerRows.places.tileCount} habit=${layerRows.habitation.tileCount}`);
  console.log(`Wrote ${META}`);
  console.log(`totals places=${layerRows.places.count}/${layerRows.places.tileCount}t ${(layerRows.places.bytes / 1e6).toFixed(1)}MB` +
    ` habitation=${layerRows.habitation.count}/${layerRows.habitation.tileCount}t ${(layerRows.habitation.bytes / 1e6).toFixed(1)}MB` +
    ` processed=${processed} skipped=${skipped}`);
  return { release, layers: layerRows, processed, skipped };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('overture_extract.mjs')) {
  main().catch(e => { console.error(e); process.exit(1); });
}
